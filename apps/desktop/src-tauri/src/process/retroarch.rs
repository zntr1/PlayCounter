use super::{RetroArchHistoryEntry, RetroArchState};
use serde::{
    de::{IgnoredAny, SeqAccess, Visitor},
    Deserialize, Deserializer,
};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Component, Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{
    Foundation::{
        CloseHandle, GetLastError, ERROR_BAD_LENGTH, ERROR_NO_MORE_FILES, ERROR_PARTIAL_COPY,
        HANDLE, INVALID_HANDLE_VALUE,
    },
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

/// Cartridge files that name the game inside a zip. `.bin` and `.rom` are left
/// out: arcade sets are full of them.
const ZIPPED_ROM_EXTENSIONS: &[&str] = &[
    "nes", "fds", "unf", "unif", "sfc", "smc", "fig", "swc", "bs", "n64", "z64", "v64", "ndd",
    "gb", "gbc", "sgb", "dmg", "cgb", "gba", "nds", "ids", "dsi", "vb", "vboy", "md", "gen", "smd",
    "68k", "sgd", "32x", "sms", "bms", "gg", "sg", "sc", "pce", "sgx", "ngp", "ngc", "ngpc", "npc",
    "ws", "wsc", "pc2", "pcv2", "a26", "a52", "a78", "lnx", "lyx", "j64", "jag", "col", "cv",
    "min", "sv", "mgw", "int", "vec",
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
}

#[derive(Default)]
struct Reader {
    configs: FileCache<CfgSettings>,
    histories: FileCache<Option<RetroArchHistoryEntry>>,
    zips: FileCache<Option<String>>,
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
    history_path: Option<PathBuf>,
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

/// Two RetroArch that write one history: its top entry belongs to whichever
/// loaded a game last. Only a different core tells them apart.
pub fn mark_shared_histories(inspections: &mut [Inspection]) {
    let owners = inspections
        .iter()
        .map(|item| {
            let path = item.history_path.as_deref()?;
            Some((
                normalize_win_path(&path.to_string_lossy()),
                item.state.loaded_core.as_deref().map(str::to_lowercase),
            ))
        })
        .collect::<Vec<_>>();
    for (index, item) in inspections.iter_mut().enumerate() {
        let Some((path, core)) = &owners[index] else {
            continue;
        };
        item.state.history_shared = owners.iter().enumerate().any(|(other, owner)| {
            other != index
                && owner.as_ref().is_some_and(|(other_path, other_core)| {
                    other_path == path
                        && (core.is_none() || other_core.is_none() || core == other_core)
                })
        });
    }
}

pub fn inspect_process(
    pid: u32,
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
    };
    // In the menu no file can name a game.
    if state.modules_readable && state.loaded_core.is_none() {
        return Inspection {
            state,
            internal_dirs: InternalDirs::default(),
            history_path: None,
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
        );
    state.history_top = signals.top;
    state.history_disabled = signals.disabled;
    state.history_mtime_unix = signals.mtime_unix;
    Inspection {
        state,
        internal_dirs: signals.internal_dirs,
        history_path: signals.path,
    }
}

#[derive(Debug, Default)]
struct HistorySignals {
    top: Option<RetroArchHistoryEntry>,
    disabled: bool,
    mtime_unix: Option<u64>,
    path: Option<PathBuf>,
    internal_dirs: InternalDirs,
}

impl Reader {
    fn read_signals(
        &mut self,
        bases: Bases<'_>,
        appdata_dir: Option<&Path>,
        args: &[String],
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
        signals.top = self.read_history_cached(&path, stamp).map(|mut top| {
            top.inner_name = self.zipped_rom_name(&top.path, bases);
            top
        });
        signals.path = Some(path);
        signals
    }

    fn read_cfg_cached(&mut self, path: &Path) -> Option<CfgSettings> {
        let stamp = FileStamp::of(path)?;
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

    /// The game's file inside a zip, when the history names only the zip.
    fn zipped_rom_name(&mut self, raw: &str, bases: Bases<'_>) -> Option<String> {
        if !raw.to_ascii_lowercase().ends_with(".zip") {
            return None;
        }
        let path = expand_retroarch_path(raw, bases)?;
        let stamp = FileStamp::of(&path)?;
        self.zips
            .get_or_read(&path, stamp, || Some(read_zipped_rom_name(&path)))
            .flatten()
    }
}

/// Reads a whole file, or nothing when it is larger than `max`.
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

/// Reads only the zip's list of file names, never a file in it. `None` when it
/// holds no ROM, or more than one.
fn read_zipped_rom_name(path: &Path) -> Option<String> {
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
    let zip_stem = path.file_stem()?.to_string_lossy();
    rom_in_zip_directory(&directory, &zip_stem)
}

fn rom_in_zip_directory(directory: &[u8], zip_stem: &str) -> Option<String> {
    let mut names = Vec::new();
    let mut at = 0;
    while directory.get(at..at + 4) == Some(b"PK\x01\x02") {
        let name_len = usize::from(le_u16(directory, at + 28)?);
        let extra_len = usize::from(le_u16(directory, at + 30)?);
        let comment_len = usize::from(le_u16(directory, at + 32)?);
        let raw = directory.get(at + 46..at + 46 + name_len)?;
        at += 46 + name_len + extra_len + comment_len;
        let raw = raw.rsplit(|byte| matches!(byte, b'/' | b'\\')).next()?;
        if !raw.is_empty() {
            names.push(raw);
        }
    }

    let extension = |raw: &[u8]| {
        let dot = raw.iter().rposition(|byte| *byte == b'.')?;
        Some(String::from_utf8_lossy(&raw[dot + 1..]).to_ascii_lowercase())
    };
    let roms = names
        .iter()
        .filter(|raw| {
            extension(raw).is_some_and(|ext| ZIPPED_ROM_EXTENSIONS.contains(&ext.as_str()))
        })
        .collect::<Vec<_>>();
    let rom = match (roms.as_slice(), names.as_slice()) {
        ([rom], _) => **rom,
        ([], [only]) => *only,
        _ => return None,
    };
    match std::str::from_utf8(rom) {
        Ok(name) => Some(name.to_string()),
        // An old zip in some other code page: its ending is still readable.
        Err(_) => Some(format!("{zip_stem}.{}", extension(rom)?)),
    }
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

/// RetroArch works its history path out again at every start and only notes it
/// in `content_history_path`, so with "save on exit" off the config can name a
/// file that is gone. Which place it uses depends on its version: since 1.22.2
/// `<playlists>\builtin`, before that next to the config. The file written last
/// is the one in use.
fn resolve_history_file(
    bases: Bases<'_>,
    config_dir: Option<&Path>,
    settings: &CfgSettings,
) -> Option<(PathBuf, FileStamp)> {
    if let Some(dir) = expand_setting(&settings.content_history_directory, bases) {
        let path = dir.join(HISTORY_FILE);
        return FileStamp::of(&path).map(|stamp| (path, stamp));
    }

    let roots = [config_dir, bases.exe_dir];
    let in_roots = |sub: &str| roots.map(|root| root.map(|dir| dir.join(sub).join(HISTORY_FILE)));
    let mut newest: Option<(PathBuf, FileStamp)> = None;
    for path in [
        expand_setting(&settings.content_history_path, bases),
        expand_setting(&settings.playlist_directory, bases)
            .map(|dir| dir.join("builtin").join(HISTORY_FILE)),
    ]
    .into_iter()
    .chain(in_roots(r"playlists\builtin"))
    .chain(in_roots(""))
    .chain(in_roots("playlists"))
    .flatten()
    {
        let Some(stamp) = FileStamp::of(&path) else {
            continue;
        };
        if newest
            .as_ref()
            .is_none_or(|(_, best)| stamp.modified > best.modified)
        {
            newest = Some((path, stamp));
        }
    }
    newest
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
    let text = text.trim_start_matches('\u{feff}').trim_start();
    let entry = if text.starts_with('{') {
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
/// line each. The core path tells it from any other text.
fn parse_legacy_first_item(text: &str) -> Option<PlaylistItem> {
    let mut lines = text.lines().map(str::to_string);
    let item = PlaylistItem {
        path: lines.next(),
        label: lines.next(),
        core_path: lines.next(),
        core_name: lines.next(),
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
            inner_name: None,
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
            .read_signals(in_exe_dir(exe_dir), None, args)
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

        // An own folder without a history yet: nothing else stands in for it.
        fs::write(
            exe_dir.join("retroarch.cfg"),
            "content_history_directory = \":\\own\"",
        )
        .unwrap();
        assert_eq!(top_path(&exe_dir, &[]), None);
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
            let signals = Reader::default().read_signals(in_exe_dir(&exe_dir), None, &[]);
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
            let signals = reader.read_signals(in_exe_dir(&exe_dir), None, args);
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
            b"D:\\ROMs\\Caf\xe9.sfc\nCafe\nC:\\RetroArch\\cores\\snes9x_libretro.dll\nSnes9x\n";
        let entry = parse_lpl_first_entry(bad_bytes).unwrap();
        assert!(entry.path.starts_with(r"D:\ROMs\Caf"));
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
    fn a_half_written_history_is_read_again() {
        let exe_dir = temp_dir("partial");
        let history = exe_dir.join(HISTORY_FILE);
        let mut reader = Reader::default();
        let mut read = || {
            let signals = reader.read_signals(in_exe_dir(&exe_dir), None, &[]);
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
    fn names_the_only_rom_in_a_zip() {
        let dir = temp_dir("zip");
        let path = dir.join("Tetris DX.zip");
        for (files, expected) in [
            (vec![&b"Tetris (World).gb"[..]], Some("Tetris (World).gb")),
            (
                vec![&b"readme.txt"[..], b"roms/", b"roms/Tetris DX.GBC"],
                Some("Tetris DX.GBC"),
            ),
            (vec![&b"a.gb"[..], b"b.gbc"], None),
            (vec![&b"sf33.7c"[..], b"sf33.8c"], None),
            // One file only: it is the game, whatever its ending.
            (vec![&b"Sonic.bin"[..]], Some("Sonic.bin")),
            (
                "ポケモン.gb".as_bytes().chunks(100).collect(),
                Some("ポケモン.gb"),
            ),
            // Not UTF-8: the zip's name with the inner ending.
            (vec![&b"Pok\x82mon.gb"[..]], Some("Tetris DX.gb")),
            (vec![], None),
        ] {
            fs::write(&path, zip(&files)).unwrap();
            assert_eq!(read_zipped_rom_name(&path).as_deref(), expected);
        }

        let mut file = zip(&[b"Tetris.gb"]);
        file.truncate(file.len() - 12);
        fs::write(&path, file).unwrap();
        assert_eq!(read_zipped_rom_name(&path), None);
        for text in ["", "PK\x05\x06", "no zip at all"] {
            fs::write(&path, text).unwrap();
            assert_eq!(read_zipped_rom_name(&path), None);
        }
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_history_entry_gets_the_name_inside_its_zip() {
        let exe_dir = temp_dir("history-zip");
        let rom = exe_dir.join("Tetris.zip");
        fs::write(&rom, zip(&[b"Tetris (World).gb"])).unwrap();
        let inner = |path: &str| {
            fs::write(exe_dir.join(HISTORY_FILE), playlist(path)).unwrap();
            Reader::default()
                .read_signals(in_exe_dir(&exe_dir), None, &[])
                .top
                .unwrap()
                .inner_name
        };
        let rom = rom.display().to_string();
        assert_eq!(inner(&rom).as_deref(), Some("Tetris (World).gb"));
        assert_eq!(inner(&format!("{rom}#Tetris (World).gb")), None);
        assert_eq!(inner(r"D:\missing\Tetris.zip"), None);
        fs::remove_dir_all(exe_dir).unwrap();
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
                    inner_name: None,
                }),
                history_disabled: false,
                history_shared: false,
                history_mtime_unix: None,
            },
            internal_dirs: InternalDirs::default(),
            history_path: history.map(PathBuf::from),
        }
    }

    #[test]
    fn two_retroarch_with_one_history_and_core_share_it() {
        let shared = |items: &[(Option<&str>, Option<&str>)]| {
            let mut inspections = items
                .iter()
                .map(|(core, history)| inspection(*core, *history, "mgba_libretro.dll"))
                .collect::<Vec<_>>();
            mark_shared_histories(&mut inspections);
            inspections
                .iter()
                .map(|item| item.state.history_shared)
                .collect::<Vec<_>>()
        };
        let mgba = Some("mgba_libretro.dll");
        let snes = Some("snes9x_libretro.dll");
        let (a, b) = (Some(r"C:\RA\a.lpl"), Some(r"C:\RA\b.lpl"));
        assert_eq!(shared(&[(mgba, a)]), [false]);
        assert_eq!(
            shared(&[(mgba, a), (mgba, Some("c:/ra/A.lpl"))]),
            [true, true]
        );
        assert_eq!(shared(&[(mgba, a), (mgba, b)]), [false, false]);
        // The entry's core tells whose game it is.
        assert_eq!(shared(&[(mgba, a), (snes, a)]), [false, false]);
        // One whose core cannot be read could be either.
        assert_eq!(shared(&[(mgba, a), (None, a)]), [true, true]);
        assert_eq!(shared(&[(mgba, None), (mgba, None)]), [false, false]);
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
