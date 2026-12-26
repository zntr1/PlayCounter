use super::{RetroArchHistoryEntry, RetroArchState};
use serde::{
    de::{IgnoredAny, SeqAccess, Visitor},
    Deserialize, Deserializer,
};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Component, Path, PathBuf, Prefix},
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{
    Foundation::{
        CloseHandle, GetLastError, ERROR_BAD_LENGTH, ERROR_NO_MORE_FILES, ERROR_PARTIAL_COPY,
        HANDLE, INVALID_HANDLE_VALUE,
    },
    Storage::FileSystem::GetDriveTypeW,
    System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, MODULEENTRY32W, TH32CS_SNAPMODULE,
        TH32CS_SNAPMODULE32,
    },
};

const MAX_CFG_BYTES: u64 = 512 * 1024;
const MAX_LPL_BYTES: u64 = 4 * 1024 * 1024;
const MAX_APPEND_CONFIGS: usize = 8;
const MAX_MODULES: usize = 2_048;
const MAX_CORE_FILENAME_CHARS: usize = 128;
const MAX_PATH_CHARS: usize = 1_024;
const MAX_CACHE_ENTRIES: usize = 16;
/// A zip's end record plus its longest possible comment.
const MAX_ZIP_TAIL_BYTES: u64 = 22 + 65_535;
const MAX_ZIP_DIRECTORY_BYTES: u64 = 1024 * 1024;
/// A zip with more files is no packed ROM.
const MAX_ZIP_NAMES: usize = 64;

const HISTORY_FILE: &str = "content_history.lpl";

const INTERNAL_SUBDIRS: &[&str] = &[
    "system",
    "cores",
    "saves",
    "states",
    "config",
    "database",
    "assets",
    "playlists",
    "logs",
    "cheats",
    "overlays",
    "thumbnails",
    "autoconfig",
    "screenshots",
    "shaders",
    "downloads",
    "records",
    "remaps",
];

/// The keys as the config has them. An empty value or "default" is kept: in an
/// appended config it takes back what the main one says.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct CfgSettings {
    history_list_enable: Option<bool>,
    content_history_size: Option<u32>,
    content_history_path: Option<String>,
    content_history_directory: Option<String>,
    playlist_directory: Option<String>,
    system_directory: Option<String>,
}

impl CfgSettings {
    fn apply_overlay(&mut self, overlay: CfgSettings) {
        fn set<T>(target: &mut Option<T>, value: Option<T>) {
            if value.is_some() {
                *target = value;
            }
        }
        set(&mut self.history_list_enable, overlay.history_list_enable);
        set(&mut self.content_history_size, overlay.content_history_size);
        set(&mut self.content_history_path, overlay.content_history_path);
        set(
            &mut self.content_history_directory,
            overlay.content_history_directory,
        );
        set(&mut self.playlist_directory, overlay.playlist_directory);
        set(&mut self.system_directory, overlay.system_directory);
    }

    /// Switched off, or no room for an entry: RetroArch then leaves an old file
    /// in place, and its top entry is not the running game.
    fn history_disabled(&self) -> bool {
        self.history_list_enable == Some(false) || self.content_history_size == Some(0)
    }
}

/// Where the special prefixes of a RetroArch path lead.
#[derive(Clone, Copy, Default)]
struct Bases<'a> {
    exe_dir: Option<&'a Path>,
    home_dir: Option<&'a Path>,
    /// The folder RetroArch was started in, for plain relative paths.
    working_dir: Option<&'a Path>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct FileStamp {
    modified: Option<SystemTime>,
    len: u64,
}

impl FileStamp {
    fn of(path: &Path) -> Option<Self> {
        let meta = fs::metadata(path).ok()?;
        meta.is_file().then(|| Self {
            modified: meta.modified().ok(),
            len: meta.len(),
        })
    }
}

/// Parsed files by path, read again only when their time or size changes.
struct FileCache<T>(HashMap<PathBuf, (FileStamp, T)>);

impl<T> Default for FileCache<T> {
    fn default() -> Self {
        Self(HashMap::new())
    }
}

impl<T: Clone> FileCache<T> {
    fn get_or_read(
        &mut self,
        path: &Path,
        stamp: FileStamp,
        read: impl FnOnce() -> Option<T>,
    ) -> Option<T> {
        if let Some((cached_stamp, value)) = self.0.get(path) {
            if *cached_stamp == stamp {
                return Some(value.clone());
            }
        }
        let value = read()?;
        if self.0.len() >= MAX_CACHE_ENTRIES && !self.0.contains_key(path) {
            self.0.clear();
        }
        self.0.insert(path.to_path_buf(), (stamp, value.clone()));
        Some(value)
    }

    fn last_read(&self, path: &Path) -> Option<T> {
        self.0.get(path).map(|(_, value)| value.clone())
    }
}

#[derive(Default)]
struct Reader {
    configs: FileCache<CfgSettings>,
    histories: FileCache<Option<RetroArchHistoryEntry>>,
    zips: FileCache<Vec<String>>,
    /// Zips on the network that gave no names, and for which start of
    /// RetroArch or which history (its time).
    failed_zips: HashSet<(PathBuf, u64)>,
    #[cfg(test)]
    cfg_reads: usize,
    #[cfg(test)]
    history_reads: usize,
}

static READER: LazyLock<Mutex<Reader>> = LazyLock::new(|| Mutex::new(Reader::default()));

/// RetroArch-owned directories used strictly inside Rust to filter internal
/// handles (BIOS, saves, shaders) without exposing local paths over IPC.
#[derive(Clone, Debug, Default)]
struct InternalDirs(Vec<PathBuf>);

impl InternalDirs {
    fn from_roots(
        exe_dir: Option<&Path>,
        config_dir: Option<&Path>,
        system_dir: Option<PathBuf>,
    ) -> Self {
        let mut dirs = Vec::from_iter(system_dir);
        for root in [exe_dir, config_dir].into_iter().flatten() {
            dirs.extend(INTERNAL_SUBDIRS.iter().map(|sub| root.join(sub)));
        }
        Self(dirs)
    }

    fn without_internal(&self, mut paths: Vec<String>) -> Vec<String> {
        if paths.is_empty() {
            return paths;
        }
        let prefixes = self
            .0
            .iter()
            // Windows reports open files by their real path, and Scoop links
            // `system` and others to a folder elsewhere.
            .flat_map(|dir| [Some(dir.clone()), fs::canonicalize(dir).ok()])
            .flatten()
            .map(|dir| format!("{}\\", normalize_win_path(&dir.to_string_lossy())))
            .collect::<Vec<_>>();
        paths.retain(|path| {
            let path = normalize_win_path(path);
            !prefixes.iter().any(|prefix| path.starts_with(prefix))
        });
        paths
    }
}

/// One running RetroArch: what the tracker gets, and what stays in here.
pub struct Inspection {
    pub state: RetroArchState,
    internal_dirs: InternalDirs,
    /// PID and start time.
    process: (u32, u64),
    history: Option<(PathBuf, FileStamp)>,
}

impl Inspection {
    /// The open files matter only when nothing better names the game: listing
    /// them is the slowest part, and a disc image can be called anything.
    pub fn needs_open_files(&self) -> bool {
        let state = &self.state;
        if state.modules_readable && state.loaded_core.is_none() {
            return false;
        }
        let history_names_the_game = !state.history_shared
            && state.history_top.as_ref().is_some_and(|top| {
                !top.path.is_empty()
                    && same_core(state.loaded_core.as_deref(), top.core_path.as_deref())
            });
        !history_names_the_game
    }

    pub fn without_internal_files(&self, paths: Vec<String>) -> Vec<String> {
        self.internal_dirs.without_internal(paths)
    }
}

fn same_core(loaded: Option<&str>, history_core_path: Option<&str>) -> bool {
    let file_name = |path: &str| {
        path.rsplit(['\\', '/'])
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
    };
    match (loaded, history_core_path) {
        (Some(loaded), Some(core_path)) => file_name(loaded) == file_name(core_path),
        _ => false,
    }
}

/// Whether the entry can be from a RetroArch that runs this core.
fn can_be_from(core: Option<&str>, entry: &RetroArchHistoryEntry) -> bool {
    let recorded = entry
        .core_path
        .as_deref()
        .filter(|path| !path.is_empty() && !path.eq_ignore_ascii_case("DETECT"));
    core.is_none() || recorded.is_none() || same_core(core, recorded)
}

/// What a running RetroArch loaded, for as long as its core stays loaded.
#[derive(Clone)]
struct Running {
    core: Option<String>,
    /// The state of the history that `own` was decided on.
    seen: FileStamp,
    /// Its own entry and when it was written. `None` when that is not clear.
    own: Option<(RetroArchHistoryEntry, Option<u64>)>,
}

/// By PID and start time.
type RunningByProcess = HashMap<(u32, u64), Running>;

static RUNNING: LazyLock<Mutex<RunningByProcess>> = LazyLock::new(Mutex::default);

/// Several RetroArch can write one history, and its top entry is then from
/// whichever loaded a game last, also after that one was closed. So each keeps
/// the entry that was written while it ran, until it is clear it wrote another.
pub fn tell_histories_apart(inspections: &mut [Inspection]) {
    let mut running = RUNNING
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    assign_history_entries(&mut running, inspections);
}

