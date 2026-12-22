use super::{bluestacks, emulator, retroarch, ProcessScanner, ProcessSnapshot};
use async_trait::async_trait;
use std::{
    collections::{BTreeMap, HashMap},
    error::Error,
    ffi::c_void,
    mem, ptr,
    sync::{Arc, Mutex},
};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use windows_sys::{
    Wdk::System::SystemInformation::{NtQuerySystemInformation, SystemProcessInformation},
    Win32::{
        Foundation::{
            CloseHandle, GetLastError, ERROR_ACCESS_DENIED, ERROR_INSUFFICIENT_BUFFER, HANDLE,
            STATUS_INFO_LENGTH_MISMATCH,
        },
        System::{
            Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION},
            WindowsProgramming::SYSTEM_PROCESS_INFORMATION,
        },
    },
};

/// 100-nanosecond ticks between the Windows FILETIME epoch (1601-01-01) and
/// the Unix epoch (1970-01-01): 11,644,473,600 seconds.
const WINDOWS_TO_UNIX_EPOCH_TICKS: i64 = 11_644_473_600 * 10_000_000;
const TICKS_PER_SECOND: i64 = 10_000_000;
/// Offset of `CreateTime` (i64 FILETIME) inside `SYSTEM_PROCESS_INFORMATION.Reserved1`.
const CREATE_TIME_RESERVED1_OFFSET: usize = 24;
const INITIAL_BUFFER_BYTES: usize = 256 * 1024;
const MAX_BUFFER_BYTES: usize = 64 * 1024 * 1024;
const MAX_IMAGE_PATH_CHARS: usize = 32_768;

#[derive(Clone)]
struct CachedProcess {
    exe_name: String,
    exe_path: Option<String>,
}

struct ScannerState {
    /// 8-byte aligned reusable buffer for `NtQuerySystemInformation`.
    buffer: Vec<u64>,
    /// Cached executable name/path keyed by `(pid, create_time_100ns)` so
    /// steady-state scans avoid `OpenProcess` + `QueryFullProcessImageNameW`
    /// for already-seen processes and never hold open handles between polls.
    cache: HashMap<(u32, i64), CachedProcess>,
    #[cfg(test)]
    last_path_queries: usize,
}

impl Default for ScannerState {
    fn default() -> Self {
        Self {
            buffer: vec![0_u64; INITIAL_BUFFER_BYTES / mem::size_of::<u64>()],
            cache: HashMap::new(),
            #[cfg(test)]
            last_path_queries: 0,
        }
    }
}

pub struct WindowsScanner {
    state: Arc<Mutex<ScannerState>>,
}

impl Default for WindowsScanner {
    fn default() -> Self {
        Self::new()
    }
}

impl WindowsScanner {
    pub fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(ScannerState::default())),
        }
    }
}

pub fn create_scanner() -> Box<dyn ProcessScanner> {
    Box::new(WindowsScanner::new())
}

#[async_trait]
impl ProcessScanner for WindowsScanner {
    async fn scan(&self) -> Result<Vec<ProcessSnapshot>, Box<dyn Error + Send + Sync>> {
        let state = Arc::clone(&self.state);
        tokio::task::spawn_blocking(move || scan_blocking(&state))
            .await
            .map_err(|error| Box::new(error) as Box<dyn Error + Send + Sync>)?
    }
}

struct RawProcessEntry {
    pid: u32,
    create_time: i64,
    image_name: String,
}

struct OwnedHandle(HANDLE);

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: handle was opened by OpenProcess and is owned exclusively here.
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

fn filetime_to_unix_seconds(create_time: i64) -> u64 {
    if create_time <= WINDOWS_TO_UNIX_EPOCH_TICKS {
        return 0;
    }
    ((create_time - WINDOWS_TO_UNIX_EPOCH_TICKS) / TICKS_PER_SECOND) as u64
}

