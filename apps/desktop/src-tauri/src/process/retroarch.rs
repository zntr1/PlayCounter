use super::{RetroArchHistoryEntry, RetroArchState};
use std::{
    collections::HashMap,
    fs,
    path::{Component, Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{
    Foundation::{
        CloseHandle, GetLastError, ERROR_BAD_LENGTH, ERROR_PARTIAL_COPY, HANDLE,
        INVALID_HANDLE_VALUE,
    },
    System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, MODULEENTRY32W, TH32CS_SNAPMODULE,
        TH32CS_SNAPMODULE32,
    },
};

const MAX_CFG_BYTES: u64 = 512 * 1024;
const MAX_LPL_BYTES: u64 = 4 * 1024 * 1024;
const MAX_LPL_INFLATED_BYTES: usize = 4 * 1024 * 1024;
const MAX_APPEND_CONFIGS: usize = 8;
const MAX_MODULES: usize = 2_048;
const MAX_CORE_FILENAME_CHARS: usize = 128;
const MAX_CACHE_ENTRIES: usize = 16;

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

#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct CfgSettings {
    history_list_enable: Option<bool>,
    content_history_path: Option<String>,
    content_history_dir: Option<String>,
    system_directory: Option<String>,
}

impl CfgSettings {
    fn apply_overlay(&mut self, overlay: &CfgSettings) {
        if let Some(value) = overlay.history_list_enable {
            self.history_list_enable = Some(value);
        }
        if let Some(value) = &overlay.content_history_path {
            self.content_history_path = Some(value.clone());
        }
        if let Some(value) = &overlay.content_history_dir {
            self.content_history_dir = Some(value.clone());
        }
        if let Some(value) = &overlay.system_directory {
            self.system_directory = Some(value.clone());
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct FileStamp {
    modified: Option<SystemTime>,
    len: u64,
}

#[derive(Clone, Debug)]
struct CachedHistory {
    stamp: FileStamp,
    mtime_unix: Option<u64>,
    top: Option<RetroArchHistoryEntry>,
}

#[derive(Default)]
struct Reader {
    cfg_cache: HashMap<PathBuf, (FileStamp, CfgSettings)>,
    history_cache: HashMap<PathBuf, CachedHistory>,
    #[cfg(test)]
    cfg_reads: usize,
    #[cfg(test)]
    history_reads: usize,
}

static READER: LazyLock<Mutex<Reader>> = LazyLock::new(|| Mutex::new(Reader::default()));

/// RetroArch-owned directories used strictly inside Rust to filter internal
/// handles (BIOS, saves, shaders) without exposing local paths over IPC.
#[derive(Clone, Debug, Default)]
pub struct RetroArchInternalDirs {
    prefixes: Vec<String>,
}

impl RetroArchInternalDirs {
    fn from_roots(
        exe_dir: Option<&Path>,
        config_dir: Option<&Path>,
        system_dir: Option<&Path>,
    ) -> Self {
        let mut prefixes = Vec::new();
        if let Some(dir) = system_dir {
            push_prefix(&mut prefixes, dir);
        }
        for root in [exe_dir, config_dir].into_iter().flatten() {
            for sub in INTERNAL_SUBDIRS {
                push_prefix(&mut prefixes, &root.join(sub));
            }
        }
        prefixes.sort();
        prefixes.dedup();
        Self { prefixes }
    }

    pub fn contains_path(&self, raw: &str) -> bool {
        let normalized = normalize_win_path(raw);
        self.prefixes
            .iter()
            .any(|prefix| normalized.starts_with(prefix))
    }
}

pub fn filter_open_files(paths: Vec<String>, internal_dirs: &RetroArchInternalDirs) -> Vec<String> {
    paths
        .into_iter()
        .filter(|path| !internal_dirs.contains_path(path))
        .collect()
}

pub fn inspect_process(
    pid: u32,
    exe_path: Option<&str>,
    command_line: Option<&[String]>,
) -> (RetroArchState, RetroArchInternalDirs) {
    let (loaded_core, modules_readable) = loaded_core_module(pid);
    let exe_dir = exe_path.and_then(|path| Path::new(path).parent());
    let appdata_dir = std::env::var_os("APPDATA").map(PathBuf::from);
    let home_dir = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from);

    let mut reader = READER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let (history_top, history_disabled, history_mtime_unix, internal_dirs) = reader.read_signals(
        exe_dir,
        appdata_dir.as_deref(),
        home_dir.as_deref(),
        command_line.unwrap_or(&[]),
    );

    let state = RetroArchState {
        loaded_core,
        modules_readable,
        history_top,
        history_disabled,
        history_mtime_unix,
    };
    (state, internal_dirs)
}

impl Reader {
    fn read_signals(
        &mut self,
        exe_dir: Option<&Path>,
        appdata_dir: Option<&Path>,
        home_dir: Option<&Path>,
        args: &[String],
    ) -> (
        Option<RetroArchHistoryEntry>,
        bool,
        Option<u64>,
        RetroArchInternalDirs,
    ) {
        let (explicit_config, append_configs) = parse_config_args(args);
        let base_config =
            resolve_base_config_path(exe_dir, appdata_dir, home_dir, explicit_config.as_deref());
        let config_dir = base_config
            .as_deref()
            .and_then(|path| path.parent())
            .map(Path::to_path_buf)
            .or_else(|| exe_dir.map(Path::to_path_buf));

        let mut settings = CfgSettings::default();
        if let Some(path) = base_config.as_deref() {
            if let Some(parsed) = self.read_cfg_cached(path) {
                settings.apply_overlay(&parsed);
            }
        }
        for raw_append in append_configs.iter().take(MAX_APPEND_CONFIGS) {
            if let Some(expanded) = expand_retroarch_path(raw_append, exe_dir, home_dir) {
                if let Some(parsed) = self.read_cfg_cached(&expanded) {
                    settings.apply_overlay(&parsed);
                }
            }
        }

        let system_dir = settings
            .system_directory
            .as_deref()
            .and_then(|raw| expand_retroarch_path(raw, exe_dir, home_dir));
        let internal_dirs = RetroArchInternalDirs::from_roots(
            exe_dir,
            config_dir.as_deref(),
            system_dir.as_deref(),
        );

        let history_disabled = settings.history_list_enable == Some(false);
        if history_disabled {
            return (None, true, None, internal_dirs);
        }

        let Some(history_path) =
            resolve_history_path(exe_dir, config_dir.as_deref(), home_dir, &settings)
        else {
            return (None, false, None, internal_dirs);
        };

        let cached = self.read_history_cached(&history_path);
        match cached {
            Some(entry) => (entry.top, false, entry.mtime_unix, internal_dirs),
            None => (None, false, None, internal_dirs),
        }
    }

    fn read_cfg_cached(&mut self, path: &Path) -> Option<CfgSettings> {
        let meta = fs::metadata(path).ok()?;
        if !meta.is_file() || meta.len() > MAX_CFG_BYTES {
            return None;
        }
        let stamp = FileStamp {
            modified: meta.modified().ok(),
            len: meta.len(),
        };
        if let Some((cached_stamp, cached_settings)) = self.cfg_cache.get(path) {
            if *cached_stamp == stamp {
                return Some(cached_settings.clone());
            }
        }
        let bytes = fs::read(path).ok()?;
        let text = String::from_utf8_lossy(&bytes);
        #[cfg(test)]
        {
            self.cfg_reads += 1;
        }
        let parsed = parse_retroarch_cfg(&text);
        if self.cfg_cache.len() >= MAX_CACHE_ENTRIES && !self.cfg_cache.contains_key(path) {
            self.cfg_cache.clear();
        }
        self.cfg_cache
            .insert(path.to_path_buf(), (stamp, parsed.clone()));
        Some(parsed)
    }

    fn read_history_cached(&mut self, path: &Path) -> Option<CachedHistory> {
        let meta = fs::metadata(path).ok()?;
        if !meta.is_file() || meta.len() > MAX_LPL_BYTES {
            return None;
        }
        let stamp = FileStamp {
            modified: meta.modified().ok(),
            len: meta.len(),
        };
        if let Some(cached) = self.history_cache.get(path) {
            if cached.stamp == stamp {
                return Some(cached.clone());
            }
        }
        let bytes = fs::read(path).ok()?;
        #[cfg(test)]
        {
            self.history_reads += 1;
        }
        let top = parse_lpl_first_entry(&bytes);
        let mtime_unix = stamp
            .modified
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs());
        let entry = CachedHistory {
            stamp,
            mtime_unix,
            top,
        };
        if self.history_cache.len() >= MAX_CACHE_ENTRIES && !self.history_cache.contains_key(path) {
            self.history_cache.clear();
        }
        self.history_cache.insert(path.to_path_buf(), entry.clone());
        Some(entry)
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

    // SAFETY: `entry.dwSize` is initialized and `handle` is valid.
    if unsafe { Module32FirstW(handle, &mut entry) } == 0 {
        return (None, false);
    }

    for _ in 0..MAX_MODULES {
        let len = entry
            .szModule
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(entry.szModule.len());
        let name = String::from_utf16_lossy(&entry.szModule[..len]);
        if is_libretro_core_filename(&name) {
            return (Some(name), true);
        }
        // SAFETY: `entry` remains valid for Module32NextW.
        if unsafe { Module32NextW(handle, &mut entry) } == 0 {
            break;
        }
    }

    (None, true)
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
    let mut index = 0;

    while index < args.len() {
        let raw = strip_quotes(&args[index]);
        if raw == "--" {
            break;
        }
        if raw == "-c" || raw.eq_ignore_ascii_case("--config") {
            if let Some(next) = args.get(index + 1) {
                let value = strip_quotes(next);
                if !value.is_empty() {
                    explicit_config = Some(value.to_string());
                }
            }
            index += 2;
            continue;
        }
        if let Some(rest) = strip_ascii_prefix(raw, "--config=") {
            let value = strip_quotes(rest);
            if !value.is_empty() {
                explicit_config = Some(value.to_string());
            }
            index += 1;
            continue;
        }
        if raw.eq_ignore_ascii_case("--appendconfig") {
            if let Some(next) = args.get(index + 1) {
                for part in strip_quotes(next).split([',', '|']) {
                    let trimmed = strip_quotes(part);
                    if !trimmed.is_empty() && append_configs.len() < MAX_APPEND_CONFIGS {
                        append_configs.push(trimmed.to_string());
                    }
                }
            }
            index += 2;
            continue;
        }
        if let Some(rest) = strip_ascii_prefix(raw, "--appendconfig=") {
            for part in strip_quotes(rest).split([',', '|']) {
                let trimmed = strip_quotes(part);
                if !trimmed.is_empty() && append_configs.len() < MAX_APPEND_CONFIGS {
                    append_configs.push(trimmed.to_string());
                }
            }
            index += 1;
            continue;
        }
        index += 1;
    }

    (explicit_config, append_configs)
}

fn resolve_base_config_path(
    exe_dir: Option<&Path>,
    appdata_dir: Option<&Path>,
    home_dir: Option<&Path>,
    explicit_config: Option<&str>,
) -> Option<PathBuf> {
    if let Some(raw) = explicit_config {
        if let Some(expanded) = expand_retroarch_path(raw, exe_dir, home_dir) {
            return Some(expanded);
        }
    }
    if let Some(dir) = exe_dir {
        let portable = dir.join("retroarch.cfg");
        if portable.is_file() {
            return Some(portable);
        }
    }
    if let Some(appdata) = appdata_dir {
        let installed = appdata.join("RetroArch").join("retroarch.cfg");
        if installed.is_file() {
            return Some(installed);
        }
    }
    exe_dir.map(|dir| dir.join("retroarch.cfg"))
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
        let key = key.trim();
        let value = parse_cfg_value(raw_value);
        match key {
            "history_list_enable" => {
                if value.eq_ignore_ascii_case("true") || value == "1" {
                    settings.history_list_enable = Some(true);
                } else if value.eq_ignore_ascii_case("false") || value == "0" {
                    settings.history_list_enable = Some(false);
                }
            }
            "content_history_path" => {
                settings.content_history_path = non_default_cfg_value(value);
            }
            "content_history_dir" => {
                settings.content_history_dir = non_default_cfg_value(value);
            }
            "system_directory" => {
                settings.system_directory = non_default_cfg_value(value);
            }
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

fn non_default_cfg_value(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("default") {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Expands RetroArch special path prefixes matching `fill_pathname_expand_special`:
/// - `:\` and `:/` expand strictly against `exe_dir` (never `config_dir`)
/// - `~\` and `~/` expand against `home_dir`
/// - Rejects any `..` parent traversal segments.
fn expand_retroarch_path(
    raw: &str,
    exe_dir: Option<&Path>,
    home_dir: Option<&Path>,
) -> Option<PathBuf> {
    let trimmed = strip_quotes(raw);
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("default") {
        return None;
    }

    let candidate = if let Some(rest) = trimmed
        .strip_prefix(":\\")
        .or_else(|| trimmed.strip_prefix(":/"))
    {
        let base = exe_dir?;
        join_safe_relative(base, rest)?
    } else if trimmed == ":" {
        exe_dir?.to_path_buf()
    } else if let Some(rest) = trimmed
        .strip_prefix("~\\")
        .or_else(|| trimmed.strip_prefix("~/"))
    {
        let base = home_dir?;
        join_safe_relative(base, rest)?
    } else if trimmed == "~" {
        home_dir?.to_path_buf()
    } else {
        let path = PathBuf::from(trimmed);
        if has_parent_traversal(&path) {
            return None;
        }
        if path.is_absolute() {
            path
        } else {
            let base = exe_dir?;
            join_safe_relative(base, trimmed)?
        }
    };

    if has_parent_traversal(&candidate) {
        return None;
    }
    Some(candidate)
}

fn join_safe_relative(base: &Path, relative: &str) -> Option<PathBuf> {
    let cleaned = relative.trim_start_matches(['\\', '/']);
    let rel_path = Path::new(cleaned);
    if rel_path.is_absolute() || has_parent_traversal(rel_path) {
        return None;
    }
    if cleaned.is_empty() {
        Some(base.to_path_buf())
    } else {
        Some(base.join(rel_path))
    }
}

fn has_parent_traversal(path: &Path) -> bool {
    path.components()
        .any(|component| matches!(component, Component::ParentDir))
}

fn resolve_history_path(
    exe_dir: Option<&Path>,
    config_dir: Option<&Path>,
    home_dir: Option<&Path>,
    settings: &CfgSettings,
) -> Option<PathBuf> {
    if let Some(raw) = settings.content_history_path.as_deref() {
        if let Some(expanded) = expand_retroarch_path(raw, exe_dir, home_dir) {
            return Some(expanded);
        }
    }
    if let Some(raw_dir) = settings.content_history_dir.as_deref() {
        if let Some(expanded_dir) = expand_retroarch_path(raw_dir, exe_dir, home_dir) {
            return Some(expanded_dir.join("content_history.lpl"));
        }
    }

    let mut candidates = Vec::new();
    if let Some(dir) = config_dir {
        candidates.push(dir.join("content_history.lpl"));
    }
    if let Some(dir) = exe_dir {
        let candidate = dir.join("content_history.lpl");
        if !candidates.contains(&candidate) {
            candidates.push(candidate);
        }
    }
    if let Some(dir) = config_dir {
        candidates.push(dir.join("playlists").join("content_history.lpl"));
    }
    if let Some(dir) = exe_dir {
        let candidate = dir.join("playlists").join("content_history.lpl");
        if !candidates.contains(&candidate) {
            candidates.push(candidate);
        }
    }

    candidates.into_iter().find(|path| path.is_file())
}

fn parse_lpl_first_entry(bytes: &[u8]) -> Option<RetroArchHistoryEntry> {
    if bytes.is_empty() || bytes.len() as u64 > MAX_LPL_BYTES {
        return None;
    }
    let owned: Vec<u8>;
    let slice = if looks_like_zlib(bytes) {
        owned =
            miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(bytes, MAX_LPL_INFLATED_BYTES)
                .ok()?;
        &owned
    } else {
        bytes
    };

    let text = String::from_utf8_lossy(slice);
    let trimmed = text.trim_start_matches('\u{feff}').trim_start();
    if trimmed.is_empty() {
        return None;
    }

    if trimmed.starts_with('{') {
        parse_lpl_json_first_entry(trimmed)
    } else {
        parse_lpl_legacy_first_entry(trimmed)
    }
}

fn looks_like_zlib(bytes: &[u8]) -> bool {
    bytes.len() >= 2 && bytes[0] == 0x78 && matches!(bytes[1], 0x01 | 0x5E | 0x9C | 0xDA)
}

fn parse_lpl_json_first_entry(text: &str) -> Option<RetroArchHistoryEntry> {
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    let first = value.get("items")?.as_array()?.first()?.as_object()?;
    let path = first
        .get("path")
        .and_then(|v| v.as_str())
        .and_then(|s| cap_string(s, 1_024))
        .unwrap_or_default();
    let label = first
        .get("label")
        .and_then(|v| v.as_str())
        .and_then(|s| cap_string(s, 256));
    let core_path = first
        .get("core_path")
        .and_then(|v| v.as_str())
        .and_then(|s| cap_string(s, 1_024));
    let core_name = first
        .get("core_name")
        .and_then(|v| v.as_str())
        .and_then(|s| cap_string(s, 128));
    if path.is_empty() && core_path.is_none() {
        return None;
    }
    Some(RetroArchHistoryEntry {
        path,
        label,
        core_path,
        core_name,
    })
}

fn parse_lpl_legacy_first_entry(text: &str) -> Option<RetroArchHistoryEntry> {
    let mut lines = text.lines();
    let path_line = lines.next()?;
    let label_line = lines.next().unwrap_or("");
    let core_path_line = lines.next().unwrap_or("");
    let core_name_line = lines.next().unwrap_or("");
    let path = cap_string(path_line, 1_024)?;
    Some(RetroArchHistoryEntry {
        path,
        label: cap_string(label_line, 256),
        core_path: cap_string(core_path_line, 1_024),
        core_name: cap_string(core_name_line, 128),
    })
}

fn cap_string(raw: &str, max_chars: usize) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(max_chars).collect())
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

fn strip_ascii_prefix<'a>(value: &'a str, prefix: &str) -> Option<&'a str> {
    // `get` also refuses a cut in the middle of a character.
    value
        .get(..prefix.len())?
        .eq_ignore_ascii_case(prefix)
        .then(|| &value[prefix.len()..])
}

fn normalize_win_path(raw: &str) -> String {
    raw.trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn push_prefix(prefixes: &mut Vec<String>, dir: &Path) {
    let mut normalized = normalize_win_path(&dir.to_string_lossy());
    if !normalized.is_empty() {
        normalized.push('\\');
        prefixes.push(normalized);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "playcounter-retroarch-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn parses_retroarch_cfg_keys_sentinels_and_comments() {
        let cfg = r#"
# RetroArch config
history_list_enable = "false"
content_history_path = ":\content_history.lpl"
content_history_dir = "default"
system_directory = "D:\RetroArch\my_bios" # custom bios dir
"#;
        let parsed = parse_retroarch_cfg(cfg);
        assert_eq!(parsed.history_list_enable, Some(false));
        assert_eq!(
            parsed.content_history_path.as_deref(),
            Some(r":\content_history.lpl")
        );
        assert_eq!(parsed.content_history_dir, None);
        assert_eq!(
            parsed.system_directory.as_deref(),
            Some(r"D:\RetroArch\my_bios")
        );

        let unset = parse_retroarch_cfg(
            r#"
history_list_enable = "true"
content_history_path = ""
content_history_dir = "DEFAULT"
system_directory = "default"
"#,
        );
        assert_eq!(unset.history_list_enable, Some(true));
        assert_eq!(unset.content_history_path, None);
        assert_eq!(unset.content_history_dir, None);
        assert_eq!(unset.system_directory, None);
    }

    #[test]
    fn expands_colon_prefix_strictly_against_exe_dir_not_config_dir() {
        let exe_dir = Path::new(r"C:\RetroArch");
        let home_dir = Path::new(r"C:\Users\River");

        assert_eq!(
            expand_retroarch_path(r":\content_history.lpl", Some(exe_dir), Some(home_dir)),
            Some(PathBuf::from(r"C:\RetroArch\content_history.lpl"))
        );
        assert_eq!(
            expand_retroarch_path(
                ":/playlists/content_history.lpl",
                Some(exe_dir),
                Some(home_dir)
            ),
            Some(PathBuf::from(r"C:\RetroArch\playlists\content_history.lpl"))
        );
        assert_eq!(
            expand_retroarch_path(
                r"~\RetroArch\content_history.lpl",
                Some(exe_dir),
                Some(home_dir)
            ),
            Some(PathBuf::from(
                r"C:\Users\River\RetroArch\content_history.lpl"
            ))
        );
        // Reject parent traversal.
        assert_eq!(
            expand_retroarch_path(r":\..\secret.lpl", Some(exe_dir), Some(home_dir)),
            None
        );
        assert_eq!(
            expand_retroarch_path(r"D:\RetroArch\..\secret.lpl", Some(exe_dir), Some(home_dir)),
            None
        );
        assert_eq!(
            expand_retroarch_path("default", Some(exe_dir), Some(home_dir)),
            None
        );
    }

    #[test]
    fn resolves_explicit_config_with_colon_history_path_to_exe_dir() {
        let root = temp_dir("cfg-resolve");
        let exe_dir = root.join("app");
        let cfg_dir = root.join("custom_cfg");
        fs::create_dir_all(&exe_dir).unwrap();
        fs::create_dir_all(&cfg_dir).unwrap();

        let custom_cfg = cfg_dir.join("custom.cfg");
        fs::write(
            &custom_cfg,
            "content_history_path = \":\\content_history.lpl\"\n",
        )
        .unwrap();
        fs::write(
            exe_dir.join("content_history.lpl"),
            r#"{"version":"1.5","items":[{"path":"D:\\ROMs\\smw.sfc","label":"Super Mario World","core_path":"C:\\RetroArch\\cores\\snes9x_libretro.dll","core_name":"Nintendo - SNES / SFC (Snes9x)"}]}"#,
        )
        .unwrap();

        let mut reader = Reader::default();
        let args = vec!["-c".to_string(), custom_cfg.to_string_lossy().to_string()];
        let (top, disabled, mtime, _) = reader.read_signals(Some(&exe_dir), None, None, &args);
        assert!(!disabled);
        assert!(mtime.is_some());
        assert_eq!(top.unwrap().path, r"D:\ROMs\smw.sfc");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn applies_appendconfig_overrides_and_caches_unchanged_files() {
        let root = temp_dir("append-cache");
        let exe_dir = root.join("app");
        fs::create_dir_all(&exe_dir).unwrap();

        fs::write(
            exe_dir.join("retroarch.cfg"),
            "history_list_enable = \"true\"\ncontent_history_path = \":\\main.lpl\"\n",
        )
        .unwrap();
        let override_cfg = exe_dir.join("override.cfg");
        fs::write(&override_cfg, "content_history_path = \":\\other.lpl\"\n").unwrap();
        fs::write(
            exe_dir.join("other.lpl"),
            r#"{"version":"1.5","items":[{"path":"D:\\ROMs\\ct.sfc","label":"Chrono Trigger"}]}"#,
        )
        .unwrap();

        let mut reader = Reader::default();
        let args = vec![format!("--appendconfig={}", override_cfg.to_string_lossy())];
        let (first, _, _, _) = reader.read_signals(Some(&exe_dir), None, None, &args);
        assert_eq!(first.unwrap().path, r"D:\ROMs\ct.sfc");
        assert_eq!(reader.cfg_reads, 2);
        assert_eq!(reader.history_reads, 1);

        // Second read with unchanged files hits cache (0 new reads).
        let (second, _, _, _) = reader.read_signals(Some(&exe_dir), None, None, &args);
        assert_eq!(second.unwrap().path, r"D:\ROMs\ct.sfc");
        assert_eq!(reader.cfg_reads, 2);
        assert_eq!(reader.history_reads, 1);

        // Modifying history triggers a re-read.
        fs::write(
            exe_dir.join("other.lpl"),
            r#"{"version":"1.5","items":[{"path":"D:\\ROMs\\ff6.sfc","label":"Final Fantasy VI (USA)"}]}"#,
        )
        .unwrap();
        let (third, _, _, _) = reader.read_signals(Some(&exe_dir), None, None, &args);
        assert_eq!(third.unwrap().path, r"D:\ROMs\ff6.sfc");
        assert_eq!(reader.history_reads, 2);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn parses_json_bom_legacy_zlib_and_rejects_corrupt_or_oversized_lpl() {
        let json_bom = "\u{feff}{\"version\":\"1.5\",\"items\":[{\"path\":\"D:\\\\ROMs\\\\game.zip#Inner.sfc\",\"label\":\"Inner Game\",\"core_path\":\"C:\\\\RA\\\\cores\\\\snes9x_libretro.dll\",\"core_name\":\"SNES (Snes9x)\"}]}";
        let entry = parse_lpl_first_entry(json_bom.as_bytes()).unwrap();
        assert_eq!(entry.path, r"D:\ROMs\game.zip#Inner.sfc");
        assert_eq!(entry.label.as_deref(), Some("Inner Game"));
        assert_eq!(
            entry.core_path.as_deref(),
            Some(r"C:\RA\cores\snes9x_libretro.dll")
        );
        assert_eq!(entry.core_name.as_deref(), Some("SNES (Snes9x)"));

        // Legacy 6-line plaintext format.
        let legacy = "D:\\ROMs\\Aladdin (USA).md\nAladdin (USA)\nC:\\RA\\cores\\genesis_plus_gx_libretro.dll\nSega - MS/GG/MD/CD (Genesis Plus GX)\n00000000|crc\nSega - Mega Drive - Genesis.lpl\n";
        let legacy_entry = parse_lpl_first_entry(legacy.as_bytes()).unwrap();
        assert_eq!(legacy_entry.path, r"D:\ROMs\Aladdin (USA).md");
        assert_eq!(legacy_entry.label.as_deref(), Some("Aladdin (USA)"));
        assert_eq!(
            legacy_entry.core_path.as_deref(),
            Some(r"C:\RA\cores\genesis_plus_gx_libretro.dll")
        );

        // Zlib-compressed JSON playlist (playlist_compression = "true").
        let compressed = miniz_oxide::deflate::compress_to_vec_zlib(json_bom.as_bytes(), 6);
        let inflated_entry = parse_lpl_first_entry(&compressed).unwrap();
        assert_eq!(inflated_entry.path, r"D:\ROMs\game.zip#Inner.sfc");

        // Corrupt / empty inputs return None safely.
        assert_eq!(parse_lpl_first_entry(b""), None);
        assert_eq!(parse_lpl_first_entry(b"{not valid json"), None);
        assert_eq!(parse_lpl_first_entry(&[0x78, 0x9C, 0xFF, 0x00]), None);
    }

    #[test]
    fn filters_retroarch_internal_dirs_without_blocking_user_system_rom_folders() {
        let dirs = RetroArchInternalDirs::from_roots(
            Some(Path::new(r"C:\RetroArch")),
            Some(Path::new(r"C:\Users\River\AppData\Roaming\RetroArch")),
            Some(Path::new(r"E:\MyBios")),
        );

        let filtered = filter_open_files(
            vec![
                r"C:\RetroArch\system\sega_101.bin".to_string(),
                r"E:\MyBios\mpr-17933.bin".to_string(),
                r"C:\Users\River\AppData\Roaming\RetroArch\saves\ff7.srm".to_string(),
                r"D:\Emulation\System\PS1\Final Fantasy VII (USA).chd".to_string(),
            ],
            &dirs,
        );
        assert_eq!(
            filtered,
            vec![r"D:\Emulation\System\PS1\Final Fantasy VII (USA).chd".to_string()]
        );
    }

    #[test]
    fn resolves_fallback_history_locations_in_precedence_order() {
        let root = temp_dir("fallback-order");
        let exe_dir = root.join("exe");
        let cfg_dir = root.join("cfg");
        fs::create_dir_all(exe_dir.join("playlists")).unwrap();
        fs::create_dir_all(cfg_dir.join("playlists")).unwrap();

        let empty = CfgSettings::default();
        assert_eq!(
            resolve_history_path(Some(&exe_dir), Some(&cfg_dir), None, &empty),
            None
        );

        let exe_playlist = exe_dir.join("playlists").join("content_history.lpl");
        fs::write(&exe_playlist, "{}").unwrap();
        assert_eq!(
            resolve_history_path(Some(&exe_dir), Some(&cfg_dir), None, &empty),
            Some(exe_playlist)
        );

        let cfg_playlist = cfg_dir.join("playlists").join("content_history.lpl");
        fs::write(&cfg_playlist, "{}").unwrap();
        assert_eq!(
            resolve_history_path(Some(&exe_dir), Some(&cfg_dir), None, &empty),
            Some(cfg_playlist)
        );

        let exe_root = exe_dir.join("content_history.lpl");
        fs::write(&exe_root, "{}").unwrap();
        assert_eq!(
            resolve_history_path(Some(&exe_dir), Some(&cfg_dir), None, &empty),
            Some(exe_root)
        );

        let cfg_root = cfg_dir.join("content_history.lpl");
        fs::write(&cfg_root, "{}").unwrap();
        assert_eq!(
            resolve_history_path(Some(&exe_dir), Some(&cfg_dir), None, &empty),
            Some(cfg_root)
        );

        let _ = fs::remove_dir_all(root);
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
    fn accepts_contentless_json_history_entry_when_core_path_present() {
        let json = r#"{
            "version": "1.5",
            "items": [{
                "path": "",
                "label": "2048",
                "core_path": "C:\\RetroArch\\cores\\2048_libretro.dll",
                "core_name": "2048"
            }]
        }"#;
        let entry = parse_lpl_first_entry(json.as_bytes()).expect("contentless entry");
        assert_eq!(entry.path, "");
        assert_eq!(entry.label.as_deref(), Some("2048"));
        assert_eq!(
            entry.core_path.as_deref(),
            Some(r"C:\RetroArch\cores\2048_libretro.dll")
        );

        let empty_both = r#"{
            "version": "1.5",
            "items": [{
                "path": "",
                "label": "Broken",
                "core_path": ""
            }]
        }"#;
        assert!(parse_lpl_first_entry(empty_both.as_bytes()).is_none());
    }

    #[test]
    fn tolerates_non_utf8_bytes_in_cfg_and_legacy_lpl() {
        let root = temp_dir("non-utf8");
        let cfg_path = root.join("retroarch.cfg");
        let mut cfg_bytes = b"# comment with bad byte: \xff\n".to_vec();
        cfg_bytes.extend_from_slice(br#"history_list_enable = "false""#);
        fs::write(&cfg_path, &cfg_bytes).unwrap();

        let mut reader = Reader::default();
        let settings = reader.read_cfg_cached(&cfg_path).expect("cfg parsed");
        assert_eq!(settings.history_list_enable, Some(false));

        let mut legacy_bytes = b"D:\\ROMs\\Caf\xe9.sfc\n".to_vec();
        legacy_bytes
            .extend_from_slice(b"Cafe\nC:\\RetroArch\\cores\\snes9x_libretro.dll\nSnes9x\n");
        let entry = parse_lpl_first_entry(&legacy_bytes).expect("legacy lpl parsed");
        assert!(entry.path.starts_with(r"D:\ROMs\Caf"));
        assert_eq!(entry.label.as_deref(), Some("Cafe"));
        assert_eq!(
            entry.core_path.as_deref(),
            Some(r"C:\RetroArch\cores\snes9x_libretro.dll")
        );

        let _ = fs::remove_dir_all(root);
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