fn assign_history_entries(running: &mut RunningByProcess, inspections: &mut [Inspection]) {
    let before = std::mem::take(running);
    let is_alone = inspections.len() == 1;
    let files = inspections
        .iter()
        .map(|item| {
            let (path, _) = item.history.as_ref()?;
            // One file can have two names through a linked folder.
            let real = (!is_alone).then(|| fs::canonicalize(path).ok()).flatten();
            let path = real.as_deref().unwrap_or(path);
            Some(normalize_win_path(&path.to_string_lossy()))
        })
        .collect::<Vec<_>>();
    // The same RetroArch as in the last scan, with the same core.
    let known = inspections
        .iter()
        .map(|item| {
            let core = item.state.loaded_core.as_deref();
            before.get(&item.process).filter(|last| {
                core.is_none() || last.core.is_none() || last.core.as_deref() == core
            })
        })
        .collect::<Vec<_>>();

    let own = (0..inspections.len())
        .map(|index| {
            let item = &inspections[index];
            let last = known[index].and_then(|last| last.own.clone());
            let (Some((_, stamp)), Some(top)) = (&item.history, &item.state.history_top) else {
                return last;
            };
            if known[index].is_some_and(|known| known.seen == *stamp) {
                return last;
            }
            let written = Some((top.clone(), item.state.history_mtime_unix));
            let could_write = |other: usize| {
                files[other] == files[index]
                    && can_be_from(inspections[other].state.loaded_core.as_deref(), top)
            };
            if !could_write(index) {
                return last;
            }
            let others = (0..inspections.len())
                .filter(|other| *other != index && could_write(*other))
                .map(|other| known[other].and_then(|known| known.own.as_ref()))
                .collect::<Vec<_>>();
            let is_others = others
                .iter()
                .flatten()
                .any(|(entry, _)| entry.path == top.path);
            let is_same = last
                .as_ref()
                .is_some_and(|(entry, _)| entry.path == top.path);
            // One without an entry of its own has just loaded its first game.
            let has_newcomer = others.iter().any(Option::is_none);
            match last {
                _ if others.is_empty() || is_same => written,
                Some(last) => (is_others || has_newcomer).then_some(last),
                None => (!is_others && !has_newcomer).then_some(written).flatten(),
            }
        })
        .collect::<Vec<_>>();

    for (index, own) in own.into_iter().enumerate() {
        let seen = match (&inspections[index].history, known[index]) {
            // Nothing readable yet: look again next time.
            (Some((_, stamp)), _) if inspections[index].state.history_top.is_some() => *stamp,
            (Some(_), Some(known)) => known.seen,
            _ => continue,
        };
        let state = &mut inspections[index].state;
        let core = state
            .loaded_core
            .clone()
            .or_else(|| known[index].and_then(|known| known.core.clone()));
        state.history_shared = own.is_none();
        if let Some((entry, written_at)) = &own {
            state.history_top = Some(entry.clone());
            state.history_mtime_unix = *written_at;
        }
        running.insert(inspections[index].process, Running { core, seen, own });
    }
}

pub fn inspect_process(
    pid: u32,
    started_at_unix: u64,
    exe_path: Option<&str>,
    command_line: Option<&[String]>,
    working_directory: Option<&Path>,
) -> Inspection {
    let (loaded_core, modules_readable) = loaded_core_module(pid);
    let mut state = RetroArchState {
        loaded_core,
        modules_readable,
        history_top: None,
        history_disabled: false,
        history_shared: false,
        history_mtime_unix: None,
        launch_zips: BTreeMap::new(),
    };
    // In the menu no file can name a game.
    if state.modules_readable && state.loaded_core.is_none() {
        return Inspection {
            state,
            internal_dirs: InternalDirs::default(),
            process: (pid, started_at_unix),
            history: None,
        };
    }

    let appdata_dir = std::env::var_os("APPDATA").map(PathBuf::from);
    let home_dir = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from);
    let signals = READER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .read_signals(
            Bases {
                exe_dir: exe_path.and_then(|path| Path::new(path).parent()),
                home_dir: home_dir.as_deref(),
                working_dir: working_directory,
            },
            appdata_dir.as_deref(),
            command_line.unwrap_or(&[]),
            started_at_unix,
        );
    state.history_top = signals.top;
    state.history_disabled = signals.disabled;
    state.history_mtime_unix = signals.mtime_unix;
    state.launch_zips = signals.launch_zips;
    Inspection {
        state,
        internal_dirs: signals.internal_dirs,
        process: (pid, started_at_unix),
        history: signals.history,
    }
}

#[derive(Debug, Default)]
struct HistorySignals {
    top: Option<RetroArchHistoryEntry>,
    disabled: bool,
    mtime_unix: Option<u64>,
    history: Option<(PathBuf, FileStamp)>,
    launch_zips: BTreeMap<String, Vec<String>>,
    internal_dirs: InternalDirs,
}

impl Reader {
    fn read_signals(
        &mut self,
        bases: Bases<'_>,
        appdata_dir: Option<&Path>,
        args: &[String],
        started_at_unix: u64,
    ) -> HistorySignals {
        let (explicit_config, append_configs) = parse_config_args(args);
        let base_config = resolve_base_config_path(bases, appdata_dir, explicit_config.as_deref());
        let config_dir = base_config
            .as_deref()
            .and_then(Path::parent)
            .or(bases.exe_dir);

        let mut settings = CfgSettings::default();
        let appended = append_configs
            .iter()
            .filter_map(|raw| expand_retroarch_path(raw, bases));
        for path in base_config.clone().into_iter().chain(appended) {
            if let Some(parsed) = self.read_cfg_cached(&path) {
                settings.apply_overlay(parsed);
            }
        }

        let mut signals = HistorySignals {
            disabled: settings.history_disabled(),
            launch_zips: self.launch_zips(args, bases, started_at_unix),
            internal_dirs: InternalDirs::from_roots(
                bases.exe_dir,
                config_dir,
                expand_setting(&settings.system_directory, bases),
            ),
            ..HistorySignals::default()
        };
        if signals.disabled {
            return signals;
        }
        let Some((path, stamp)) = resolve_history_file(bases, config_dir, &settings) else {
            return signals;
        };
        signals.mtime_unix = stamp
            .modified
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs());
        let written = signals.mtime_unix.unwrap_or(0);
        signals.top = self.read_history_cached(&path, stamp).map(|mut top| {
            top.inner_names = self.zip_names(expand_retroarch_path(&top.path, bases), written);
            top
        });
        signals.history = Some((path, stamp));
        signals
    }

    fn read_cfg_cached(&mut self, path: &Path) -> Option<CfgSettings> {
        let stamp = FileStamp::of(path).filter(|stamp| stamp.len <= MAX_CFG_BYTES)?;
        self.configs.get_or_read(path, stamp, || {
            #[cfg(test)]
            {
                self.cfg_reads += 1;
            }
            let bytes = read_bounded(path, MAX_CFG_BYTES)?;
            Some(parse_retroarch_cfg(&String::from_utf8_lossy(&bytes)))
        })
    }

    fn read_history_cached(
        &mut self,
        path: &Path,
        stamp: FileStamp,
    ) -> Option<RetroArchHistoryEntry> {
        if stamp.len > MAX_LPL_BYTES {
            return None;
        }
        self.histories
            .get_or_read(path, stamp, || {
                #[cfg(test)]
                {
                    self.history_reads += 1;
                }
                Some(parse_lpl_first_entry(&read_bounded(path, MAX_LPL_BYTES)?))
            })
            .flatten()
    }

    /// The files in the zip `path` names. A zip that is gone while its game
    /// runs keeps the names it had. `occasion`: when RetroArch started, or
    /// wrote the history that names it.
    fn zip_names(&mut self, path: Option<PathBuf>, occasion: u64) -> Vec<String> {
        let Some(path) = path.filter(|path| is_zip(&path.to_string_lossy())) else {
            return Vec::new();
        };
        if is_on_network(&path) {
            return self.network_zip_names(path, occasion);
        }
        match FileStamp::of(&path) {
            Some(stamp) => self
                .zips
                .get_or_read(&path, stamp, || Some(read_zip_names(&path))),
            None => self.zips.last_read(&path),
        }
        .unwrap_or_default()
    }

    /// Read once: a question about a file on a server that is gone can take
    /// 20 seconds, and tracking every other game waits for it. A zip that
    /// gave no names is tried again when its game is opened again.
    fn network_zip_names(&mut self, path: PathBuf, occasion: u64) -> Vec<String> {
        if let Some(names) = self.zips.last_read(&path) {
            return names;
        }
        let attempt = (path, occasion);
        if self.failed_zips.contains(&attempt) {
            return Vec::new();
        }
        let path = &attempt.0;
        let names = FileStamp::of(path).and_then(|stamp| {
            self.zips.get_or_read(path, stamp, || {
                Some(read_zip_names(path)).filter(|names| !names.is_empty())
            })
        });
        if names.is_none() {
            if self.failed_zips.len() >= MAX_CACHE_ENTRIES {
                self.failed_zips.clear();
            }
            self.failed_zips.insert(attempt);
        }
        names.unwrap_or_default()
    }

    /// With these the game has its name before RetroArch writes the history,
    /// and without one. The adapter knows which argument is the game.
    fn launch_zips(
        &mut self,
        args: &[String],
        bases: Bases<'_>,
        started_at_unix: u64,
    ) -> BTreeMap<String, Vec<String>> {
        args.iter()
            .map(|arg| strip_quotes(arg))
            .filter(|arg| is_zip(arg))
            .map(|arg| {
                let path = bases.working_dir.unwrap_or(Path::new("")).join(arg);
                (arg.to_string(), self.zip_names(Some(path), started_at_unix))
            })
            .filter(|(_, names)| !names.is_empty())
            .collect()
    }
}

fn is_zip(path: &str) -> bool {
    path.to_ascii_lowercase().ends_with(".zip")
}