fn query_process_entries(buffer: &mut Vec<u64>) -> Result<Vec<RawProcessEntry>, String> {
    let mut byte_len = buffer.len() * mem::size_of::<u64>();
    let bytes_written = loop {
        let mut return_length = 0_u32;
        // SAFETY: buffer is 8-byte aligned and `byte_len` matches its allocated size.
        let status = unsafe {
            NtQuerySystemInformation(
                SystemProcessInformation,
                buffer.as_mut_ptr() as *mut c_void,
                byte_len as u32,
                &mut return_length,
            )
        };
        if status >= 0 {
            break (return_length as usize).min(byte_len);
        }
        if status == STATUS_INFO_LENGTH_MISMATCH {
            let needed = (return_length as usize)
                .saturating_add(16 * 1024)
                .max(byte_len.saturating_mul(2));
            if needed > MAX_BUFFER_BYTES {
                return Err("Process snapshot exceeded safety size limit.".to_string());
            }
            let words = needed.div_ceil(mem::size_of::<u64>());
            buffer.resize(words, 0);
            byte_len = buffer.len() * mem::size_of::<u64>();
            continue;
        }
        return Err(format!(
            "NtQuerySystemInformation failed with status 0x{:08X}",
            status as u32
        ));
    };

    let bytes = unsafe {
        std::slice::from_raw_parts(buffer.as_ptr() as *const u8, bytes_written)
    };
    let mut entries = Vec::with_capacity(384);
    let mut offset = 0_usize;
    let struct_size = mem::size_of::<SYSTEM_PROCESS_INFORMATION>();
    while offset + struct_size <= bytes.len() {
        // SAFETY: bounds checked above; read_unaligned handles any NextEntryOffset alignment.
        let info = unsafe {
            ptr::read_unaligned(bytes.as_ptr().add(offset) as *const SYSTEM_PROCESS_INFORMATION)
        };
        let pid = info.UniqueProcessId as usize as u32;
        let create_time = i64::from_le_bytes(
            info.Reserved1[CREATE_TIME_RESERVED1_OFFSET..CREATE_TIME_RESERVED1_OFFSET + 8]
                .try_into()
                .expect("8-byte CreateTime slice"),
        );
        let image_name = if !info.ImageName.Buffer.is_null() && info.ImageName.Length >= 2 {
            let len_u16 = (info.ImageName.Length as usize) / 2;
            // SAFETY: kernel-populated UNICODE_STRING inside the same snapshot buffer.
            let wide = unsafe { std::slice::from_raw_parts(info.ImageName.Buffer, len_u16) };
            String::from_utf16_lossy(wide)
        } else {
            String::new()
        };
        if pid != 0 || !image_name.is_empty() {
            entries.push(RawProcessEntry {
                pid,
                create_time,
                image_name,
            });
        }
        if info.NextEntryOffset == 0 {
            break;
        }
        let next_offset = offset.saturating_add(info.NextEntryOffset as usize);
        if next_offset <= offset {
            break;
        }
        offset = next_offset;
    }
    Ok(entries)
}

enum ImagePathLookup {
    Found(String),
    /// Permanent for this non-elevated process (e.g. SYSTEM / svchost / PPL).
    AccessDenied,
    /// Worth retrying on the next scan.
    TransientFailure,
}

