use serde::Serialize;
use std::{
    fs, io,
    path::{Path, PathBuf},
};

#[cfg(windows)]
use std::process::{Command, Stdio};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LaunchErrorKind {
    InvalidPath,
    NotAFile,
    NotFound,
    Unreadable,
    #[allow(dead_code)]
    Unsupported,
    SpawnFailed,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchError {
    pub kind: LaunchErrorKind,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LaunchPathStatus {
    Ok,
    Missing,
    NotAFile,
    Unreadable,
    Invalid,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchPathReport {
    pub path: String,
    pub status: LaunchPathStatus,
}

impl LaunchError {
    pub(crate) fn new(kind: LaunchErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

/// Windows shells, script hosts, and living-off-the-land binaries that are
/// never legitimate game launch targets.
const BLOCKED_LAUNCH_EXECUTABLES: &[&str] = &[
    "attrib.exe",
    "bash.exe",
    "bitsadmin.exe",
    "certutil.exe",
    "cmd.exe",
    "cmstp.exe",
    "conhost.exe",
    "control.exe",
    "cscript.exe",
    "curl.exe",
    "explorer.exe",
    "forfiles.exe",
    "ftp.exe",
    "hh.exe",
    "icacls.exe",
    "installutil.exe",
    "mavinject.exe",
    "msbuild.exe",
    "mshta.exe",
    "msiexec.exe",
    "net.exe",
    "net1.exe",
    "netsh.exe",
    "odbcconf.exe",
    "pcalua.exe",
    "powershell.exe",
    "pwsh.exe",
    "reg.exe",
    "regasm.exe",
    "regsvcs.exe",
    "regsvr32.exe",
    "rundll32.exe",
    "sc.exe",
    "schtasks.exe",
    "scp.exe",
    "ssh.exe",
    "syncappvpublishingserver.exe",
    "takeown.exe",
    "tar.exe",
    "taskkill.exe",
    "wscript.exe",
    "wsl.exe",
    "wt.exe",
];

const MAX_STARTUP_ARGS_LEN: usize = 4096;

pub(crate) fn is_local_drive_windows_path(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/')
}

pub(crate) fn is_absolute_windows_path(path: &str) -> bool {
    let drive_absolute = is_local_drive_windows_path(path);
    let unc_absolute = path.starts_with("\\\\")
        && path[2..]
            .split(['\\', '/'])
            .filter(|part| !part.is_empty())
            .take(2)
            .count()
            == 2;
    drive_absolute || unc_absolute
}

fn is_blocked_launch_executable(file_name: &str) -> bool {
    let lower = file_name.to_ascii_lowercase();
    BLOCKED_LAUNCH_EXECUTABLES.contains(&lower.as_str())
}

fn windows_system_roots() -> Vec<String> {
    let mut roots = vec![r"c:\windows".to_string()];
    for var in ["SystemRoot", "WINDIR"] {
        if let Ok(value) = std::env::var(var) {
            let normalized = normalize_windows_path_for_prefix(&value);
            if !normalized.is_empty() && !roots.contains(&normalized) {
                roots.push(normalized);
            }
        }
    }
    roots
}

fn normalize_windows_path_for_prefix(raw: &str) -> String {
    let stripped = raw
        .trim()
        .strip_prefix(r"\\?\")
        .or_else(|| raw.trim().strip_prefix("//?/"))
        .unwrap_or(raw.trim());
    stripped
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

fn is_under_windows_system_dir(path: &str) -> bool {
    let normalized = normalize_windows_path_for_prefix(path);
    windows_system_roots().iter().any(|root| {
        normalized == *root
            || normalized
                .strip_prefix(root.as_str())
                .is_some_and(|rest| rest.starts_with('\\'))
    })
}

#[cfg_attr(not(windows), allow(dead_code))]
fn validate_launch_path(raw: &str) -> Result<PathBuf, LaunchError> {
    let path = raw.trim();
    let file_name = path
        .split(['\\', '/'])
        .rfind(|part| !part.is_empty())
        .unwrap_or_default();
    if path.is_empty()
        || path.contains('\0')
        || !is_local_drive_windows_path(path)
        || path[2..].contains(':')
        || path.split(['\\', '/']).any(|part| part == "..")
        || file_name.eq_ignore_ascii_case(".exe")
        || !file_name.to_ascii_lowercase().ends_with(".exe")
        || is_blocked_launch_executable(file_name)
        || is_under_windows_system_dir(path)
    {
        return Err(LaunchError::new(
            LaunchErrorKind::InvalidPath,
            "PlayCounter can only start local game .exe files with a full Windows path.",
        ));
    }
    Ok(PathBuf::from(path))
}

#[cfg_attr(not(windows), allow(dead_code))]
fn resolve_launch_target(raw: &str) -> Result<(PathBuf, Option<PathBuf>), LaunchError> {
    let path = validate_launch_path(raw)?;
    match fs::metadata(&path) {
        Ok(metadata) if metadata.is_file() => {
            // Re-check the canonical target so symlinks, junctions, or 8.3
            // short names cannot redirect into Windows system directories,
            // UNC shares, or blocked system binaries.
            if let Ok(canonical) = fs::canonicalize(&path) {
                let canonical_str = canonical.to_string_lossy();
                let stripped = canonical_str
                    .strip_prefix(r"\\?\")
                    .unwrap_or(canonical_str.as_ref());
                if stripped.starts_with(r"UNC\") || stripped.starts_with(r"\\") {
                    return Err(LaunchError::new(
                        LaunchErrorKind::InvalidPath,
                        "PlayCounter cannot start executables on network shares.",
                    ));
                }
                let canonical_name = canonical
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or_default();
                if !canonical_name.to_ascii_lowercase().ends_with(".exe")
                    || is_blocked_launch_executable(canonical_name)
                    || is_under_windows_system_dir(stripped)
                {
                    return Err(LaunchError::new(
                        LaunchErrorKind::InvalidPath,
                        "PlayCounter cannot start this system executable.",
                    ));
                }
            }
            let parent = path.parent().filter(|value| !value.as_os_str().is_empty());
            Ok((path.clone(), parent.map(PathBuf::from)))
        }
        Ok(_) => Err(LaunchError::new(
            LaunchErrorKind::NotAFile,
            format!("{} is not a program file.", path.display()),
        )),
        Err(error) if is_missing_at(&path, &error) => Err(LaunchError::new(
            LaunchErrorKind::NotFound,
            format!("PlayCounter no longer finds {}.", path.display()),
        )),
        Err(error) => Err(LaunchError::new(
            LaunchErrorKind::Unreadable,
            format!("Could not read {}: {error}", path.display()),
        )),
    }
}

/// A missing file only counts as gone while its drive or network share is
/// reachable. An unplugged USB drive or an unmounted share reports the same
/// "path not found", but the game is still there once the drive returns.
pub(crate) fn is_missing_at(path: &Path, error: &io::Error) -> bool {
    is_definitely_missing(error) && volume_is_present(path)
}

pub(crate) fn volume_is_present(path: &Path) -> bool {
    path.ancestors()
        .last()
        .is_some_and(|root| !root.as_os_str().is_empty() && fs::metadata(root).is_ok())
}

pub(crate) fn is_definitely_missing(error: &io::Error) -> bool {
    match error.raw_os_error() {
        Some(2 | 3 | 15 | 123 | 267) => true,
        Some(_) => false,
        None => error.kind() == io::ErrorKind::NotFound,
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn map_spawn_error(error: io::Error) -> LaunchError {
    if is_definitely_missing(&error) {
        return LaunchError::new(LaunchErrorKind::NotFound, "The game file no longer exists.");
    }
    if error.raw_os_error() == Some(740) {
        return LaunchError::new(
            LaunchErrorKind::SpawnFailed,
            "This game needs administrator rights. Start it once as administrator, or use its own shortcut.",
        );
    }
    LaunchError::new(LaunchErrorKind::SpawnFailed, error.to_string())
}

/// The game's startup arguments as the player typed them; blank is none.
/// Control characters and overly long strings are rejected.
fn startup_arguments(args: Option<String>) -> Result<Option<String>, LaunchError> {
    let Some(args) = args else {
        return Ok(None);
    };
    let trimmed = args.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > MAX_STARTUP_ARGS_LEN || trimmed.chars().any(char::is_control) {
        return Err(LaunchError::new(
            LaunchErrorKind::InvalidPath,
            "Startup arguments contain invalid characters or are too long.",
        ));
    }
    Ok(Some(trimmed.to_owned()))
}

#[cfg(windows)]
fn launch_blocking(raw: &str, args: Option<&str>) -> Result<(), LaunchError> {
    use std::os::windows::process::CommandExt;

    let (path, working_directory) = resolve_launch_target(raw)?;
    let mut command = Command::new(&path);
    if let Some(directory) = working_directory {
        command.current_dir(directory);
    }
    // Passed on unchanged: each game reads its own command line, quotes
    // included.
    if let Some(args) = args {
        command.raw_arg(args);
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(map_spawn_error)
}

#[cfg(windows)]
fn reveal_blocking(raw: &str) -> Result<(), LaunchError> {
    let (path, _) = resolve_launch_target(raw)?;
    Command::new("explorer.exe")
        .arg("/select,")
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(map_spawn_error)
}

#[cfg(not(windows))]
fn reveal_blocking(_raw: &str) -> Result<(), LaunchError> {
    Err(LaunchError::new(
        LaunchErrorKind::Unsupported,
        "Showing game files in Explorer is only supported on Windows.",
    ))
}

#[cfg(not(windows))]
fn launch_blocking(_raw: &str, _args: Option<&str>) -> Result<(), LaunchError> {
    Err(LaunchError::new(
        LaunchErrorKind::Unsupported,
        "Starting games from the library is only supported on Windows.",
    ))
}

#[tauri::command]
pub async fn launch_executable(
    window: tauri::Window,
    path: String,
    args: Option<String>,
) -> Result<(), LaunchError> {
    crate::main_window_only(&window)
        .map_err(|message| LaunchError::new(LaunchErrorKind::Unsupported, message))?;
    let args = startup_arguments(args)?;
    tauri::async_runtime::spawn_blocking(move || launch_blocking(&path, args.as_deref()))
        .await
        .map_err(|error| LaunchError::new(LaunchErrorKind::SpawnFailed, error.to_string()))?
}

#[tauri::command]
pub async fn reveal_executable(window: tauri::Window, path: String) -> Result<(), LaunchError> {
    crate::main_window_only(&window)
        .map_err(|message| LaunchError::new(LaunchErrorKind::Unsupported, message))?;
    tauri::async_runtime::spawn_blocking(move || reveal_blocking(&path))
        .await
        .map_err(|error| LaunchError::new(LaunchErrorKind::SpawnFailed, error.to_string()))?
}

#[cfg(windows)]
fn verify_launch_path(path: String) -> LaunchPathReport {
    let status = match validate_launch_path(&path) {
        Err(_) => LaunchPathStatus::Invalid,
        Ok(validated) => match fs::metadata(&validated) {
            Ok(metadata) if metadata.is_file() => LaunchPathStatus::Ok,
            Ok(_) => LaunchPathStatus::NotAFile,
            Err(error) if is_missing_at(&validated, &error) => LaunchPathStatus::Missing,
            Err(_) => LaunchPathStatus::Unreadable,
        },
    };
    LaunchPathReport { path, status }
}

#[cfg(not(windows))]
fn verify_launch_path(path: String) -> LaunchPathReport {
    LaunchPathReport {
        path,
        status: LaunchPathStatus::Unreadable,
    }
}

#[tauri::command]
pub async fn verify_launch_paths(paths: Vec<String>) -> Vec<LaunchPathReport> {
    tauri::async_runtime::spawn_blocking(move || {
        paths.into_iter().map(verify_launch_path).collect()
    })
    .await
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_windows_executable_paths() {
        assert!(validate_launch_path(r"C:\Games\Foo\Game.exe").is_ok());
        assert!(validate_launch_path("c:/games/Game.EXE").is_ok());
        // Ambiguous game executable `sh.exe` is allowed outside Windows dirs.
        assert!(validate_launch_path(r"D:\Games\SilentHill\sh.exe").is_ok());
        for invalid in [
            "",
            "   ",
            "Game.exe",
            r"\\nas\share\Game.exe",
            r"\\evil.test\share\payload.exe",
            r"\\?\C:\Games\Game.exe",
            r"C:\Games\..\Game.exe",
            r"C:\Games\Game.bat",
            r"C:\Games\Game.exe.txt",
            r"C:\Games\notes.txt:game.exe",
            r"C:\Windows\System32\cmd.exe",
            r"C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe",
            r"c:/windows/notepad.exe",
            r"C:\Games\cmd.exe",
            r"C:\Games\PowerShell.EXE",
            r"C:\Games\pwsh.exe",
            r"C:\Games\mshta.exe",
            r"C:\Games\rundll32.exe",
            r"C:\Games\wscript.exe",
            "/usr/games/game.exe",
            "C:\\Games\\Bad\0Game.exe",
        ] {
            assert_eq!(
                validate_launch_path(invalid).unwrap_err().kind,
                LaunchErrorKind::InvalidPath,
                "expected InvalidPath for {invalid:?}"
            );
        }
    }

    #[test]
    fn maps_spawn_errors_precisely() {
        assert_eq!(
            map_spawn_error(io::Error::from(io::ErrorKind::NotFound)).kind,
            LaunchErrorKind::NotFound
        );
        assert_eq!(
            map_spawn_error(io::Error::from(io::ErrorKind::PermissionDenied)).kind,
            LaunchErrorKind::SpawnFailed
        );
        for code in [2, 3, 15, 123, 267] {
            assert!(is_definitely_missing(&io::Error::from_raw_os_error(code)));
        }
        for code in [5, 21, 53, 1231] {
            assert!(!is_definitely_missing(&io::Error::from_raw_os_error(code)));
        }
    }

    #[test]
    fn a_file_on_an_absent_drive_is_not_reported_missing() {
        let error = io::Error::from_raw_os_error(3);
        assert!(is_missing_at(
            &std::env::temp_dir().join("playcounter-missing.exe"),
            &error
        ));
        #[cfg(windows)]
        if let Some(drive) = ('D'..='Z')
            .rev()
            .map(|letter| PathBuf::from(format!("{letter}:\\")))
            .find(|drive| fs::metadata(drive).is_err())
        {
            assert!(!volume_is_present(&drive.join("Games").join("Game.exe")));
            assert!(!is_missing_at(
                &drive.join("Games").join("Game.exe"),
                &error
            ));
        }
    }

    #[test]
    fn startup_arguments_go_on_as_typed_and_blank_is_none() {
        assert_eq!(
            startup_arguments(Some("  -dx11 -name \"My Save\" ".to_string()))
                .unwrap()
                .as_deref(),
            Some("-dx11 -name \"My Save\"")
        );
        assert_eq!(startup_arguments(Some("   ".to_string())).unwrap(), None);
        assert_eq!(startup_arguments(None).unwrap(), None);
        for invalid in [
            "-dx11\ncalc",
            "-dx11\rcalc",
            "-dx11\0calc",
            &"a".repeat(MAX_STARTUP_ARGS_LEN + 1),
        ] {
            assert_eq!(
                startup_arguments(Some(invalid.to_string()))
                    .unwrap_err()
                    .kind,
                LaunchErrorKind::InvalidPath
            );
        }
    }

    #[test]
    fn missing_target_is_not_found() {
        assert_eq!(
            resolve_launch_target(r"C:\playcounter-missing\Game.exe")
                .unwrap_err()
                .kind,
            LaunchErrorKind::NotFound
        );
    }

    #[cfg(windows)]
    #[test]
    fn verifies_missing_directory_and_invalid_targets() {
        assert_eq!(
            verify_launch_path(r"C:\playcounter-missing\Game.exe".to_string()).status,
            LaunchPathStatus::Missing
        );
        assert_eq!(
            verify_launch_path("Game.exe".to_string()).status,
            LaunchPathStatus::Invalid
        );
        let directory = std::env::temp_dir().join(format!(
            "playcounter-launch-directory-{}-{}.exe",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&directory).unwrap();
        assert_eq!(
            verify_launch_path(directory.to_string_lossy().to_string()).status,
            LaunchPathStatus::NotAFile
        );
        fs::remove_dir(directory).unwrap();
    }

    #[cfg(not(windows))]
    #[test]
    fn non_windows_launch_is_unsupported() {
        assert_eq!(
            launch_blocking(r"C:\Games\Game.exe", None)
                .unwrap_err()
                .kind,
            LaunchErrorKind::Unsupported
        );
    }
}