/// Whether `path` is on another computer. Asks about the drive letter only,
/// never the server.
fn is_on_network(path: &Path) -> bool {
    const DRIVE_NO_ROOT_DIR: u32 = 1;
    const DRIVE_REMOTE: u32 = 4;
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return false;
    };
    match prefix.kind() {
        Prefix::UNC(..) | Prefix::VerbatimUNC(..) => true,
        Prefix::Disk(letter) | Prefix::VerbatimDisk(letter) => {
            let root = [letter, b':', b'\\', 0].map(u16::from);
            // SAFETY: `root` is a null-terminated UTF-16 string.
            let kind = unsafe { GetDriveTypeW(root.as_ptr()) };
            // A network drive that lost its server can have no root.
            matches!(kind, DRIVE_REMOTE | DRIVE_NO_ROOT_DIR)
        }
        _ => false,
    }
}

/// Reads a whole file, or nothing when it is larger than `max`. It can have
/// grown since its size was looked up.
fn read_bounded(path: &Path, max: u64) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    File::open(path)
        .ok()?
        .take(max + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() as u64 <= max).then_some(bytes)
}

fn le_u16(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

fn le_u32(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn le_u64(bytes: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_le_bytes(bytes.get(at..at + 8)?.try_into().ok()?))
}

/// Reads only the zip's list of file names, never a file in it. Which of them
/// is the game depends on the core.
fn read_zip_names(path: &Path) -> Vec<String> {
    let names = || {
        let directory = read_zip_directory(path)?;
        names_in_zip_directory(&directory, &path.file_stem()?.to_string_lossy())
    };
    names().unwrap_or_default()
}

fn read_zip_directory(path: &Path) -> Option<Vec<u8>> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let tail_len = len.min(MAX_ZIP_TAIL_BYTES);
    file.seek(SeekFrom::Start(len - tail_len)).ok()?;
    let mut tail = Vec::new();
    file.by_ref().take(tail_len).read_to_end(&mut tail).ok()?;

    let end = tail.windows(4).rposition(|bytes| bytes == b"PK\x05\x06")?;
    let directory_len = u64::from(le_u32(&tail, end + 12)?);
    let directory_start = u64::from(le_u32(&tail, end + 16)?);
    if directory_len > MAX_ZIP_DIRECTORY_BYTES || directory_start + directory_len > len {
        return None;
    }
    file.seek(SeekFrom::Start(directory_start)).ok()?;
    let mut directory = Vec::new();
    file.take(directory_len).read_to_end(&mut directory).ok()?;
    Some(directory)
}

/// `None` when it is damaged or holds too many files.
fn names_in_zip_directory(directory: &[u8], zip_stem: &str) -> Option<Vec<String>> {
    let mut names = Vec::new();
    let mut at = 0;
    while directory.get(at..at + 4) == Some(b"PK\x01\x02") {
        let name_len = usize::from(le_u16(directory, at + 28)?);
        let extra_len = usize::from(le_u16(directory, at + 30)?);
        let comment_len = usize::from(le_u16(directory, at + 32)?);
        let raw = directory.get(at + 46..at + 46 + name_len)?;
        at += 46 + name_len + extra_len + comment_len;
        let raw = raw.rsplit(|byte| matches!(byte, b'/' | b'\\')).next()?;
        if raw.is_empty() {
            continue;
        }
        if names.len() == MAX_ZIP_NAMES {
            return None;
        }
        names.push(match std::str::from_utf8(raw) {
            Ok(name) => name.to_string(),
            // An old zip in some other code page: its ending is still readable.
            Err(_) => {
                let dot = raw.iter().rposition(|byte| *byte == b'.');
                let extension = dot.map(|dot| String::from_utf8_lossy(&raw[dot..]));
                format!("{zip_stem}{}", extension.unwrap_or_default())
            }
        });
    }
    Some(names)
}

struct SnapshotHandle(HANDLE);

impl Drop for SnapshotHandle {
    fn drop(&mut self) {
        if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
            // SAFETY: handle came from CreateToolhelp32Snapshot and is valid.
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

enum ModuleStep {
    Module(String),
    End,
    Failed,
}

/// Lists loaded DLLs in `pid` via Toolhelp32 and finds the first `*_libretro.dll`.
/// Returns `(loaded_core, modules_readable)`.
fn loaded_core_module(pid: u32) -> (Option<String>, bool) {
    if pid == 0 {
        return (None, false);
    }
    let mut handle = INVALID_HANDLE_VALUE;
    for _ in 0..3 {
        // SAFETY: plain Win32 snapshot query for modules of `pid`.
        handle = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid) };
        if handle != INVALID_HANDLE_VALUE && !handle.is_null() {
            break;
        }
        let error = unsafe { GetLastError() };
        if error != ERROR_BAD_LENGTH && error != ERROR_PARTIAL_COPY {
            return (None, false);
        }
    }
    if handle == INVALID_HANDLE_VALUE || handle.is_null() {
        return (None, false);
    }
    let _guard = SnapshotHandle(handle);

    let mut entry: MODULEENTRY32W = unsafe { std::mem::zeroed() };
    entry.dwSize = std::mem::size_of::<MODULEENTRY32W>() as u32;
    let mut started = false;
    find_core(|| {
        // SAFETY: `entry.dwSize` is initialized and `handle` is valid.
        let found = unsafe {
            if started {
                Module32NextW(handle, &mut entry)
            } else {
                Module32FirstW(handle, &mut entry)
            }
        };
        if found == 0 {
            let error = unsafe { GetLastError() };
            // A process without a single module was not really listed.
            return if started && error == ERROR_NO_MORE_FILES {
                ModuleStep::End
            } else {
                ModuleStep::Failed
            };
        }
        started = true;
        let len = entry
            .szModule
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(entry.szModule.len());
        ModuleStep::Module(String::from_utf16_lossy(&entry.szModule[..len]))
    })
}

/// "No core" is only certain once the whole list was read.
fn find_core(mut next: impl FnMut() -> ModuleStep) -> (Option<String>, bool) {
    for _ in 0..MAX_MODULES {
        match next() {
            ModuleStep::Module(name) if is_libretro_core_filename(&name) => {
                return (Some(name), true)
            }
            ModuleStep::Module(_) => {}
            ModuleStep::End => return (None, true),
            ModuleStep::Failed => return (None, false),
        }
    }
    (None, false)
}

fn is_libretro_core_filename(name: &str) -> bool {
    let trimmed = name.trim();
    trimmed.chars().count() <= MAX_CORE_FILENAME_CHARS
        && trimmed.len() > "_libretro.dll".len()
        && trimmed.to_ascii_lowercase().ends_with("_libretro.dll")
}

fn parse_config_args(args: &[String]) -> (Option<String>, Vec<String>) {
    let mut explicit_config = None;
    let mut append_configs = Vec::new();
    let mut args = args.iter().map(|arg| strip_quotes(arg));

    while let Some(raw) = args.next() {
        if raw == "--" {
            break;
        }
        let (flag, value) = match raw.split_once('=') {
            Some((flag, value)) if flag.starts_with("--") => (flag, Some(value)),
            _ => (raw, None),
        };
        let is_config = flag == "-c" || flag.eq_ignore_ascii_case("--config");
        if !is_config && !flag.eq_ignore_ascii_case("--appendconfig") {
            continue;
        }
        let Some(value) = value.or_else(|| args.next()).map(strip_quotes) else {
            break;
        };
        if is_config {
            if !value.is_empty() {
                explicit_config = Some(value.to_string());
            }
            continue;
        }
        // RetroArch separates several files with "|" only; a comma can be
        // part of a file name.
        append_configs.extend(
            value
                .split('|')
                .map(strip_quotes)
                .filter(|part| !part.is_empty())
                .map(str::to_string),
        );
    }

    append_configs.truncate(MAX_APPEND_CONFIGS);
    (explicit_config, append_configs)
}

fn resolve_base_config_path(
    bases: Bases<'_>,
    appdata_dir: Option<&Path>,
    explicit_config: Option<&str>,
) -> Option<PathBuf> {
    if let Some(expanded) = explicit_config.and_then(|raw| expand_retroarch_path(raw, bases)) {
        return Some(expanded);
    }
    let portable = bases.exe_dir.map(|dir| dir.join("retroarch.cfg"));
    let installed = appdata_dir.map(|dir| dir.join("RetroArch").join("retroarch.cfg"));
    [portable.clone(), installed]
        .into_iter()
        .flatten()
        .find(|path| path.is_file())
        .or(portable)
}

fn parse_retroarch_cfg(text: &str) -> CfgSettings {
    let mut settings = CfgSettings::default();
    for raw_line in text.trim_start_matches('\u{feff}').lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, raw_value)) = line.split_once('=') else {
            continue;
        };
        let value = parse_cfg_value(raw_value);
        match key.trim() {
            "history_list_enable" => {
                if value.eq_ignore_ascii_case("true") || value == "1" {
                    settings.history_list_enable = Some(true);
                } else if value.eq_ignore_ascii_case("false") || value == "0" {
                    settings.history_list_enable = Some(false);
                }
            }
            "content_history_size" => settings.content_history_size = value.parse().ok(),
            "content_history_path" => settings.content_history_path = Some(value.to_string()),
            // The short name is RetroArch 1.9's.
            "content_history_directory" | "content_history_dir" => {
                settings.content_history_directory = Some(value.to_string());
            }
            "playlist_directory" => settings.playlist_directory = Some(value.to_string()),
            "system_directory" => settings.system_directory = Some(value.to_string()),
            _ => {}
        }
    }
    settings
}

fn parse_cfg_value(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(after_open) = trimmed.strip_prefix('"') {
        if let Some(close) = after_open.find('"') {
            return after_open[..close].trim();
        }
    }
    trimmed.split('#').next().unwrap_or("").trim()
}

fn expand_setting(value: &Option<String>, bases: Bases<'_>) -> Option<PathBuf> {
    expand_retroarch_path(value.as_deref()?, bases)
}