/// Queries the full Win32 image path using only `PROCESS_QUERY_LIMITED_INFORMATION`
/// (never `PROCESS_VM_READ`) and closes the handle before returning.
fn query_full_image_path(pid: u32) -> ImagePathLookup {
    if pid == 0 {
        return ImagePathLookup::AccessDenied;
    }
    // SAFETY: plain Win32 call; handle is closed by OwnedHandle on drop.
    let handle = OwnedHandle(unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) });
    if handle.0.is_null() {
        return if unsafe { GetLastError() } == ERROR_ACCESS_DENIED {
            ImagePathLookup::AccessDenied
        } else {
            ImagePathLookup::TransientFailure
        };
    }

    let mut stack_buf = [0_u16; 1024];
    let mut len = stack_buf.len() as u32;
    // SAFETY: `stack_buf` has `len` writable u16 elements.
    if unsafe { QueryFullProcessImageNameW(handle.0, 0, stack_buf.as_mut_ptr(), &mut len) } != 0 {
        return ImagePathLookup::Found(String::from_utf16_lossy(&stack_buf[..len as usize]));
    }
    if unsafe { GetLastError() } != ERROR_INSUFFICIENT_BUFFER {
        return ImagePathLookup::TransientFailure;
    }

    let mut cap = 4096_usize;
    while cap <= MAX_IMAGE_PATH_CHARS {
        let mut heap_buf = vec![0_u16; cap];
        let mut heap_len = heap_buf.len() as u32;
        // SAFETY: `heap_buf` has `heap_len` writable u16 elements.
        if unsafe { QueryFullProcessImageNameW(handle.0, 0, heap_buf.as_mut_ptr(), &mut heap_len) }
            != 0
        {
            return ImagePathLookup::Found(String::from_utf16_lossy(&heap_buf[..heap_len as usize]));
        }
        if unsafe { GetLastError() } != ERROR_INSUFFICIENT_BUFFER {
            return ImagePathLookup::TransientFailure;
        }
        cap *= 2;
    }
    ImagePathLookup::TransientFailure
}

fn exe_name_from_parts(image_name: &str, exe_path: Option<&str>) -> String {
    exe_path
        .and_then(|path| path.rsplit(['\\', '/']).next())
        .filter(|name| !name.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| image_name.to_string())
}

fn scan_blocking(
    state_lock: &Mutex<ScannerState>,
) -> Result<Vec<ProcessSnapshot>, Box<dyn Error + Send + Sync>> {
    struct ResolvedProcess {
        pid: u32,
        started_at_unix: u64,
        exe_name: String,
        exe_path: Option<String>,
        host: Option<&'static emulator::EmulatorHost>,
    }

    // Hold the lock only for the snapshot query and cache update; emulator
    // inspection and window enumeration run unlocked below.
    let resolved = {
        let mut state = state_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let raw_entries = query_process_entries(&mut state.buffer)?;
        let mut next_cache = HashMap::with_capacity(raw_entries.len());
        let mut resolved = Vec::with_capacity(raw_entries.len());
        #[cfg(test)]
        {
            state.last_path_queries = 0;
        }

        for entry in raw_entries {
            let key = (entry.pid, entry.create_time);
            let (cached, cacheable) = if let Some(existing) = state.cache.get(&key) {
                (existing.clone(), true)
            } else {
                #[cfg(test)]
                {
                    state.last_path_queries += 1;
                }
                let (exe_path, cacheable) = match query_full_image_path(entry.pid) {
                    ImagePathLookup::Found(path) => (Some(path), true),
                    ImagePathLookup::AccessDenied => (None, true),
                    ImagePathLookup::TransientFailure => (None, false),
                };
                let exe_name = exe_name_from_parts(&entry.image_name, exe_path.as_deref());
                (CachedProcess { exe_name, exe_path }, cacheable)
            };
            // Keep resolved paths and permanent AccessDenied results (e.g.
            // ~140 SYSTEM/svchost/PPL processes), but retry transient lookup
            // failures on the next scan.
            if cacheable {
                next_cache.insert(key, cached.clone());
            }
            if cached.exe_name.is_empty() {
                continue;
            }
            let host = emulator::host_for(&cached.exe_name);
            resolved.push(ResolvedProcess {
                pid: entry.pid,
                started_at_unix: filetime_to_unix_seconds(entry.create_time),
                exe_name: cached.exe_name,
                exe_path: cached.exe_path,
                host,
            });
        }
        state.cache = next_cache;
        resolved
    };

    // Only invoke sysinfo when at least one known emulator host is running,
    // and only for those emulator PIDs (to read command line and working dir).
    let emulator_pids = resolved
        .iter()
        .filter(|entry| entry.host.is_some())
        .take(16)
        .map(|entry| Pid::from_u32(entry.pid))
        .collect::<Vec<_>>();
    let emulator_system = if emulator_pids.is_empty() {
        None
    } else {
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&emulator_pids),
            false,
            ProcessRefreshKind::nothing()
                .with_cmd(UpdateKind::Always)
                .with_cwd(UpdateKind::Always),
        );
        Some(system)
    };

    let mut processes = BTreeMap::new();
    let mut emulator_processes = Vec::new();
    let mut retroarch_hosts = Vec::new();
    let mut retroarch_inspections = Vec::new();
    for entry in resolved {
        if let Some(host) = entry.host {
            if emulator_processes.len() >= 16 {
                continue;
            }
            let sys_proc = emulator_system
                .as_ref()
                .and_then(|system| system.process(Pid::from_u32(entry.pid)));
            let command_line = host
                .needs_command_line
                .then(|| sys_proc.map(|process| emulator::sanitize_args(process.cmd())))
                .flatten();
            let recent_file = (host.id == "melonds")
                .then(|| entry.exe_path.as_deref().and_then(emulator::melonds_recent_rom))
                .flatten();
            let working_directory = sys_proc.and_then(|process| process.cwd());
            if host.id == "retroarch" {
                retroarch_hosts.push(emulator_processes.len());
                retroarch_inspections.push(retroarch::inspect_process(
                    entry.pid,
                    entry.started_at_unix,
                    entry.exe_path.as_deref(),
                    command_line.as_deref(),
                    working_directory,
                ));
            }
            // RetroArch's follow below, once every running one is known.
            let open_files = (host.id != "retroarch" && !host.content_extensions.is_empty())
                .then(|| emulator::open_content_files(entry.pid, host.content_extensions))
                .flatten()
                // An empty scan distinguishes an ejected disc from unreadable handles.
                .filter(|paths| matches!(host.id, "pcsx2" | "xemu") || !paths.is_empty());
            emulator_processes.push(ProcessSnapshot {
                exe_name: entry.exe_name,
                exe_path: entry.exe_path,
                pid: entry.pid,
                started_at_unix: entry.started_at_unix,
                emulator_id: Some(host.id),
                command_line,
                working_directory: working_directory
                    .map(|path| path.to_string_lossy().to_string())
                    .filter(|path| !path.is_empty()),
                window_title: None,
                open_files,
                recent_file,
                foreground_app: None,
                retroarch: None,
            });
            continue;
        }

        processes.entry(entry.pid).or_insert(ProcessSnapshot {
            exe_name: entry.exe_name,
            exe_path: entry.exe_path,
            pid: entry.pid,
            started_at_unix: entry.started_at_unix,
            emulator_id: None,
            command_line: None,
            working_directory: None,
            window_title: None,
            open_files: None,
            recent_file: None,
            foreground_app: None,
            retroarch: None,
        });
    }

    retroarch::tell_histories_apart(&mut retroarch_inspections);
    for (index, inspection) in retroarch_hosts.into_iter().zip(retroarch_inspections) {
        let snapshot: &mut ProcessSnapshot = &mut emulator_processes[index];
        snapshot.open_files = inspection
            .needs_open_files()
            .then(|| {
                emulator::open_content_files(snapshot.pid, emulator::RETROARCH_OPEN_DISC_EXTENSIONS)
            })
            .flatten()
            .map(|paths| inspection.without_internal_files(paths))
            .filter(|paths| !paths.is_empty());
        snapshot.retroarch = Some(inspection.state);
    }

    if !emulator_processes.is_empty() {
        let title_hosts = emulator_processes
            .iter()
            .filter_map(|snapshot| {
                let host = emulator::host_for(&snapshot.exe_name)?;
                host.needs_window_title.then_some((snapshot.pid, host.id))
            })
            .collect::<HashMap<_, _>>();
        if !title_hosts.is_empty() {
            let titles = emulator::window_titles_for(&title_hosts);
            for snapshot in &mut emulator_processes {
                snapshot.window_title = titles.get(&snapshot.pid).cloned();
            }
        }

        let bluestacks_pids = emulator_processes
            .iter()
            .filter(|snapshot| snapshot.emulator_id == Some("bluestacks"))
            .map(|snapshot| snapshot.pid)
            .collect::<Vec<_>>();
        if !bluestacks_pids.is_empty() {
            let mut apps = bluestacks::foreground_apps(&bluestacks_pids);
            for snapshot in &mut emulator_processes {
                snapshot.foreground_app = apps.remove(&snapshot.pid);
            }
        }
    }

    let mut snapshots = processes.into_values().collect::<Vec<_>>();
    snapshots.extend(emulator_processes);
    Ok(snapshots)
}