/// Expands RetroArch special path prefixes matching `fill_pathname_expand_special`:
/// - `:\` and `:/` expand strictly against `exe_dir` (never `config_dir`)
/// - `~\` and `~/` expand against `home_dir`
/// - A plain relative path belongs to the folder RetroArch was started in.
/// - Rejects any `..` parent traversal segments.
fn expand_retroarch_path(raw: &str, bases: Bases<'_>) -> Option<PathBuf> {
    let trimmed = strip_quotes(raw);
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("default") {
        return None;
    }
    let after = |prefix: char| {
        let rest = trimmed.strip_prefix(prefix)?;
        (rest.is_empty() || rest.starts_with(['\\', '/'])).then_some(rest)
    };
    let (base, relative) = if let Some(rest) = after(':') {
        (bases.exe_dir, rest)
    } else if let Some(rest) = after('~') {
        (bases.home_dir, rest)
    } else if Path::new(trimmed).is_absolute() {
        let path = PathBuf::from(trimmed);
        return (!has_parent_traversal(&path)).then_some(path);
    } else {
        (bases.working_dir.or(bases.exe_dir), trimmed)
    };
    let relative = Path::new(relative.trim_start_matches(['\\', '/']));
    if relative.is_absolute() || has_parent_traversal(relative) {
        return None;
    }
    Some(base?.join(relative))
}

fn has_parent_traversal(path: &Path) -> bool {
    path.components()
        .any(|component| matches!(component, Component::ParentDir))
}

/// Where RetroArch keeps its history, which it works out again at every start:
/// a folder of its own, since 1.22.2 `<playlists>\builtin`, before that next to
/// the config. A `content_history_path` in the config is only its note of the
/// last time, except in versions before 1.10. Whoever has two profiles has two
/// histories: the other one says nothing about this RetroArch, however new.
fn resolve_history_file(
    bases: Bases<'_>,
    config_dir: Option<&Path>,
    settings: &CfgSettings,
) -> Option<(PathBuf, FileStamp)> {
    let existing = |dir: PathBuf| {
        let path = dir.join(HISTORY_FILE);
        FileStamp::of(&path).map(|stamp| (path, stamp))
    };
    if let Some(dir) = expand_setting(&settings.content_history_directory, bases) {
        return existing(dir);
    }

    let own_playlists = expand_setting(&settings.playlist_directory, bases);
    let default_playlists = |root: Option<&Path>| root.map(|dir| dir.join("playlists"));
    let playlists = own_playlists
        .clone()
        .or_else(|| default_playlists(bases.exe_dir));
    // Both exist when the player went back to an older version.
    let own = newest([
        playlists.and_then(|dir| existing(dir.join("builtin"))),
        config_dir.map(Path::to_path_buf).and_then(existing),
    ]);
    let noted = || {
        let path = expand_setting(&settings.content_history_path, bases)?;
        let of_other_playlists =
            own_playlists.is_some() && path.parent().is_some_and(|dir| dir.ends_with("builtin"));
        if of_other_playlists {
            return None;
        }
        FileStamp::of(&path).map(|stamp| (path, stamp))
    };
    let elsewhere = || {
        if own_playlists.is_some() {
            return None;
        }
        newest([
            default_playlists(config_dir).and_then(|dir| existing(dir.join("builtin"))),
            bases.exe_dir.map(Path::to_path_buf).and_then(existing),
            default_playlists(config_dir).and_then(existing),
            default_playlists(bases.exe_dir).and_then(existing),
        ])
    };
    own.or_else(noted).or_else(elsewhere)
}

fn newest<const N: usize>(
    files: [Option<(PathBuf, FileStamp)>; N],
) -> Option<(PathBuf, FileStamp)> {
    files
        .into_iter()
        .flatten()
        .max_by_key(|(_, stamp)| stamp.modified)
}

fn parse_lpl_first_entry(bytes: &[u8]) -> Option<RetroArchHistoryEntry> {
    let inflated;
    let bytes = if bytes.starts_with(RZIP_MAGIC) {
        inflated = inflate_rzip(bytes)?;
        &inflated
    } else {
        bytes
    };
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim_start_matches('\u{feff}');
    let entry = if text.trim_start().starts_with('{') {
        serde_json::from_str::<Playlist>(text).ok()?.items?
    } else {
        parse_legacy_first_item(text)?
    };
    entry.into_history_entry()
}

/// "#RZIPv", the format version 1, "#".
const RZIP_MAGIC: &[u8] = b"#RZIPv\x01#";

/// `playlist_compression`: RetroArch's own container, 20 bytes of header (magic,
/// chunk size, total size), then chunks of a length and a zlib stream each.
fn inflate_rzip(bytes: &[u8]) -> Option<Vec<u8>> {
    let chunk_size = le_u32(bytes, 8)? as usize;
    let total = le_u64(bytes, 12)?;
    if chunk_size == 0 || total == 0 || total > MAX_LPL_BYTES {
        return None;
    }
    let total = total as usize;
    let mut rest = bytes.get(20..)?;
    let mut inflated = Vec::new();
    while inflated.len() < total {
        let len = le_u32(rest, 0)? as usize;
        let chunk = rest.get(4..)?.get(..len)?;
        let expected = chunk_size.min(total - inflated.len());
        let data = miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(chunk, expected).ok()?;
        if data.len() != expected {
            return None;
        }
        inflated.extend(data);
        rest = &rest[4 + len..];
    }
    rest.is_empty().then_some(inflated)
}

#[derive(Deserialize)]
struct Playlist {
    #[serde(default, deserialize_with = "first_item")]
    items: Option<PlaylistItem>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct PlaylistItem {
    path: Option<String>,
    label: Option<String>,
    core_path: Option<String>,
    core_name: Option<String>,
}

/// Keeps the first item and only checks the rest: a history can hold thousands.
fn first_item<'de, D: Deserializer<'de>>(items: D) -> Result<Option<PlaylistItem>, D::Error> {
    struct FirstItem;
    impl<'de> Visitor<'de> for FirstItem {
        type Value = Option<PlaylistItem>;
        fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
            formatter.write_str("a list of playlist items")
        }
        fn visit_seq<A: SeqAccess<'de>>(self, mut items: A) -> Result<Self::Value, A::Error> {
            let first = items.next_element()?;
            while items.next_element::<IgnoredAny>()?.is_some() {}
            Ok(first)
        }
    }
    items.deserialize_seq(FirstItem)
}

/// The old plain-text format: path, label, core path, core name and two more, one
/// line each, also when empty. With fewer lines it is still being written. The
/// core path tells it from any other text.
fn parse_legacy_first_item(text: &str) -> Option<PlaylistItem> {
    const LINES: usize = 6;
    let lines = text.lines().take(LINES).collect::<Vec<_>>();
    if lines.len() < LINES {
        return None;
    }
    let line = |index: usize| Some(lines[index].to_string());
    let item = PlaylistItem {
        path: line(0),
        label: line(1),
        core_path: line(2),
        core_name: line(3),
    };
    let core = item.core_path.as_deref()?.trim();
    (core.eq_ignore_ascii_case("DETECT") || is_core_path(core)).then_some(item)
}

fn is_core_path(path: &str) -> bool {
    path.rsplit(['\\', '/'])
        .next()
        .is_some_and(is_libretro_core_filename)
}

impl PlaylistItem {
    fn into_history_entry(self) -> Option<RetroArchHistoryEntry> {
        // Cutting a path would change the file it names.
        let path = |value: Option<String>| {
            let value = value.unwrap_or_default().trim().to_string();
            (value.chars().count() <= MAX_PATH_CHARS && !value.contains(char::is_control))
                .then_some(value)
        };
        let text = |value: Option<String>, max| {
            let value = value?.trim().chars().take(max).collect::<String>();
            (!value.is_empty()).then_some(value)
        };
        let entry = RetroArchHistoryEntry {
            path: path(self.path)?,
            label: text(self.label, 256),
            core_path: Some(path(self.core_path)?).filter(|value| !value.is_empty()),
            core_name: text(self.core_name, 128),
            inner_names: Vec::new(),
        };
        (!entry.path.is_empty() || entry.core_path.is_some()).then_some(entry)
    }
}

fn strip_quotes(value: &str) -> &str {
    let trimmed = value.trim();
    if trimmed.len() >= 2
        && ((trimmed.starts_with('"') && trimmed.ends_with('"'))
            || (trimmed.starts_with('\'') && trimmed.ends_with('\'')))
    {
        trimmed[1..trimmed.len() - 1].trim()
    } else {
        trimmed
    }
}