#[cfg(test)]
mod tests {
    use super::{filetime_to_unix_seconds, ProcessScanner, WindowsScanner};
    use std::{
        os::windows::process::CommandExt,
        process::{Child, Command, Stdio},
    };
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

    struct TestProcesses(Vec<Child>);

    impl Drop for TestProcesses {
        fn drop(&mut self) {
            for child in &mut self.0 {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    fn spawn_idle_cmd() -> Child {
        let command = std::env::var_os("COMSPEC").expect("Windows command interpreter");
        Command::new(&command)
            .args(["/D", "/Q"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .expect("start test process")
    }

    #[test]
    fn converts_windows_filetime_to_unix_seconds() {
        assert_eq!(filetime_to_unix_seconds(0), 0);
        // 2026-12-07T00:00:00Z = 1796601600 Unix seconds
        let unix_secs = 1_796_601_600_i64;
        let filetime = (unix_secs + 11_644_473_600) * 10_000_000 + 9_999_999;
        assert_eq!(filetime_to_unix_seconds(filetime), unix_secs as u64);
    }

    #[tokio::test]
    async fn retains_every_instance_of_the_same_executable() {
        let mut children = TestProcesses(Vec::new());
        for _ in 0..2 {
            children.0.push(spawn_idle_cmd());
        }

        let scanner = WindowsScanner::new();
        let snapshots = scanner.scan().await.expect("scan processes");
        let pids = children
            .0
            .iter()
            .map(|child| Pid::from_u32(child.id()))
            .collect::<Vec<_>>();
        let mut system = System::new();
        system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&pids),
            false,
            ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
        );

        for child in &children.0 {
            let snapshot = snapshots
                .iter()
                .find(|snapshot| snapshot.pid == child.id())
                .expect("every PID must survive scanning, even with the same name and path");
            assert!(snapshot.exe_path.is_some());
            assert!(snapshot.started_at_unix > 0);
            let sys_proc = system
                .process(Pid::from_u32(child.id()))
                .expect("sysinfo sees child");
            assert_eq!(snapshot.started_at_unix, sys_proc.start_time());
            assert_eq!(
                snapshot.exe_path.as_deref(),
                sys_proc.exe().and_then(|path| path.to_str())
            );
        }
    }

    #[tokio::test]
    async fn reuses_cached_exe_paths_across_scans_and_prunes_exited_processes() {
        let mut child = TestProcesses(vec![spawn_idle_cmd()]);
        let child_pid = child.0[0].id();

        let scanner = WindowsScanner::new();
        let first = scanner.scan().await.expect("first scan");
        let first_queries = scanner.state.lock().unwrap().last_path_queries;
        assert!(first_queries > 10, "cold scan should populate the cache");
        assert!(first.iter().any(|snapshot| snapshot.pid == child_pid));

        let second = scanner.scan().await.expect("second scan");
        let second_queries = scanner.state.lock().unwrap().last_path_queries;
        assert!(second.iter().any(|snapshot| snapshot.pid == child_pid));
        assert!(
            second_queries < first_queries / 4,
            "steady-state scan should reuse cached paths (first={first_queries}, second={second_queries})"
        );

        // Once the process exits, its cache entry is pruned on the next scan.
        let _ = child.0[0].kill();
        let _ = child.0[0].wait();
        child.0.clear();

        let third = scanner.scan().await.expect("third scan");
        assert!(!third.iter().any(|snapshot| snapshot.pid == child_pid));
        assert!(
            !scanner
                .state
                .lock()
                .unwrap()
                .cache
                .keys()
                .any(|&(pid, _)| pid == child_pid),
            "exited PID must be evicted from the cache"
        );
    }
}