fn normalize_win_path(raw: &str) -> String {
    let path = raw.trim().replace('/', "\\");
    let path = match path.strip_prefix(r"\\?\UNC\") {
        Some(share) => format!(r"\\{share}"),
        None => path.trim_start_matches(r"\\?\").to_string(),
    };
    path.trim_end_matches('\\').to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "playcounter-retroarch-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn in_exe_dir(exe_dir: &Path) -> Bases<'_> {
        Bases {
            exe_dir: Some(exe_dir),
            ..Bases::default()
        }
    }

    fn playlist(path: &str) -> String {
        serde_json::json!({ "version": "1.5", "items": [{
            "path": path,
            "label": "",
            "core_path": r"C:\RetroArch\cores\snes9x_libretro.dll",
            "core_name": "Nintendo - SNES / SFC (Snes9x)",
        }] })
        .to_string()
    }

    /// Writes a file with its folders, `age` seconds old.
    fn write_aged(path: &Path, content: impl AsRef<[u8]>, age: u64) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
        File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(SystemTime::now() - Duration::from_secs(age))
            .unwrap();
    }

    fn top_path(exe_dir: &Path, args: &[String]) -> Option<String> {
        Reader::default()
            .read_signals(in_exe_dir(exe_dir), None, args, 0)
            .top
            .map(|top| top.path)
    }

    #[test]
    fn parses_retroarch_cfg_keys_sentinels_and_comments() {
        let parsed = parse_retroarch_cfg(
            r#"
# RetroArch config
history_list_enable = "false"
content_history_size = "200"
content_history_path = ":\content_history.lpl"
content_history_directory = "default"
playlist_directory = ":\playlists"
system_directory = "D:\RetroArch\my_bios" # custom bios dir
"#,
        );
        assert_eq!(
            parsed,
            CfgSettings {
                history_list_enable: Some(false),
                content_history_size: Some(200),
                content_history_path: Some(r":\content_history.lpl".into()),
                content_history_directory: Some("default".into()),
                playlist_directory: Some(r":\playlists".into()),
                system_directory: Some(r"D:\RetroArch\my_bios".into()),
            }
        );
        let old = parse_retroarch_cfg("content_history_dir = \"D:\\hist\"");
        assert_eq!(old.content_history_directory.as_deref(), Some(r"D:\hist"));
    }

    #[test]
    fn expands_colon_prefix_strictly_against_exe_dir_not_config_dir() {
        let bases = Bases {
            exe_dir: Some(Path::new(r"C:\RetroArch")),
            home_dir: Some(Path::new(r"C:\Users\River")),
            working_dir: Some(Path::new(r"D:\Start")),
        };
        for (raw, expected) in [
            (
                r":\content_history.lpl",
                Some(r"C:\RetroArch\content_history.lpl"),
            ),
            (":/playlists/a.lpl", Some(r"C:\RetroArch\playlists\a.lpl")),
            (
                r"~\RetroArch\a.lpl",
                Some(r"C:\Users\River\RetroArch\a.lpl"),
            ),
            // A plain relative path belongs to the folder it was started in.
            (r"cfg\my.cfg", Some(r"D:\Start\cfg\my.cfg")),
            (r":\..\secret.lpl", None),
            (r"D:\RetroArch\..\secret.lpl", None),
            ("default", None),
            ("", None),
        ] {
            assert_eq!(
                expand_retroarch_path(raw, bases),
                expected.map(PathBuf::from),
                "{raw}"
            );
        }
        let without_start = Bases {
            working_dir: None,
            ..bases
        };
        assert_eq!(
            expand_retroarch_path("my.cfg", without_start),
            Some(PathBuf::from(r"C:\RetroArch\my.cfg"))
        );
    }

    #[test]
    fn reads_the_history_where_each_setup_keeps_it() {
        // What RetroArch 1.22.2 left behind in a live run of each setup.
        for (label, cfg, file) in [
            (
                "fresh, saving off",
                "config_save_on_exit = \"false\"",
                r"playlists\builtin",
            ),
            (
                "fresh, saving on",
                "content_history_directory = \"default\"\ncontent_history_path = \":\\playlists\\builtin\\content_history.lpl\"\nplaylist_directory = \":\\playlists\"",
                r"playlists\builtin",
            ),
            (
                "custom folder, saving off",
                "content_history_directory = \":\\myhist\"",
                "myhist",
            ),
            (
                "own playlist folder",
                "playlist_directory = \":\\lists\"",
                r"lists\builtin",
            ),
            (
                "updated, the config still names the old place",
                "content_history_path = \":\\content_history.lpl\"",
                r"playlists\builtin",
            ),
            ("before 1.22.2", "", ""),
        ] {
            let exe_dir = temp_dir("places");
            fs::write(exe_dir.join("retroarch.cfg"), cfg).unwrap();
            let history = exe_dir.join(file).join(HISTORY_FILE);
            write_aged(&history, playlist(r"D:\ROMs\smw.sfc"), 0);
            assert_eq!(
                top_path(&exe_dir, &[]).as_deref(),
                Some(r"D:\ROMs\smw.sfc"),
                "{label}"
            );
            fs::remove_dir_all(exe_dir).unwrap();
        }
    }

    #[test]
    fn of_several_histories_the_one_written_last_counts() {
        let exe_dir = temp_dir("newest");
        fs::write(
            exe_dir.join("retroarch.cfg"),
            "content_history_path = \":\\content_history.lpl\"",
        )
        .unwrap();
        let old = exe_dir.join(HISTORY_FILE);
        let new = exe_dir.join(r"playlists\builtin").join(HISTORY_FILE);
        write_aged(&old, playlist("old.sfc"), 60);
        write_aged(&new, playlist("new.sfc"), 0);
        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("new.sfc"));

        // Back on an older version.
        write_aged(&new, playlist("new.sfc"), 120);
        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("old.sfc"));

        // Nothing else stands in for a folder of its own without a history yet.
        fs::write(
            exe_dir.join("retroarch.cfg"),
            "content_history_directory = \":\\own\"",
        )
        .unwrap();
        assert_eq!(top_path(&exe_dir, &[]), None);
        fs::remove_dir_all(exe_dir).unwrap();
    }

    #[test]
    fn a_newer_history_of_another_profile_does_not_count() {
        let exe_dir = temp_dir("profiles");
        let config = exe_dir.join("other.cfg");
        let args = ["retroarch.exe", "-c", &config.display().to_string()].map(String::from);
        let theirs = exe_dir.join(r"playlists\builtin").join(HISTORY_FILE);
        let own = exe_dir.join(r"other\builtin").join(HISTORY_FILE);
        write_aged(&theirs, playlist("theirs.sfc"), 0);
        for note in [
            "",
            "content_history_path = \":\\playlists\\builtin\\content_history.lpl\"",
            "content_history_path = \":\\content_history.lpl\"",
        ] {
            fs::write(
                &config,
                format!("playlist_directory = \":\\other\"\n{note}"),
            )
            .unwrap();
            // Its first game is not in a history yet.
            assert_eq!(top_path(&exe_dir, &args), None, "{note}");
            write_aged(&own, playlist("own.sfc"), 60);
            assert_eq!(
                top_path(&exe_dir, &args).as_deref(),
                Some("own.sfc"),
                "{note}"
            );
            fs::remove_file(&own).unwrap();
        }
        // The other profile still has its own.
        write_aged(&own, playlist("own.sfc"), 0);
        write_aged(&theirs, playlist("theirs.sfc"), 60);
        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("theirs.sfc"));
        fs::remove_dir_all(exe_dir).unwrap();
    }

    #[test]
    fn the_path_in_the_config_counts_when_nothing_else_is_there() {
        let exe_dir = temp_dir("noted");
        fs::write(
            exe_dir.join("retroarch.cfg"),
            "content_history_path = \":\\mine\\content_history.lpl\"",
        )
        .unwrap();
        // RetroArch 1.9 wrote to the path in the config.
        let noted = exe_dir.join("mine").join(HISTORY_FILE);
        write_aged(&noted, playlist("noted.sfc"), 0);
        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("noted.sfc"));
        // After an update it is only a note of where the history was.
        let new = exe_dir.join(r"playlists\builtin").join(HISTORY_FILE);
        write_aged(&new, playlist("new.sfc"), 60);
        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("new.sfc"));
        fs::remove_file(&noted).unwrap();
        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("new.sfc"));
        fs::remove_dir_all(exe_dir).unwrap();
    }

    #[test]
    fn a_history_that_is_off_or_has_no_room_is_not_read() {
        for cfg in [
            "history_list_enable = \"false\"",
            "content_history_size = \"0\"",
        ] {
            let exe_dir = temp_dir("disabled");
            fs::write(exe_dir.join("retroarch.cfg"), cfg).unwrap();
            write_aged(&exe_dir.join(HISTORY_FILE), playlist("old.sfc"), 0);
            let signals = Reader::default().read_signals(in_exe_dir(&exe_dir), None, &[], 0);
            assert!(signals.disabled, "{cfg}");
            assert_eq!(signals.top, None, "{cfg}");
            fs::remove_dir_all(exe_dir).unwrap();
        }
    }

    #[test]
    fn appended_configs_override_reset_and_are_cached() {
        let exe_dir = temp_dir("append");
        let main = exe_dir.join("retroarch.cfg");
        // A comma in a file name is no separator.
        let append = exe_dir.join("my, own.cfg");
        fs::write(&main, "content_history_directory = \":\\main\"").unwrap();
        fs::write(&append, "content_history_directory = \":\\other\"").unwrap();
        write_aged(
            &exe_dir.join("main").join(HISTORY_FILE),
            playlist("main.sfc"),
            0,
        );
        let other = exe_dir.join("other").join(HISTORY_FILE);
        write_aged(&other, playlist("other.sfc"), 60);
        write_aged(&exe_dir.join(HISTORY_FILE), playlist("default.sfc"), 0);

        assert_eq!(top_path(&exe_dir, &[]).as_deref(), Some("main.sfc"));

        let args = vec![format!("--appendconfig={}", append.display())];
        let mut reader = Reader::default();
        let mut read = |args: &[String]| {
            let signals = reader.read_signals(in_exe_dir(&exe_dir), None, args, 0);
            (
                signals.top.unwrap().path,
                reader.cfg_reads,
                reader.history_reads,
            )
        };
        assert_eq!(read(&args), ("other.sfc".to_string(), 2, 1));
        assert_eq!(read(&args), ("other.sfc".to_string(), 2, 1));
        write_aged(&other, playlist("next.sfc"), 0);
        assert_eq!(read(&args), ("next.sfc".to_string(), 2, 2));

        // "default" takes the main config's folder back.
        fs::write(&append, "content_history_directory = \"default\"").unwrap();
        assert_eq!(read(&args).0, "default.sfc");
        fs::remove_dir_all(exe_dir).unwrap();
    }

    #[test]
    fn an_explicit_config_decides_where_the_history_is() {
        let root = temp_dir("explicit");
        let exe_dir = root.join("app");
        let config = root.join("cfg").join("custom.cfg");
        write_aged(&config, "", 0);
        write_aged(
            &root.join("cfg").join(HISTORY_FILE),
            playlist("custom.sfc"),
            0,
        );
        let args = ["-c".to_string(), config.display().to_string()];
        assert_eq!(top_path(&exe_dir, &args).as_deref(), Some("custom.sfc"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn several_appended_configs_are_split_at_the_pipe_only() {
        let (config, appended) = parse_config_args(&[
            "--appendconfig".to_string(),
            r#""D:\a, b.cfg|D:\c.cfg""#.to_string(),
            "-c".to_string(),
            "main.cfg".to_string(),
        ]);
        assert_eq!(config.as_deref(), Some("main.cfg"));
        assert_eq!(appended, [r"D:\a, b.cfg", r"D:\c.cfg"]);
        // Cut off after the flag.
        assert_eq!(parse_config_args(&["-c".to_string()]), (None, vec![]));
    }

    /// The container as RetroArch 1.22.2 writes it.
    fn rzip(data: &[u8], chunk_size: usize) -> Vec<u8> {
        let mut file = RZIP_MAGIC.to_vec();
        file.extend((chunk_size as u32).to_le_bytes());
        file.extend((data.len() as u64).to_le_bytes());
        for chunk in data.chunks(chunk_size) {
            let packed = miniz_oxide::deflate::compress_to_vec_zlib(chunk, 6);
            file.extend((packed.len() as u32).to_le_bytes());
            file.extend(packed);
        }
        file
    }

    #[test]
    fn reads_compressed_histories_and_refuses_damaged_ones() {
        let json = playlist(r"D:\ROMs\game.zip#Inner.sfc");
        for chunk_size in [131_072, 50] {
            let file = rzip(json.as_bytes(), chunk_size);
            let entry = parse_lpl_first_entry(&file).unwrap();
            assert_eq!(entry.path, r"D:\ROMs\game.zip#Inner.sfc");

            for cut in [8, 20, 23, file.len() - 1] {
                assert_eq!(parse_lpl_first_entry(&file[..cut]), None, "cut at {cut}");
            }
            let mut damaged = file.clone();
            damaged[30] ^= 0xff;
            assert_eq!(parse_lpl_first_entry(&damaged), None);
            let mut trailing = file.clone();
            trailing.push(0);
            assert_eq!(parse_lpl_first_entry(&trailing), None);
        }
        // Chunks shorter than the header says.
        let mut short = rzip(json.as_bytes(), 40);
        short[8..12].copy_from_slice(&50_u32.to_le_bytes());
        assert_eq!(parse_lpl_first_entry(&short), None);
        // Claims more than the limit, and a chunk that inflates past its size.
        let mut huge = rzip(json.as_bytes(), 131_072);
        huge[12..20].copy_from_slice(&u64::MAX.to_le_bytes());
        assert_eq!(parse_lpl_first_entry(&huge), None);
        let mut bomb = rzip(&vec![b' '; 100_000], 100_000);
        bomb[8..12].copy_from_slice(&16_u32.to_le_bytes());
        assert_eq!(parse_lpl_first_entry(&bomb), None);
    }

    #[test]
    fn parses_json_and_the_old_text_format() {
        let bom = format!("\u{feff}{}", playlist(r"D:\ROMs\smw.sfc"));
        let entry = parse_lpl_first_entry(bom.as_bytes()).unwrap();
        assert_eq!(entry.path, r"D:\ROMs\smw.sfc");
        assert_eq!(entry.label, None);
        assert_eq!(
            entry.core_name.as_deref(),
            Some("Nintendo - SNES / SFC (Snes9x)")
        );

        let text = "D:\\ROMs\\Aladdin (USA).md\n\nC:\\RA\\cores\\genesis_plus_gx_libretro.dll\nSega (Genesis Plus GX)\n00000000|crc\nSega.lpl\n";
        let entry = parse_lpl_first_entry(text.as_bytes()).unwrap();
        assert_eq!(entry.path, r"D:\ROMs\Aladdin (USA).md");
        assert_eq!(entry.label, None);
        assert_eq!(
            entry.core_path.as_deref(),
            Some(r"C:\RA\cores\genesis_plus_gx_libretro.dll")
        );
        assert_eq!(entry.core_name.as_deref(), Some("Sega (Genesis Plus GX)"));

        let bad_bytes =
            b"D:\\ROMs\\Caf\xe9.sfc\nCafe\nC:\\RetroArch\\cores\\snes9x_libretro.dll\nSnes9x\n\n\n";
        let entry = parse_lpl_first_entry(bad_bytes).unwrap();
        assert!(entry.path.starts_with(r"D:\ROMs\Caf"));
    }

    #[test]
    fn an_old_playlist_counts_with_a_whole_entry_only() {
        let core = r"C:\RA\cores\snes9x_libretro.dll";
        let read = |text: &str| parse_lpl_first_entry(text.as_bytes());
        let whole = format!("smw.sfc\r\nMario\r\n{core}\r\nSnes9x\r\n0|crc\r\n\r\n");
        let entry = read(&whole).unwrap();
        assert_eq!(
            (entry.path.as_str(), entry.label.as_deref()),
            ("smw.sfc", Some("Mario"))
        );
        // Written halfway.
        for lines in 0..6 {
            let part = whole.split_inclusive('\n').take(lines).collect::<String>();
            assert_eq!(read(&part), None, "{lines} lines");
        }
        // A core running without a file: its first line is empty.
        let entry = read(&format!("\n\n{core}\nSnes9x\n\n\nold.sfc\n")).unwrap();
        assert_eq!(entry.path, "");
        assert_eq!(entry.core_path.as_deref(), Some(core));
    }

    #[test]
    fn other_text_is_not_a_history() {
        let long_path = playlist(&format!(r"D:\{}.sfc", "a".repeat(MAX_PATH_CHARS)));
        for text in [
            "",
            "private note",
            "a\nb\nc\nd\n",
            "{not valid json",
            r#"{"items":[{"path":"D:\\a.sfc"}"#,
            r#"{"items":[]}"#,
            r#"{"items":[{"path":"","label":"Broken","core_path":""}]}"#,
            r#"{"items":[{"path":"D:\\a\nb.sfc"}]}"#,
            &long_path,
        ] {
            assert_eq!(parse_lpl_first_entry(text.as_bytes()), None, "{text}");
        }
        assert_eq!(parse_lpl_first_entry(&[0x78, 0x9C, 0xFF, 0x00]), None);
    }

    #[test]
    fn only_the_first_of_many_items_is_kept() {
        let items = (0..5_000)
            .map(|index| serde_json::json!({ "path": format!("{index}.sfc") }))
            .collect::<Vec<_>>();
        let text = serde_json::json!({ "items": items }).to_string();
        assert_eq!(
            parse_lpl_first_entry(text.as_bytes()).unwrap().path,
            "0.sfc"
        );
    }

    #[test]
    fn files_over_the_limit_are_not_read() {
        let dir = temp_dir("limit");
        let path = dir.join("file");
        fs::write(&path, b"12345").unwrap();
        assert_eq!(read_bounded(&path, 5).as_deref(), Some(&b"12345"[..]));
        assert_eq!(read_bounded(&path, 4), None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_file_known_to_be_too_large_is_not_opened() {
        let exe_dir = temp_dir("too-large");
        let mut reader = Reader::default();
        let mut reads = |config: u64, history: u64| {
            for (name, len) in [("retroarch.cfg", config), (HISTORY_FILE, history)] {
                File::create(exe_dir.join(name))
                    .unwrap()
                    .set_len(len)
                    .unwrap();
            }
            let signals = reader.read_signals(in_exe_dir(&exe_dir), None, &[], 0);
            assert_eq!(signals.top, None);
            (reader.cfg_reads, reader.history_reads)
        };
        assert_eq!(reads(MAX_CFG_BYTES + 1, MAX_LPL_BYTES + 1), (0, 0));
        assert_eq!(reads(MAX_CFG_BYTES, MAX_LPL_BYTES), (1, 1));
        fs::remove_dir_all(exe_dir).unwrap();
    }

    #[test]
    fn a_half_written_history_is_read_again() {
        let exe_dir = temp_dir("partial");
        let history = exe_dir.join(HISTORY_FILE);
        let mut reader = Reader::default();
        let mut read = || {
            let signals = reader.read_signals(in_exe_dir(&exe_dir), None, &[], 0);
            signals.top.map(|top| top.path)
        };
        fs::write(&history, "{\"items\":[{\"path\":\"D").unwrap();
        assert_eq!(read(), None);
        fs::write(&history, playlist("smw.sfc")).unwrap();
        assert_eq!(read().as_deref(), Some("smw.sfc"));
        fs::remove_dir_all(exe_dir).unwrap();
    }

    /// A zip with empty files of these names.
    fn zip(files: &[&[u8]]) -> Vec<u8> {
        let (mut body, mut directory) = (Vec::new(), Vec::new());
        for name in files {
            let offset = body.len() as u32;
            let len = (name.len() as u16).to_le_bytes();
            body.extend(b"PK\x03\x04");
            body.extend([0; 22]);
            body.extend(len);
            body.extend([0; 2]);
            body.extend(*name);
            directory.extend(b"PK\x01\x02");
            directory.extend([0; 24]);
            directory.extend(len);
            directory.extend([0; 12]);
            directory.extend(offset.to_le_bytes());
            directory.extend(*name);
        }
        let start = body.len() as u32;
        let count = (files.len() as u16).to_le_bytes();
        body.extend(&directory);
        body.extend(b"PK\x05\x06\0\0\0\0");
        body.extend(count);
        body.extend(count);
        body.extend((directory.len() as u32).to_le_bytes());
        body.extend(start.to_le_bytes());
        body.extend(b"\x07\0comment");
        body
    }

    #[test]
    fn lists_the_files_in_a_zip() {
        let dir = temp_dir("zip");
        let path = dir.join("Tetris DX.zip");
        for (files, expected) in [
            (
                vec![&b"readme.txt"[..], b"roms/", b"roms/Tetris DX.GBC"],
                vec!["readme.txt", "Tetris DX.GBC"],
            ),
            (vec!["ポケモン.gb".as_bytes()], vec!["ポケモン.gb"]),
            // Not UTF-8: the zip's name with the inner ending.
            (vec![&b"Pok\x82mon.gb"[..]], vec!["Tetris DX.gb"]),
            (vec![&b"Pok\x82mon"[..]], vec!["Tetris DX"]),
            (vec![], vec![]),
            (
                vec![&b"a.bin"[..]; MAX_ZIP_NAMES],
                vec!["a.bin"; MAX_ZIP_NAMES],
            ),
            // Too many for a packed ROM.
            (vec![&b"a.bin"[..]; MAX_ZIP_NAMES + 1], vec![]),
        ] {
            fs::write(&path, zip(&files)).unwrap();
            assert_eq!(read_zip_names(&path), expected);
        }

        let mut file = zip(&[b"Tetris.gb"]);
        file.truncate(file.len() - 12);
        fs::write(&path, file).unwrap();
        assert!(read_zip_names(&path).is_empty());
        for text in ["", "PK\x05\x06", "no zip at all"] {
            fs::write(&path, text).unwrap();
            assert!(read_zip_names(&path).is_empty());
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_history_entry_gets_the_names_inside_its_zip() {
        let exe_dir = temp_dir("history-zip");
        let rom = exe_dir.join("Tetris.zip");
        fs::write(&rom, zip(&[b"Tetris (World).gb"])).unwrap();
        let mut reader = Reader::default();
        let mut inner = |path: &str| {
            fs::write(exe_dir.join(HISTORY_FILE), playlist(path)).unwrap();
            reader
                .read_signals(in_exe_dir(&exe_dir), None, &[], 0)
                .top
                .unwrap()
                .inner_names
        };
        let path = rom.display().to_string();
        assert_eq!(inner(&path), ["Tetris (World).gb"]);
        assert!(inner(&format!("{path}#Tetris (World).gb")).is_empty());
        assert!(inner(r"D:\missing\Tetris.zip").is_empty());
        // Moved away while the game runs.
        assert_eq!(inner(&path), ["Tetris (World).gb"]);
        fs::remove_file(&rom).unwrap();
        assert_eq!(inner(&path), ["Tetris (World).gb"]);
        fs::remove_dir_all(exe_dir).unwrap();
    }

    #[test]
    fn a_zip_on_the_network_is_read_once() {
        let dir = temp_dir("network-zip");
        let path = dir.join("Tetris.zip");
        let mut reader = Reader::default();
        let mut names = |occasion| reader.network_zip_names(path.clone(), occasion);
        // The server is away: not asked again for the same start.
        assert!(names(1).is_empty());
        fs::write(&path, zip(&[b"Tetris (World).gb"])).unwrap();
        assert!(names(1).is_empty());
        // The game is opened again.
        assert_eq!(names(2), ["Tetris (World).gb"]);
        // From then on the file is not looked at any more.
        fs::write(&path, zip(&[b"Other.gb", b"More.gb"])).unwrap();
        assert_eq!(names(2), ["Tetris (World).gb"]);
        fs::remove_file(&path).unwrap();
        assert_eq!(names(3), ["Tetris (World).gb"]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn knows_which_paths_are_on_the_network() {
        for path in [
            r"\\nas\roms\Tetris.zip",
            r"\\?\UNC\nas\roms\Tetris.zip",
            "//nas/roms/Tetris.zip",
        ] {
            assert!(is_on_network(Path::new(path)), "{path}");
        }
        assert!(!is_on_network(&std::env::temp_dir().join("Tetris.zip")));
        assert!(!is_on_network(Path::new("Tetris.zip")));
    }

    /// Takes 20 seconds: `cargo test --lib -- --ignored server_that_is_away`.
    #[test]
    #[ignore = "waits for a server that does not exist"]
    fn a_server_that_is_away_holds_up_one_scan_only() {
        // 192.0.2.0/24 is reserved: there is never a server.
        let rom = PathBuf::from(r"\\192.0.2.10\roms\Tetris.zip");
        let mut reader = Reader::default();
        let mut scan = || {
            let start = std::time::Instant::now();
            assert!(reader.zip_names(Some(rom.clone()), 7).is_empty());
            start.elapsed()
        };
        println!("first scan: {:?}", scan());
        // Windows itself forgets after 50 seconds that the server is away.
        for _ in 0..30 {
            assert!(scan() < Duration::from_millis(100));
            std::thread::sleep(Duration::from_secs(2));
        }
    }

    #[test]
    fn a_zip_in_the_start_arguments_has_its_names_without_a_history() {
        let dir = temp_dir("launch-zip");
        fs::write(dir.join("Tetris.zip"), zip(&[b"Tetris (World).gb"])).unwrap();
        fs::write(dir.join("retroarch.cfg"), "history_list_enable = \"false\"").unwrap();
        let zips = |args: &[&str]| {
            let args = args.iter().map(|arg| arg.to_string()).collect::<Vec<_>>();
            let bases = Bases {
                working_dir: Some(&dir),
                ..in_exe_dir(&dir)
            };
            Reader::default()
                .read_signals(bases, None, &args, 0)
                .launch_zips
        };
        let core = "mgba_libretro.dll";
        let tetris =
            |arg: &str| BTreeMap::from([(arg.to_string(), vec!["Tetris (World).gb".to_string()])]);
        let full = dir.join("Tetris.zip").display().to_string();
        assert_eq!(zips(&["-L", core, &full]), tetris(&full));
        // The arguments come without the program: a dropped zip is the first.
        assert_eq!(zips(&["Tetris.zip"]), tetris("Tetris.zip"));
        assert_eq!(zips(&["Tetris.zip", "-L", core]), tetris("Tetris.zip"));
        assert_eq!(zips(&["-L", core, "\"Tetris.zip\""]), tetris("Tetris.zip"));
        // Which one is the game, the adapter decides.
        assert_eq!(
            zips(&["--nick", "Tetris.zip", "-L", core, "Tetris.gb"]),
            tetris("Tetris.zip")
        );
        for rom in [
            r"..\missing\Tetris.zip",
            "Tetris.zip#Tetris (World).gb",
            "Tetris.gb",
        ] {
            assert_eq!(zips(&["-L", core, rom]), BTreeMap::new());
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn filters_retroarch_internal_dirs_without_blocking_user_system_rom_folders() {
        let dirs = InternalDirs::from_roots(
            Some(Path::new(r"C:\RetroArch")),
            Some(Path::new(r"C:\Users\River\AppData\Roaming\RetroArch")),
            Some(PathBuf::from(r"E:\MyBios")),
        );
        let game = r"D:\Emulation\System\PS1\Final Fantasy VII (USA).chd".to_string();
        assert_eq!(
            dirs.without_internal(vec![
                r"C:\RetroArch\system\sega_101.bin".to_string(),
                r"E:\MyBios\mpr-17933.bin".to_string(),
                r"C:\Users\River\AppData\Roaming\RetroArch\saves\ff7.srm".to_string(),
                game.clone(),
            ]),
            [game]
        );
    }

    #[test]
    fn filters_internal_dirs_that_are_links_to_another_folder() {
        let root = temp_dir("junction");
        let persisted = root.join("persist").join("system");
        let exe_dir = root.join("current");
        fs::create_dir_all(&persisted).unwrap();
        fs::create_dir_all(&exe_dir).unwrap();
        let linked = std::process::Command::new("cmd")
            .args(["/D", "/C", "mklink", "/J"])
            .args([exe_dir.join("system"), persisted.clone()])
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(linked.success());

        let bios = fs::canonicalize(&persisted).unwrap().join("bios.bin");
        let bios = bios
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string();
        let dirs = InternalDirs::from_roots(Some(&exe_dir), None, None);
        assert_eq!(dirs.without_internal(vec![bios]), Vec::<String>::new());
        fs::remove_dir(exe_dir.join("system")).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    fn inspection(core: Option<&str>, history: Option<&str>, history_core: &str) -> Inspection {
        Inspection {
            state: RetroArchState {
                loaded_core: core.map(str::to_string),
                modules_readable: true,
                history_top: Some(RetroArchHistoryEntry {
                    path: "game.chd".into(),
                    label: None,
                    core_path: Some(format!(r"C:\RA\cores\{history_core}")),
                    core_name: None,
                    inner_names: Vec::new(),
                }),
                history_disabled: false,
                history_shared: false,
                history_mtime_unix: None,
                launch_zips: BTreeMap::new(),
            },
            internal_dirs: InternalDirs::default(),
            process: (1, 1),
            history: history.map(|path| {
                (
                    PathBuf::from(path),
                    FileStamp {
                        modified: None,
                        len: 0,
                    },
                )
            }),
        }
    }

    /// Running RetroArch over several scans. The history's entries are written
    /// one second apart.
    #[derive(Default)]
    struct Scans {
        running: RunningByProcess,
        top: Option<(&'static str, &'static str, u64)>,
    }

    impl Scans {
        fn writes(&mut self, game: &'static str, core: &'static str) {
            let at = self.top.map_or(1, |(_, _, at)| at + 1);
            self.top = Some((game, core, at));
        }

        /// Which game each one's history names: `None` when that is not clear.
        fn scan(&mut self, items: &[(u32, Option<&str>)]) -> Vec<Option<String>> {
            let mut inspections = items
                .iter()
                .map(|(pid, core)| {
                    let mut item = inspection(*core, None, "");
                    item.process = (*pid, 1);
                    item.state.history_top = None;
                    if let (Some((game, core_path, at)), true) = (self.top, core.is_some()) {
                        let modified = UNIX_EPOCH + Duration::from_secs(at);
                        let stamp = FileStamp {
                            modified: Some(modified),
                            len: 1,
                        };
                        item.history = Some((PathBuf::from(r"C:\RA\a.lpl"), stamp));
                        item.state.history_mtime_unix = Some(at);
                        let mut top = inspection(None, None, core_path).state.history_top.unwrap();
                        top.path = game.to_string();
                        item.state.history_top = Some(top);
                    }
                    item
                })
                .collect::<Vec<_>>();
            assign_history_entries(&mut self.running, &mut inspections);
            inspections
                .into_iter()
                .map(|item| {
                    let top = item
                        .state
                        .history_top
                        .filter(|_| !item.state.history_shared);
                    top.map(|top| top.path)
                })
                .collect()
        }
    }

    const MGBA: Option<&str> = Some("mgba_libretro.dll");
    const SNES9X: Option<&str> = Some("snes9x_libretro.dll");
    const GBA_CORE: &str = "mgba_libretro.dll";
    const SNES_CORE: &str = "snes9x_libretro.dll";

    fn named(games: &[&str]) -> Vec<Option<String>> {
        games
            .iter()
            .map(|game| (*game != "?").then(|| game.to_string()))
            .collect()
    }

    #[test]
    fn closing_the_second_retroarch_leaves_the_first_with_its_own_game() {
        for unloads_only in [false, true] {
            let mut scans = Scans::default();
            scans.writes("First", GBA_CORE);
            assert_eq!(scans.scan(&[(1, MGBA)]), named(&["First"]));
            // The second one's core is there before its entry.
            assert_eq!(scans.scan(&[(1, MGBA), (2, MGBA)]), named(&["First", "?"]));
            scans.writes("Second", GBA_CORE);
            for _ in 0..3 {
                assert_eq!(
                    scans.scan(&[(1, MGBA), (2, MGBA)]),
                    named(&["First", "Second"])
                );
            }
            let left = [(1, MGBA), (2, None)];
            for _ in 0..3 {
                let games = scans.scan(&left[..if unloads_only { 2 } else { 1 }]);
                assert_eq!(games[0].as_deref(), Some("First"));
            }
            // Alone again, it opens another game.
            scans.writes("Third", GBA_CORE);
            assert_eq!(scans.scan(&[(1, MGBA)]), named(&["Third"]));
        }
    }

    #[test]
    fn two_cores_with_one_history_keep_their_games() {
        let mut scans = Scans::default();
        scans.writes("First", GBA_CORE);
        scans.scan(&[(1, MGBA)]);
        scans.writes("Second", SNES_CORE);
        assert_eq!(
            scans.scan(&[(1, MGBA), (2, SNES9X)]),
            named(&["First", "Second"])
        );
        scans.writes("Third", GBA_CORE);
        assert_eq!(
            scans.scan(&[(1, MGBA), (2, SNES9X)]),
            named(&["Third", "Second"])
        );
    }

    #[test]
    fn an_entry_that_could_be_from_either_names_no_game() {
        // PlayCounter started after both.
        let mut scans = Scans::default();
        scans.writes("Second", GBA_CORE);
        assert_eq!(scans.scan(&[(1, MGBA), (2, MGBA)]), named(&["?", "?"]));
        // Closing one does not tell whose it was.
        assert_eq!(scans.scan(&[(1, MGBA)]), named(&["?"]));
        scans.writes("Third", GBA_CORE);
        assert_eq!(scans.scan(&[(1, MGBA)]), named(&["Third"]));

        // Both had a game, and one of them opened another.
        let mut scans = Scans::default();
        scans.writes("First", GBA_CORE);
        scans.scan(&[(1, MGBA)]);
        scans.writes("Second", GBA_CORE);
        scans.scan(&[(1, MGBA), (2, MGBA)]);
        scans.writes("Third", GBA_CORE);
        assert_eq!(scans.scan(&[(1, MGBA), (2, MGBA)]), named(&["?", "?"]));
    }

    #[test]
    fn the_same_game_again_and_a_reused_pid_start_over() {
        let mut scans = Scans::default();
        scans.writes("First", GBA_CORE);
        scans.scan(&[(1, MGBA)]);
        scans.writes("Second", GBA_CORE);
        scans.scan(&[(1, MGBA), (2, MGBA)]);
        assert_eq!(scans.scan(&[(1, MGBA)]), named(&["First"]));
        // Back to the menu, then the top entry's game: RetroArch does not
        // write an entry that is at the top already.
        assert_eq!(scans.scan(&[(1, None)]), named(&["?"]));
        assert_eq!(scans.scan(&[(1, MGBA)]), named(&["Second"]));

        let mut other = Scans::default();
        other.writes("First", GBA_CORE);
        other.scan(&[(1, MGBA)]);
        other.running = other
            .running
            .drain()
            .map(|((pid, start), last)| ((pid, start + 60), last))
            .collect();
        other.writes("Second", SNES_CORE);
        // Not the process that loaded First.
        assert_eq!(other.scan(&[(1, MGBA)]), named(&["?"]));
    }

    #[test]
    fn a_history_that_cannot_be_read_for_a_moment_keeps_the_game() {
        let mut scans = Scans::default();
        scans.writes("First", GBA_CORE);
        scans.scan(&[(1, MGBA)]);
        let mut half_written = inspection(MGBA, Some(r"C:\RA\a.lpl"), GBA_CORE);
        half_written.state.history_top = None;
        let mut items = [half_written];
        assign_history_entries(&mut scans.running, &mut items);
        assert_eq!(items[0].state.history_top.as_ref().unwrap().path, "First");
        scans.writes("Second", GBA_CORE);
        assert_eq!(scans.scan(&[(1, MGBA)]), named(&["Second"]));
    }

    #[test]
    fn one_history_under_two_folder_names_is_one() {
        let dir = temp_dir("linked-history");
        let real = dir.join("real");
        write_aged(&real.join(HISTORY_FILE), "{}", 0);
        let link = dir.join("link");
        let made = std::process::Command::new("cmd")
            .args(["/D", "/C", "mklink", "/J"])
            .args([&link, &real])
            .output()
            .unwrap();
        assert!(made.status.success());
        let mut items = [&real, &link].map(|folder| {
            let path = folder.join(HISTORY_FILE).display().to_string();
            inspection(MGBA, Some(&path), GBA_CORE)
        });
        items[1].process = (2, 1);
        assign_history_entries(&mut HashMap::new(), &mut items);
        assert!(items.iter().all(|item| item.state.history_shared));
        fs::remove_dir(&link).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn open_files_are_listed_only_when_nothing_better_names_the_game() {
        let psx = "swanstation_libretro.dll";
        let mut item = inspection(Some(psx), Some("a"), psx);
        assert!(!item.needs_open_files());
        item.state.history_shared = true;
        assert!(item.needs_open_files());

        assert!(inspection(Some(psx), Some("a"), "mgba_libretro.dll").needs_open_files());
        let mut without_history = inspection(Some(psx), None, psx);
        without_history.state.history_top = None;
        assert!(without_history.needs_open_files());

        let mut menu = inspection(None, Some("a"), psx);
        assert!(!menu.needs_open_files());
        menu.state.modules_readable = false;
        assert!(menu.needs_open_files());
    }

    #[test]
    fn no_core_is_certain_only_after_the_whole_module_list() {
        let run = |steps: Vec<ModuleStep>| {
            let mut steps = steps.into_iter();
            find_core(|| steps.next().unwrap())
        };
        let module = |name: &str| ModuleStep::Module(name.to_string());
        let core = "snes9x_libretro.dll";
        assert_eq!(
            run(vec![module("kernel32.dll"), module(core)]),
            (Some(core.to_string()), true)
        );
        assert_eq!(
            run(vec![module("kernel32.dll"), ModuleStep::End]),
            (None, true)
        );
        assert_eq!(
            run(vec![module("kernel32.dll"), ModuleStep::Failed]),
            (None, false)
        );
        assert_eq!(find_core(|| module("kernel32.dll")), (None, false));
        // This test's own process: no core, list read to its end.
        assert_eq!(loaded_core_module(std::process::id()), (None, true));
    }

    #[test]
    fn recognizes_libretro_core_dll_names_only() {
        assert!(is_libretro_core_filename("snes9x_libretro.dll"));
        assert!(is_libretro_core_filename("MEDNAFEN_PSX_HW_LIBRETRO.DLL"));
        assert!(!is_libretro_core_filename("_libretro.dll"));
        assert!(!is_libretro_core_filename("kernel32.dll"));
        assert!(!is_libretro_core_filename("retroarch.exe"));
    }

    #[test]
    fn non_ascii_arguments_do_not_break_the_scan() {
        // "--config=" is 9 bytes and "--appendconfig=" 15: both cut these paths
        // in the middle of a character.
        for rom in [
            r"D:\ROMs\日本語.sfc",
            r"D:\ROMs\abcdef日本語.sfc",
            r"D:\Spiele\Größe 🎮.sfc",
        ] {
            let args = vec![
                "-L".to_string(),
                r"D:\コア\snes9x_libretro.dll".to_string(),
                rom.to_string(),
            ];
            assert_eq!(parse_config_args(&args), (None, vec![]), "{rom}");
        }

        let config = r"D:\設定\retroarch.cfg";
        for args in [
            vec!["--config".to_string(), config.to_string()],
            vec![format!("--config={config}")],
        ] {
            assert_eq!(parse_config_args(&args).0.as_deref(), Some(config));
        }
        assert_eq!(
            parse_config_args(&[format!("--appendconfig={config}")]).1,
            vec![config.to_string()]
        );
    }
}
