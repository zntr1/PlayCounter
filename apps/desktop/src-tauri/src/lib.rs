use process::{shared_scanner, ProcessSnapshot};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, TrayIcon, TrayIconBuilder, TrayIconEvent},
    Manager, Wry,
};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

mod account_token;
mod automatic_backups;
mod close_game;
mod controller;
mod date_format;
mod emulator_launch;
mod exe_details;
mod focus_game;
mod fullscreen;
mod hotkeys;
mod ignored_processes;
mod install_source;
mod launch;
mod library;
mod live_timer;
mod mouse_hotkeys;
mod moved_drives;
mod notification_overlay;
mod play_activity;
mod playstation_pad;
mod process;
mod quick_note;
mod reset;
mod visit;
pub mod media;
pub mod screenshot;
mod session;
mod shell_open;
mod webview_args;
mod window_fit;

// English defaults until the main window sends the texts in its language.
const TRAY_STATUS_IDLE: &str = "No game active";
/// Index of "Open PlayCounter" in the tray menu built by `setup_tray`.
const TRAY_UPDATE_POSITION: usize = 4;
const WEBSITE_URL: &str = "https://playcounter.app/";
const DISCORD_URL: &str = "https://discord.gg/t2nG3jaEEY";
/// The Discord invite dialog's own invite, so Discord counts its joins.
const DISCORD_INVITE_URL: &str = "https://discord.gg/FeW3jUhR4h";
/// The title bar's support button; the Steam build does not show it.
const KOFI_URL: &str = "https://ko-fi.com/playcounter";
const PLAYSTATION_SIGN_IN_URL: &str = "https://www.playstation.com/";
const PLAYSTATION_CODE_URL: &str = "https://ca.account.sony.com/api/v1/ssocookie";
// The account section of the privacy policy, German and English: linked from
// the window where a player types the address for a PlayCounter account.
const PRIVACY_ACCOUNT_URL_DE: &str = "https://playcounter.app/datenschutz#account-de";
const PRIVACY_ACCOUNT_URL_EN: &str = "https://playcounter.app/datenschutz#account-en";
// The terms of use of the account, German and English: linked from the step
// where a player signs in with the code.
const TERMS_URL_DE: &str = "https://playcounter.app/nutzungsbedingungen";
const TERMS_URL_EN: &str = "https://playcounter.app/nutzungsbedingungen#en";
// The library in a browser (docs/web-library-plan.md): Settings > Account.
const WEB_LIBRARY_URL: &str = "https://playcounter.app/me/";

struct TrayState {
    icon: Mutex<Option<TrayIcon<Wry>>>,
    menu: Mutex<Option<Menu<Wry>>>,
    status_item: Mutex<Option<MenuItem<Wry>>>,
    update_item: Mutex<Option<MenuItem<Wry>>>,
    open_item: Mutex<Option<MenuItem<Wry>>>,
    quit_item: Mutex<Option<MenuItem<Wry>>>,
}

/// The main window is created hidden so Windows never shows a bare white frame
/// while the webview boots and the saved geometry is restored. It is revealed
/// only once the frontend confirms that its draggable loader or app has painted.
/// Autostart launches stay in the tray.
struct StartupWindow {
    autostart: bool,
    progress: Mutex<StartupProgress>,
    display_state_restored: AtomicBool,
}

#[derive(Default)]
struct StartupProgress {
    painted: bool,
    /// The tray, a hotkey or a second launch asked for the window before the
    /// frontend painted. The frameless window has no move or close controls
    /// until then, so it opens as soon as the loader is on screen.
    open_requested: bool,
    revealed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PrivacyContext {
    user_name: String,
    home_dir_name: String,
}

/// Called by the frontend once the first frame is on screen.
#[tauri::command]
fn main_window_ready(app: tauri::AppHandle) {
    let startup = app.state::<StartupWindow>();
    let (show, stays_in_tray) = {
        let mut progress = startup.progress.lock().unwrap();
        progress.painted = true;
        let waiting = !progress.revealed;
        let open = !startup.autostart || progress.open_requested;
        (waiting && open, waiting && !open)
    };
    if show {
        show_main_window(&app);
    } else if stays_in_tray {
        if let Some(window) = app.get_webview_window("main") {
            set_main_window_in_tray(&window, true);
        }
    }
}

/// Called by the frontend after it dropped its views in the tray. WebView2
/// trimmed its memory when the window was hidden, and removing the views
/// brought much of it back, so switch the memory target once more.
#[tauri::command]
fn main_window_parked(app: tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if window.is_visible().unwrap_or(true) {
        return;
    }
    set_webview_memory_low(&window, false);
    set_webview_memory_low(&window, true);
}

#[tauri::command]
fn install_uuid(app: tauri::AppHandle, existing: Option<String>) -> Result<String, String> {
    session::install_uuid(app, existing)
}

#[tauri::command]
fn adopt_install_uuid(app: tauri::AppHandle, value: String) -> Result<String, String> {
    session::adopt_install_uuid(app, value)
}

#[tauri::command]
async fn scan_processes() -> Result<Vec<ProcessSnapshot>, String> {
    shared_scanner()
        .scan()
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn privacy_context() -> PrivacyContext {
    let user_name = std::env::var("USERNAME").unwrap_or_default();
    let home_dir_name = std::env::var("USERPROFILE")
        .ok()
        .and_then(|path| {
            Path::new(&path)
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
        })
        .unwrap_or_default();
    PrivacyContext {
        user_name,
        home_dir_name,
    }
}

#[tauri::command]
fn ignored_processes(app: tauri::AppHandle) -> Result<ignored_processes::IgnoredProcesses, String> {
    ignored_processes::load(&app)
}

#[tauri::command]
fn set_user_ignored_process(
    app: tauri::AppHandle,
    exe_name: String,
    ignored: bool,
) -> Result<ignored_processes::IgnoredProcesses, String> {
    ignored_processes::set_user_ignored(&app, &exe_name, ignored)
}

#[tauri::command]
fn set_user_ignored_processes(
    app: tauri::AppHandle,
    exe_names: Vec<String>,
    ignored: bool,
) -> Result<ignored_processes::IgnoredProcesses, String> {
    ignored_processes::set_user_ignored_batch(&app, &exe_names, ignored)
}

#[tauri::command]
fn save_custom_cover(
    app: tauri::AppHandle,
    game_id: i64,
    extension: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    write_cover(&app, &game_id.to_string(), &extension, bytes)
}

/// An uploaded cover for a game whose own cover comes from IGDB or the
/// community. The file is named after the game's identity key (`igdb#123`,
/// `community:45`) under its own prefix, so it never overwrites a custom
/// game's `{game_id}` cover.
#[tauri::command]
fn save_picked_cover(
    app: tauri::AppHandle,
    key: String,
    extension: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    if key.is_empty() || key.len() > 64 {
        return Err("Invalid cover key.".to_string());
    }
    write_cover(
        &app,
        &format!("picked-{}", key_file_stem(&key)),
        &extension,
        bytes,
    )
}

/// An uploaded banner, for any game, also one IGDB and SteamGridDB do not
/// know. The file is named after the banner key (`igdb:123`, `custom:-5`)
/// under its own prefix, so it never overwrites a cover.
#[tauri::command]
fn save_picked_banner(
    app: tauri::AppHandle,
    key: String,
    extension: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    write_banner(&cover_dir(&app)?, &key, &extension, bytes)
}

fn write_banner(dir: &Path, key: &str, extension: &str, bytes: Vec<u8>) -> Result<String, String> {
    if key.is_empty() || key.len() > 64 {
        return Err("Invalid banner key.".to_string());
    }
    write_art(
        dir,
        &format!("banner-{}", key_file_stem(key)),
        extension,
        bytes,
        ArtKind::Banner,
    )
}

/// `igdb#123` → `igdb-123`: safe as a file name on every system.
fn key_file_stem(key: &str) -> String {
    key.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect()
}

/// What an uploaded image is for; its errors name it.
#[derive(Clone, Copy)]
enum ArtKind {
    Cover,
    Banner,
}

impl ArtKind {
    fn empty(self) -> &'static str {
        match self {
            Self::Cover => "Cover image is empty.",
            Self::Banner => "Banner image is empty.",
        }
    }

    fn too_large(self) -> &'static str {
        match self {
            Self::Cover => "Cover image must be 8 MB or smaller.",
            Self::Banner => "Banner image must be 8 MB or smaller.",
        }
    }

    fn wrong_type(self) -> &'static str {
        match self {
            Self::Cover => "Cover image must be a PNG, JPG, or WebP file.",
            Self::Banner => "Banner image must be a PNG, JPG, or WebP file.",
        }
    }
}

fn cover_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("covers"))
}

fn write_cover(
    app: &tauri::AppHandle,
    stem: &str,
    extension: &str,
    bytes: Vec<u8>,
) -> Result<String, String> {
    write_art(&cover_dir(app)?, stem, extension, bytes, ArtKind::Cover)
}

fn write_art(
    dir: &Path,
    stem: &str,
    extension: &str,
    bytes: Vec<u8>,
    kind: ArtKind,
) -> Result<String, String> {
    const MAX_ART_BYTES: usize = 8 * 1024 * 1024;

    if bytes.is_empty() {
        return Err(kind.empty().to_string());
    }
    if bytes.len() > MAX_ART_BYTES {
        return Err(kind.too_large().to_string());
    }

    let extension = normalize_cover_extension(extension, &bytes)
        .ok_or_else(|| kind.wrong_type().to_string())?;
    fs::create_dir_all(dir).map_err(|error| error.to_string())?;

    let path = dir.join(format!("{stem}.{extension}"));
    fs::write(&path, bytes).map_err(|error| error.to_string())?;
    path_to_string(path)
}

// The three commands below open a native file dialog directly in Rust and only
// read or write the exact path returned by the OS dialog. No command accepts an
// arbitrary filesystem path from the web UI for reading or writing files: the
// main window asks, backups/exports read and write only .json files, and player
// cards write only valid PNGs under .png names.

/// Only the main window may invoke privileged app commands.
pub(crate) fn is_main_window_label(window_label: &str) -> bool {
    window_label == notification_overlay::MAIN_LABEL
}

pub(crate) fn main_window_only(window: &tauri::Window) -> Result<(), String> {
    if is_main_window_label(window.label()) {
        Ok(())
    } else {
        Err("unauthorized window".into())
    }
}

/// The small windows over a game (note, timer, popups) never pick files.
fn picked_files_window(window: &tauri::Window) -> Result<(), String> {
    main_window_only(window)
}

/// Whether `path` names a file with this ending, whatever its case. A name
/// with a colon is none: on Windows `run.cmd:card.png` is a second stream of
/// `run.cmd`, and writing it makes that file.
fn names_a_file_ending(path: &Path, ending: &str) -> bool {
    let plain_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| !name.contains(':'));
    plain_name
        && path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case(ending))
}

/// What `pick_and_read_json_file` takes: a backup file, as .json.
fn json_to_open(path: &Path) -> Result<(), String> {
    if !names_a_file_ending(path, "json") {
        return Err("not a .json file name".into());
    }
    Ok(())
}

/// What `pick_and_write_json_file` takes: a backup or the account's data, as .json.
fn json_to_save(path: &Path) -> Result<(), String> {
    if !names_a_file_ending(path, "json") {
        return Err("not a .json file name".into());
    }
    Ok(())
}

/// Validates PNG payload bytes before opening a save dialog or writing to disk.
fn png_bytes_valid(bytes: &[u8]) -> Result<(), String> {
    const MAX_PICTURE_BYTES: usize = 32 * 1024 * 1024;

    if bytes.len() > MAX_PICTURE_BYTES {
        return Err("PNG picture is too large to save.".into());
    }
    if !is_png(bytes) {
        return Err("not a PNG picture".into());
    }
    Ok(())
}

/// What `pick_and_write_png_file` takes: a PNG picture under a .png name.
fn png_to_save(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if !names_a_file_ending(path, "png") {
        return Err("not a .png file name".into());
    }
    png_bytes_valid(bytes)
}

/// Appends `.{ending}` when the user typed a save name without that extension.
fn ensure_file_ending(path: PathBuf, ending: &str) -> PathBuf {
    if path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(ending))
    {
        return path;
    }
    let mut os = path.into_os_string();
    os.push(".");
    os.push(ending);
    PathBuf::from(os)
}

/// Strips directory components and unsafe characters from a suggested save
/// file name so the frontend cannot steer the dialog to an arbitrary folder.
fn sanitize_default_file_name(raw: &str, fallback_stem: &str, ending: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or_default();
    let cleaned: String = base
        .chars()
        .filter(|&c| !c.is_control() && !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.');
    let mut name = if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        fallback_stem.to_string()
    } else {
        trimmed.chars().take(160).collect()
    };
    let suffix = format!(".{ending}");
    if !name
        .get(name.len().saturating_sub(suffix.len())..)
        .is_some_and(|tail| tail.eq_ignore_ascii_case(&suffix))
    {
        name.push_str(&suffix);
    }
    name
}

fn sanitize_filter_name(raw: Option<String>, fallback: &'static str) -> String {
    match raw {
        Some(value) => {
            let trimmed: String = value
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(80)
                .collect();
            if trimmed.is_empty() {
                fallback.to_string()
            } else {
                trimmed
            }
        }
        None => fallback.to_string(),
    }
}

fn read_picked_json_file(path: &Path) -> Result<String, String> {
    const MAX_IMPORT_BYTES: u64 = 64 * 1024 * 1024;

    json_to_open(path)?;
    let metadata = fs::metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("That's not a file. Please pick a file instead.".to_string());
    }
    if metadata.len() > MAX_IMPORT_BYTES {
        return Err("Backup file is too large to import.".to_string());
    }
    fs::read_to_string(path).map_err(|error| error.to_string())
}

fn write_picked_json_file(path: PathBuf, contents: &str) -> Result<String, String> {
    const MAX_EXPORT_BYTES: usize = 64 * 1024 * 1024;

    if contents.len() > MAX_EXPORT_BYTES {
        return Err("File is too large to save.".to_string());
    }
    let path = ensure_file_ending(path, "json");
    json_to_save(&path)?;
    fs::write(&path, contents).map_err(|error| error.to_string())?;
    path_to_string(path)
}

fn write_picked_png_file(path: PathBuf, bytes: &[u8]) -> Result<String, String> {
    let path = ensure_file_ending(path, "png");
    png_to_save(&path, bytes)?;
    fs::write(&path, bytes).map_err(|error| error.to_string())?;
    path_to_string(path)
}

async fn pick_open_file(
    app: &tauri::AppHandle,
    window: &tauri::Window,
    filter_name: &str,
    extension: &str,
) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app.dialog().file().add_filter(filter_name, &[extension]);
    #[cfg(any(windows, target_os = "macos"))]
    {
        builder = builder.set_parent(window);
    }
    builder.pick_file(move |file| {
        let _ = tx.send(file);
    });
    let Some(file) = rx
        .await
        .map_err(|_| "Couldn't finish picking a file. Please try again.".to_string())?
    else {
        return Ok(None);
    };
    let path = file
        .simplified()
        .into_path()
        .map_err(|error| error.to_string())?;
    Ok(Some(path))
}

async fn pick_save_file(
    app: &tauri::AppHandle,
    window: &tauri::Window,
    default_name: &str,
    filter_name: &str,
    extension: &str,
) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut builder = app
        .dialog()
        .file()
        .set_file_name(default_name)
        .add_filter(filter_name, &[extension]);
    #[cfg(any(windows, target_os = "macos"))]
    {
        builder = builder.set_parent(window);
    }
    builder.save_file(move |file| {
        let _ = tx.send(file);
    });
    let Some(file) = rx
        .await
        .map_err(|_| "Couldn't finish picking a file. Please try again.".to_string())?
    else {
        return Ok(None);
    };
    let path = file
        .simplified()
        .into_path()
        .map_err(|error| error.to_string())?;
    Ok(Some(path))
}

#[tauri::command]
async fn pick_and_read_json_file(
    app: tauri::AppHandle,
    window: tauri::Window,
    filter_name: Option<String>,
) -> Result<Option<String>, String> {
    picked_files_window(&window)?;
    let filter_name = sanitize_filter_name(filter_name, "JSON");
    let Some(path) = pick_open_file(&app, &window, &filter_name, "json").await? else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || read_picked_json_file(&path))
        .await
        .map_err(|error| error.to_string())?
        .map(Some)
}

#[tauri::command]
async fn pick_and_write_json_file(
    app: tauri::AppHandle,
    window: tauri::Window,
    default_name: String,
    filter_name: Option<String>,
    contents: String,
) -> Result<Option<String>, String> {
    picked_files_window(&window)?;
    visit::owner_only(&app)?;
    let default_name = sanitize_default_file_name(&default_name, "playcounter-backup", "json");
    let filter_name = sanitize_filter_name(filter_name, "JSON");
    let Some(path) = pick_save_file(&app, &window, &default_name, &filter_name, "json").await?
    else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || write_picked_json_file(path, &contents))
        .await
        .map_err(|error| error.to_string())?
        .map(Some)
}

/// The player card as a picture, where the player picked in the save dialog.
#[tauri::command]
async fn pick_and_write_png_file(
    app: tauri::AppHandle,
    window: tauri::Window,
    default_name: String,
    filter_name: Option<String>,
    bytes: Vec<u8>,
) -> Result<Option<String>, String> {
    picked_files_window(&window)?;
    png_bytes_valid(&bytes)?;
    let default_name = sanitize_default_file_name(&default_name, "PlayCounter", "png");
    let filter_name = sanitize_filter_name(filter_name, "PNG");
    let Some(path) = pick_save_file(&app, &window, &default_name, &filter_name, "png").await?
    else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || write_picked_png_file(path, &bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(Some)
}

#[tauri::command]
fn backup_local_data(
    app: tauri::AppHandle,
    window: tauri::Window,
    contents: String,
) -> Result<String, String> {
    main_window_only(&window)?;
    visit::owner_only(&app)?;
    let backup_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("backups");
    fs::create_dir_all(&backup_dir).map_err(|error| error.to_string())?;

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_secs();
    let path = backup_dir.join(format!("playcounter-backup-{stamp}.json"));
    fs::write(&path, contents).map_err(|error| error.to_string())?;
    path_to_string(path)
}

#[tauri::command]
fn open_user_ignored_processes_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
) -> Result<(), String> {
    main_window_only(&window)?;
    let folder = ignored_processes::user_file_dir(&app)?;
    open_folder(&folder)
}

#[tauri::command]
fn open_external_url(window: tauri::Window, url: String) -> Result<(), String> {
    main_window_only(&window)?;
    let trimmed = url.trim();
    let url = match trimmed {
        WEBSITE_URL | "https://playcounter.app" => WEBSITE_URL,
        DISCORD_URL => DISCORD_URL,
        DISCORD_INVITE_URL => DISCORD_INVITE_URL,
        KOFI_URL => KOFI_URL,
        // "Sign in with a code" for PlayStation: Sony's sign-in, then its
        // page with the session code (copied by the player, never read here).
        PLAYSTATION_SIGN_IN_URL => PLAYSTATION_SIGN_IN_URL,
        PLAYSTATION_CODE_URL => PLAYSTATION_CODE_URL,
        PRIVACY_ACCOUNT_URL_DE => PRIVACY_ACCOUNT_URL_DE,
        PRIVACY_ACCOUNT_URL_EN => PRIVACY_ACCOUNT_URL_EN,
        TERMS_URL_DE => TERMS_URL_DE,
        TERMS_URL_EN => TERMS_URL_EN,
        WEB_LIBRARY_URL | "https://playcounter.app/me" => WEB_LIBRARY_URL,
        // The game details view links out to IGDB and HowLongToBeat. Unlike
        // the fixed URLs above these are built at runtime, so they are
        // validated rather than compared.
        _ if is_allowed_igdb_url(trimmed) || is_allowed_hltb_url(trimmed) => trimmed,
        // Memory lane: a platform photo's page on Wikimedia Commons ("Photo
        // credits") and a game's trailer on YouTube.
        _ if is_allowed_commons_file_url(trimmed) || is_allowed_youtube_video_url(trimmed) => {
            trimmed
        }
        _ => return Err("Unsupported external URL.".to_string()),
    };

    open_url(url)
}

/// A link in a message to players (docs/player-messages-plan.md). Any site,
/// so no release is needed for a new one: the app shows the player where a
/// link goes before it calls this for a page that isn't PlayCounter's.
#[tauri::command]
fn open_message_link(window: tauri::Window, url: String) -> Result<(), String> {
    main_window_only(&window)?;
    if !is_allowed_message_link(&url) {
        return Err("Unsupported external URL.".to_string());
    }
    open_url(&url)
}

/// Only a web page: https, a host with a dot, and nothing in front of the
/// host that could pass for another one.
fn is_allowed_message_link(url: &str) -> bool {
    if !is_safe_url_under(url, "https://") || url.contains(['"', '\\']) {
        return false;
    }
    let Ok(parsed) = tauri::Url::parse(url) else {
        return false;
    };
    parsed.scheme() == "https"
        && parsed.host_str().is_some_and(|host| host.contains('.'))
        && parsed.username().is_empty()
        && parsed.password().is_none()
}

/// True only for an `https://www.igdb.com/...` URL safe to hand to the shell.
fn is_allowed_igdb_url(url: &str) -> bool {
    is_safe_url_under(url, "https://www.igdb.com/")
}

/// True only for an `https://howlongtobeat.com/...` URL safe to hand to the
/// shell: a game's HowLongToBeat page, its form for adding a time, or the
/// search.
fn is_allowed_hltb_url(url: &str) -> bool {
    is_safe_url_under(url, "https://howlongtobeat.com/")
}

/// True only for a file page on Wikimedia Commons.
fn is_allowed_commons_file_url(url: &str) -> bool {
    is_safe_url_under(url, "https://commons.wikimedia.org/wiki/File:")
}

/// True only for a video page on YouTube.
fn is_allowed_youtube_video_url(url: &str) -> bool {
    is_safe_url_under(url, "https://www.youtube.com/watch?v=")
}

/// The prefix check settles the host on its own: a URL's authority ends at the
/// first `/` after the scheme, so anything matching the prefix cannot smuggle
/// in userinfo (`user@evil.test`) or a different host. What is left to reject
/// is whitespace and control characters, which have no place in a URL and
/// could otherwise be used to confuse the shell.
fn is_safe_url_under(url: &str, prefix: &str) -> bool {
    url.starts_with(prefix)
        && url.len() <= 2048
        && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// Mirrors the frontend Xbox sign-in URL validation (`providers/xbox.ts`):
/// only the Microsoft consumer OAuth2 authorize endpoint, with no userinfo,
/// explicit port, fragment, whitespace, or control characters.
fn is_allowed_microsoft_signin_url(url: &str) -> bool {
    const PREFIX: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";

    let Some(rest) = url.strip_prefix(PREFIX) else {
        return false;
    };
    if !(rest.is_empty() || rest.starts_with('?')) {
        return false;
    }
    if url.len() > 2048
        || url.contains('#')
        || url.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return false;
    }
    let Ok(parsed) = tauri::Url::parse(url) else {
        return false;
    };
    parsed.scheme() == "https"
        && parsed.host_str() == Some("login.microsoftonline.com")
        && parsed.port().is_none()
        && parsed.username().is_empty()
        && parsed.password().is_none()
        && parsed.path() == "/consumers/oauth2/v2.0/authorize"
        && parsed.fragment().is_none()
}

#[tauri::command]
fn open_microsoft_signin_url(window: tauri::Window, url: String) -> Result<(), String> {
    main_window_only(&window)?;
    let url = url.trim();
    if !is_allowed_microsoft_signin_url(url) {
        return Err("Unsupported Microsoft sign-in URL.".to_string());
    }

    open_url(url)
}
#[tauri::command]
fn open_xbox_app(window: tauri::Window) -> Result<(), String> {
    main_window_only(&window)?;
    #[cfg(target_os = "windows")]
    {
        return open_url("xbox://");
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("The Xbox app is only available on Windows.".to_string())
    }
}

/// Accepts only a local drive-letter Windows `.exe` path, rejecting UNC shares,
/// device prefixes, alternate data streams, control characters, and `..`
/// segments before any filesystem call can trigger outbound SMB/NTLMv2 traffic.
fn validate_local_exe_path(raw: &str) -> Result<PathBuf, String> {
    let path = raw.trim();
    if path.is_empty()
        || path.chars().any(|c| c.is_control())
        || !launch::is_local_drive_windows_path(path)
        || path[2..].contains(':')
        || path.ends_with(['\\', '/'])
        || path.split(['\\', '/']).any(|part| part == "..")
    {
        return Err("Executable path must be a local .exe file.".to_string());
    }
    let file_name = path
        .split(['\\', '/'])
        .rfind(|part| !part.is_empty())
        .unwrap_or_default();
    if file_name.len() <= 4 || !file_name.to_ascii_lowercase().ends_with(".exe") {
        return Err("Executable path must be a local .exe file.".to_string());
    }
    Ok(PathBuf::from(path))
}

fn verify_local_exe_file(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err("Executable not found.".to_string());
    }
    // Re-check canonical target so symlinks, junctions, or mapped network
    // drives cannot redirect reads onto a UNC share or non-.exe file.
    if let Ok(canonical) = fs::canonicalize(path) {
        let canonical_str = canonical.to_string_lossy();
        let stripped = canonical_str
            .strip_prefix(r"\\?\")
            .unwrap_or(canonical_str.as_ref());
        let is_unc = stripped
            .get(..4)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case(r"UNC\"))
            || stripped.starts_with(r"\\");
        if is_unc {
            return Err("Executable path must be a local .exe file.".to_string());
        }
        let canonical_name = canonical
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default();
        if canonical_name.len() <= 4 || !canonical_name.to_ascii_lowercase().ends_with(".exe") {
            return Err("Executable path must be a local .exe file.".to_string());
        }
    }
    path_to_string(path.to_path_buf())
}

#[tauri::command]
async fn get_exe_icon(window: tauri::Window, exe_path: String) -> Result<String, String> {
    main_window_only(&window)?;
    let validated = validate_local_exe_path(&exe_path)?;
    // Icon extraction goes through OS APIs (GDI on Windows); run it off the
    // async runtime so a slow disk cannot stall other commands.
    tauri::async_runtime::spawn_blocking(move || {
        let verified = verify_local_exe_file(&validated)?;
        let png = systemicons::get_icon(&verified, 32)
            .map_err(|error| format!("Icon extraction failed: {error:?}"))?;
        use base64::Engine as _;
        Ok(base64::engine::general_purpose::STANDARD.encode(png))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Product name and publisher of an executable, for Discovered.
#[tauri::command]
async fn get_exe_details(
    window: tauri::Window,
    exe_path: String,
) -> Result<exe_details::ExeDetails, String> {
    main_window_only(&window)?;
    let validated = validate_local_exe_path(&exe_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let verified = verify_local_exe_file(&validated)?;
        Ok(exe_details::read(&verified))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// The tray status line, already worded by the main window in its language.
#[tauri::command]
fn update_tray_now_playing(app: tauri::AppHandle, status: String) -> Result<(), String> {
    set_tray_status(&app, &truncate_tray_text(&status))
}

/// The tray entries in the main window's language.
#[tauri::command]
fn set_tray_labels(app: tauri::AppHandle, open: String, quit: String) -> Result<(), String> {
    let tray_state = app.state::<TrayState>();
    if let Some(item) = tray_state.open_item.lock().unwrap().as_ref() {
        item.set_text(escape_menu_text(&open))
            .map_err(|error| error.to_string())?;
    }
    if let Some(item) = tray_state.quit_item.lock().unwrap().as_ref() {
        item.set_text(escape_menu_text(&quit))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// Adds, renames or removes the tray entry that points at a pending update.
#[tauri::command]
fn set_tray_update(app: tauri::AppHandle, label: Option<String>) -> Result<(), String> {
    let tray_state = app.state::<TrayState>();
    let menu = tray_state.menu.lock().unwrap();
    let Some(menu) = menu.as_ref() else {
        return Ok(());
    };
    let mut update_item = tray_state.update_item.lock().unwrap();
    match (label, update_item.as_ref()) {
        (Some(label), Some(item)) => item
            .set_text(escape_menu_text(&label))
            .map_err(|error| error.to_string()),
        (Some(label), None) => {
            let item = MenuItem::with_id(
                &app,
                "tray_update",
                escape_menu_text(&label),
                true,
                None::<&str>,
            )
            .map_err(|error| error.to_string())?;
            // Above "Open PlayCounter".
            menu.insert(&item, TRAY_UPDATE_POSITION)
                .map_err(|error| error.to_string())?;
            *update_item = Some(item);
            Ok(())
        }
        (None, Some(item)) => {
            menu.remove(item).map_err(|error| error.to_string())?;
            *update_item = None;
            Ok(())
        }
        (None, None) => Ok(()),
    }
}

/// Autostart keeps the window hidden; a found update brings it forward once.
#[tauri::command]
fn show_main_window_for_update(app: tauri::AppHandle) {
    show_main_window(&app);
}

fn configure_macos_test_storage(config: &mut tauri::Config) {
    if config.identifier != "app.playcounter.desktop.test" {
        return;
    }

    // tauri-utils 2.9.2 emits a Vec for a configured dataStoreIdentifier, but
    // WindowConfig requires [u8; 16]. Set the same persistent test-store ID
    // after generate_context! and before Tauri creates any configured windows.
    for window in &mut config.app.windows {
        window.data_store_identifier = Some([
            93, 166, 17, 135, 225, 44, 72, 81, 170, 198, 202, 39, 76, 203, 110, 162,
        ]);
    }
}

pub fn run() {
    let mut context = tauri::generate_context!();
    if cfg!(target_os = "macos") {
        configure_macos_test_storage(context.config_mut());
    }
    library::xbox_login::remember_identifier(&context.config().identifier);

    tauri::Builder::default()
        .manage(TrayState {
            icon: Mutex::new(None),
            menu: Mutex::new(None),
            status_item: Mutex::new(None),
            update_item: Mutex::new(None),
            open_item: Mutex::new(None),
            quit_item: Mutex::new(None),
        })
        .manage(controller::ControllerWatcher::default())
        .manage(emulator_launch::EmulatorLaunchGuard::default())
        .manage(notification_overlay::OverlayState::default())
        .manage(hotkeys::HotkeyState::default())
        .manage(mouse_hotkeys::MouseHotkeys::default())
        .manage(quick_note::QuickNoteState::default())
        .manage(screenshot::commands::ScreenshotState::default())
        .manage(visit::VisitMark::default())
        .manage(live_timer::LiveTimerState::default())
        .manage(library::battlenet_account::AccountState::default())
        .manage(library::epic_account::EpicAccountState::default())
        .manage(library::gog_account::GogAccountState::default())
        .manage(library::playstation_account::PlayStationAccountState::default())
        .manage(library::nintendo_account::NintendoAccountState::default())
        .manage(reset::ResetState::default())
        .manage(StartupWindow {
            autostart: launched_from_autostart(),
            progress: Mutex::new(StartupProgress::default()),
            display_state_restored: AtomicBool::new(false),
        })
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Restore geometry while hidden. Maximizing/fullscreen can
                // reveal a native window too, so defer those until first show.
                // Visibility and decorations always belong to the app.
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION)
                .with_filter(|label| {
                    !label.starts_with("battlenet-sign-in-")
                        && !label.starts_with("epic-sign-in-")
                        && !label.starts_with("gog-sign-in-")
                        && !label.starts_with("playstation-sign-in-")
                        && !label.starts_with("nintendo-sign-in-")
                        && !label.starts_with(notification_overlay::OVERLAY_LABEL_PREFIX)
                        && label != quick_note::LABEL
                        && !label.starts_with(live_timer::LABEL_PREFIX)
                })
                .build(),
        )
        .plugin(
            tauri::plugin::Builder::<Wry>::new("startup-window")
                .on_event(|app, event| {
                    if matches!(event, tauri::RunEvent::Exit)
                        && app.state::<reset::ResetState>().0.load(Ordering::SeqCst)
                    {
                        let _ = reset::clear_window_state(app);
                        return;
                    }
                    if matches!(event, tauri::RunEvent::Exit)
                        && app
                            .state::<StartupWindow>()
                            .display_state_restored
                            .load(Ordering::SeqCst)
                    {
                        // Run after window-state's geometry save. Until first
                        // show, retain its cached maximized/fullscreen values:
                        // quitting from autostart must not replace them with
                        // the temporary hidden window's normal state.
                        let _ = app.save_window_state(
                            StateFlags::SIZE
                                | StateFlags::POSITION
                                | StateFlags::MAXIMIZED
                                | StateFlags::FULLSCREEN,
                        );
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .invoke_handler(tauri::generate_handler![
            main_window_ready,
            main_window_parked,
            fullscreen::set_main_fullscreen,
            hotkeys::set_global_hotkey,
            mouse_hotkeys::set_mouse_hotkey_games,
            install_uuid,
            adopt_install_uuid,
            date_format::system_date_pattern,
            ignored_processes,
            set_user_ignored_process,
            set_user_ignored_processes,
            save_custom_cover,
            save_picked_cover,
            save_picked_banner,
            pick_and_read_json_file,
            pick_and_write_json_file,
            pick_and_write_png_file,
            visit::visit_status,
            visit::visit_park,
            visit::visit_parked_state,
            visit::visit_unpark,
            visit::visit_keep_sign_out,
            visit::visit_kept_sign_out,
            visit::visit_forget_sign_out,
            backup_local_data,
            reset::reset_local_data,
            automatic_backups::default_backup_directory,
            automatic_backups::write_automatic_backup,
            automatic_backups::open_backup_directory,
            open_user_ignored_processes_folder,
            open_external_url,
            open_message_link,
            open_microsoft_signin_url,
            open_xbox_app,
            update_tray_now_playing,
            set_tray_labels,
            set_tray_update,
            show_main_window_for_update,
            install_source::install_source,
            scan_processes,
            privacy_context,
            get_exe_icon,
            get_exe_details,
            launch::launch_executable,
            close_game::close_game_processes,
            focus_game::focus_game_processes,
            launch::reveal_executable,
            launch::verify_launch_paths,
            moved_drives::find_moved_paths,
            library::library_detect_providers,
            library::library_list_accounts,
            library::library_scan,
            library::library_scan_xbox_local,
            library::achievements::steam_read_achievements,
            library::achievements::steam_achievement_catalog,
            library::battlenet_account::library_battlenet_account_games,
            library::battlenet_account::library_battlenet_sign_in,
            library::battlenet_account::library_cancel_battlenet_account,
            library::epic_account::library_epic_account_games,
            library::epic_account::library_epic_sign_in,
            library::epic_account::library_cancel_epic_account,
            library::epic_achievements::epic_read_achievements,
            library::gog_account::library_gog_account_games,
            library::gog_account::library_gog_sign_in,
            library::gog_account::library_cancel_gog_account,
            library::gog_achievements::gog_read_achievements,
            library::playstation_account::library_playstation_account_games,
            library::playstation_account::library_playstation_sign_in,
            library::playstation_account::library_playstation_sign_in_with_code,
            library::playstation_account::library_cancel_playstation_account,
            library::playstation_account::library_playstation_saved_games,
            library::playstation_account::library_playstation_presence,
            library::nintendo_account::library_nintendo_account_games,
            library::nintendo_account::library_nintendo_sign_in,
            library::nintendo_account::library_nintendo_open_sign_in_link,
            library::nintendo_account::library_nintendo_sign_in_with_link,
            library::nintendo_account::library_nintendo_saved_games,
            library::nintendo_account::library_cancel_nintendo_account,
            library::playstation_trophies::playstation_read_trophies,
            account_token::account_token_save,
            account_token::account_token_load,
            account_token::account_token_clear,
            account_token::account_pc_key,
            account_token::account_device_name,
            library::kept_logins::logins_list,
            library::kept_logins::logins_check,
            library::kept_logins::logins_sign_out,
            library::xbox_login::xbox_login_claim_hash,
            library::xbox_login::xbox_login_keep,
            library::xbox_login::xbox_login_sync_start,
            library::library_inspect_executable,
            library::library_launch_app,
            library::library_verify_installs,
            library::library_installed_games,
            library::watch_folders::watch_folder_game_folders,
            library::watch_folders::watch_folder_scan,
            emulator_launch::launch_emulator_content,
            emulator_launch::verify_emulator_content_paths,
            controller::controller_watch_start,
            controller::controller_watch_stop,
            notification_overlay::notification_overlay_monitors,
            notification_overlay::notification_overlay_wait_for_game_window,
            notification_overlay::notification_overlay_show,
            notification_overlay::notification_overlay_hide,
            notification_overlay::notification_overlay_close,
            notification_overlay::notification_overlay_ready,
            notification_overlay::notification_overlay_finished,
            notification_overlay::notification_overlay_activate,
            quick_note::quick_note_open,
            quick_note::quick_note_ready,
            quick_note::quick_note_close,
            quick_note::quick_add_search,
            quick_note::quick_add_pick,
            quick_note::quick_add_reply,
            quick_note::quick_add_fit,
            quick_note::counter_box_action,
            quick_note::counter_box_update,
            quick_note::quick_note_foreground_pid,
            quick_note::screenshot_box_action,
            quick_note::screenshot_box_update,
            screenshot::commands::screenshot_take,
            screenshot::commands::screenshot_list,
            screenshot::commands::screenshot_preview,
            screenshot::commands::screenshot_caption,
            screenshot::commands::screenshot_markup,
            screenshot::commands::screenshot_open,
            screenshot::commands::screenshot_reveal,
            screenshot::commands::screenshot_delete,
            screenshot::commands::screenshot_folder,
            screenshot::commands::screenshot_open_folder,
            media::commands::media_list_all,
            media::commands::media_link_files,
            media::commands::media_link_folder,
            media::commands::media_unlink_file,
            media::commands::media_unlink_folder,
            media::commands::media_hide_file,
            media::commands::media_unhide_game_files,
            media::commands::media_delete,
            media::commands::media_relocate_file,
            media::commands::media_remap_game_key,
            media::commands::media_set_caption,
            media::commands::media_preview,
            media::commands::media_open,
            media::commands::media_reveal,
            media::commands::media_open_folder,
            media::commands::media_classify_paths,
            live_timer::live_timer_show,
            live_timer::live_timer_hide,
            live_timer::live_timer_ready,
            live_timer::live_timer_toggle_pause,
            play_activity::play_activity,
            live_timer::live_timer_fit
        ])
        .setup(|app| {
            setup_tray(app.handle())?;
            library::battlenet_account::clean_up_profile(app.handle());
            // media_list_all grants access on its blocking worker before
            // exposing any files. Never wait here for disconnected drives.
            // The loader (including its startup-error/retry state) and the app
            // call main_window_ready after painting. A timer must not bypass
            // that handshake: a slow WebView would expose an empty, immovable
            // frameless window before its drag region exists.
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != notification_overlay::MAIN_LABEL {
                return;
            }
            // Restore button, title-bar double-click, Win+Down, leaving
            // fullscreen: a normal window must fit on its screen.
            if let tauri::WindowEvent::Resized(_) = event {
                window_fit::keep_on_screen(window);
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                if let Some(window) = window.app_handle().get_webview_window(window.label()) {
                    set_main_window_in_tray(&window, true);
                }
            }
        })
        .run(context)
        .expect("error while running PlayCounter");
}

fn launched_from_autostart() -> bool {
    std::env::args().any(|arg| arg == "--autostart")
}

fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let title_item = MenuItem::with_id(app, "tray_title", "PlayCounter", false, None::<&str>)?;
    let status_item = MenuItem::with_id(app, "tray_status", TRAY_STATUS_IDLE, false, None::<&str>)?;
    let open_item = MenuItem::with_id(app, "tray_open", "Open PlayCounter", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit PlayCounter", true, None::<&str>)?;
    let header_separator = PredefinedMenuItem::separator(app)?;
    let action_separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &title_item,
            &header_separator,
            &status_item,
            &action_separator,
            &open_item,
            &quit_item,
        ],
    )?;
    let tray = TrayIconBuilder::with_id("main")
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip(TRAY_STATUS_IDLE)
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray_open" => show_main_window(app),
            "tray_update" => {
                use tauri::Emitter;

                show_main_window(app);
                // A quiet update has no card; the page opens Settings → About.
                let _ = app.emit("playcounter:tray-update", ());
            }
            "tray_quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    let tray_state = app.state::<TrayState>();
    *tray_state.status_item.lock().unwrap() = Some(status_item);
    *tray_state.open_item.lock().unwrap() = Some(open_item);
    *tray_state.quit_item.lock().unwrap() = Some(quit_item);
    *tray_state.menu.lock().unwrap() = Some(menu);
    *tray_state.icon.lock().unwrap() = Some(tray);
    Ok(())
}

fn show_main_window(app: &tauri::AppHandle) {
    let startup = app.state::<StartupWindow>();
    {
        let mut progress = startup.progress.lock().unwrap();
        if !progress.painted {
            progress.open_requested = true;
            return;
        }
        progress.revealed = true;
    }
    if let Some(window) = app.get_webview_window("main") {
        if !startup.display_state_restored.swap(true, Ordering::SeqCst) {
            let _ = window.restore_state(StateFlags::MAXIMIZED | StateFlags::FULLSCREEN);
        }
        set_main_window_in_tray(&window, false);
        let _ = window.unminimize();
        let _ = window.show();
        // A saved normal size can be the whole screen.
        window_fit::keep_on_screen(&window.as_ref().window());
        let _ = window.set_focus();
    }
}

/// Tells the page whether the main window sits in the tray, so it can stop
/// rendering its views there, and sets WebView2's memory target to match.
fn set_main_window_in_tray(window: &tauri::WebviewWindow, in_tray: bool) {
    use tauri::Emitter;

    let _ = window.emit_to(
        window.label(),
        "playcounter:main-window-in-tray",
        in_tray,
    );
    set_webview_visible(window, !in_tray);
    set_webview_memory_low(window, in_tray);
}

/// Hiding the window alone leaves the page thinking it is on screen: it keeps
/// rendering and its visibilityState stays "visible". Tell WebView2 as well.
#[cfg(windows)]
fn set_webview_visible(window: &tauri::WebviewWindow, visible: bool) {
    let _ = window.with_webview(move |platform| unsafe {
        let _ = platform.controller().SetIsVisible(visible);
    });
}

#[cfg(not(windows))]
fn set_webview_visible(_window: &tauri::WebviewWindow, _visible: bool) {}

/// While the window sits in the tray, ask WebView2 to shrink its processes.
/// Scripts keep running, so the tracker is unaffected. WebView2 never switches
/// back by itself: every reveal has to set it to normal again.
#[cfg(windows)]
fn set_webview_memory_low(window: &tauri::WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    let _ = window.with_webview(move |platform| unsafe {
        // Best effort: older WebView2 runtimes lack the interface.
        if let Ok(webview) = platform
            .controller()
            .CoreWebView2()
            .and_then(|webview| webview.cast::<ICoreWebView2_19>())
        {
            let _ = webview.SetMemoryUsageTargetLevel(level);
        }
    });
}

#[cfg(not(windows))]
fn set_webview_memory_low(_window: &tauri::WebviewWindow, _low: bool) {}

fn set_tray_status(app: &tauri::AppHandle, status: &str) -> Result<(), String> {
    let tray_state = app.state::<TrayState>();

    if let Some(status_item) = tray_state.status_item.lock().unwrap().as_ref() {
        status_item
            .set_text(escape_menu_text(status))
            .map_err(|error| error.to_string())?;
    }

    if let Some(icon) = tray_state.icon.lock().unwrap().as_ref() {
        icon.set_tooltip(Some(status))
            .map_err(|error| error.to_string())?;
    }

    Ok(())
}

fn truncate_tray_text(text: &str) -> String {
    const MAX_CHARS: usize = 96;
    if text.chars().count() <= MAX_CHARS {
        return text.to_string();
    }

    let mut truncated = text.chars().take(MAX_CHARS - 3).collect::<String>();
    truncated.push_str("...");
    truncated
}

fn escape_menu_text(text: &str) -> String {
    text.replace('&', "&&")
}

/// The file extension for an image, only when the bytes really are that
/// PNG, JPG or WebP.
fn normalize_cover_extension(extension: &str, bytes: &[u8]) -> Option<&'static str> {
    let requested = extension
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase();

    match requested.as_str() {
        "jpg" | "jpeg" if is_jpeg(bytes) => Some("jpg"),
        "png" if is_png(bytes) => Some("png"),
        "webp" if is_webp(bytes) => Some("webp"),
        _ => None,
    }
}

fn is_png(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A])
}

fn is_jpeg(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0xFF, 0xD8, 0xFF])
}

fn is_webp(bytes: &[u8]) -> bool {
    bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP"
}

fn path_to_string(path: PathBuf) -> Result<String, String> {
    path.into_os_string()
        .into_string()
        .map_err(|_| "Cover path is not valid UTF-8.".to_string())
}

fn open_folder(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("explorer.exe");
        command.arg(path);
        command
    };

    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(path);
        command
    };

    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(path);
        command
    };

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    return Err("Opening folders is not supported on this platform.".to_string());

    command.spawn().map_err(|error| error.to_string())?;
    Ok(())
}

fn open_url(url: &str) -> Result<(), String> {
    shell_open::open_url(url)
}

#[cfg(test)]
mod picked_file_tests {
    use super::{
        ensure_file_ending, is_main_window_label, json_to_open, json_to_save, png_to_save,
        read_picked_json_file, sanitize_default_file_name, write_picked_json_file,
        write_picked_png_file,
    };
    use std::fs;
    use std::path::{Path, PathBuf};

    const PNG: [u8; 12] = [
        0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D,
    ];
    /// The start of a Windows program.
    const PROGRAM: &[u8] = b"MZ\x90\x00\x03\x00\x00\x00";
    const STARTUP: &str =
        r"C:\Users\Phil\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup";

    #[test]
    fn only_the_main_window_reads_and_writes_picked_files() {
        assert!(is_main_window_label(
            crate::notification_overlay::MAIN_LABEL
        ));
        for label in [
            crate::quick_note::LABEL.to_string(),
            format!("{}0", crate::notification_overlay::OVERLAY_LABEL_PREFIX),
            format!("{}0", crate::live_timer::LABEL_PREFIX),
            String::new(),
        ] {
            assert!(!is_main_window_label(&label), "{label}");
        }
    }

    #[test]
    fn saves_the_player_card_where_the_save_window_says() {
        for path in [
            r"C:\Users\Phil\Pictures\Phil - PlayCounter.png",
            r"D:\Cards\Phil The Best - PlayCounter.PNG",
        ] {
            assert_eq!(png_to_save(Path::new(path), &PNG), Ok(()), "{path}");
        }
    }

    #[test]
    fn writes_no_picture_under_a_name_that_is_not_a_png() {
        for name in [
            "update.exe",
            "card.png.exe",
            "card.png.cmd",
            "card.jpg",
            "card",
            "card.png.",
            "png",
        ] {
            let path = format!(r"{STARTUP}\{name}");
            assert!(png_to_save(Path::new(&path), &PNG).is_err(), "{path}");
        }
    }

    // On Windows `run.cmd:card.png` is a second stream of `run.cmd`: writing
    // it makes that file.
    #[cfg(windows)]
    #[test]
    fn writes_into_no_second_stream_of_another_file() {
        let path = format!(r"{STARTUP}\run.cmd:card.png");
        assert!(png_to_save(Path::new(&path), &PNG).is_err());
        let path = format!(r"{STARTUP}\run.cmd:backup.json");
        assert!(json_to_save(Path::new(&path)).is_err());
    }

    #[test]
    fn writes_nothing_but_a_png_as_a_picture() {
        let path = Path::new(r"C:\Users\Phil\Pictures\Phil - PlayCounter.png");
        assert!(png_to_save(path, PROGRAM).is_err());
        assert!(png_to_save(path, &[]).is_err());
        assert!(png_to_save(path, b"\xff\xd8\xff\xe0 a JPEG").is_err());
        assert!(png_to_save(path, &PNG[..4]).is_err());
    }

    #[test]
    fn saves_a_backup_and_the_accounts_data_as_json() {
        for path in [
            r"C:\Users\Phil\Documents\playcounter-backup-2026-12-05.json",
            r"D:\Backups\playcounter-account-2026-12-05.JSON",
        ] {
            assert_eq!(json_to_save(Path::new(path)), Ok(()), "{path}");
        }
    }

    #[test]
    fn writes_no_text_file_under_a_name_that_is_not_json() {
        for name in [
            "run.cmd",
            "run.bat",
            "run.ps1",
            "run.vbs",
            "backup.json.cmd",
            "backup",
            "backup.json.",
        ] {
            let path = format!(r"{STARTUP}\{name}");
            assert!(json_to_save(Path::new(&path)).is_err(), "{path}");
            assert!(json_to_open(Path::new(&path)).is_err(), "{path}");
        }
    }

    #[test]
    fn reads_only_json_files_and_appends_endings_on_save() {
        let dir = std::env::temp_dir().join(format!("playcounter-picked-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let secret = dir.join("secret.txt");
        fs::write(&secret, "not a backup").unwrap();
        assert!(read_picked_json_file(&secret).is_err());

        let written_json = write_picked_json_file(dir.join("backup"), r#"{"ok":true}"#).unwrap();
        assert_eq!(PathBuf::from(&written_json), dir.join("backup.json"));
        assert_eq!(
            read_picked_json_file(Path::new(&written_json)).unwrap(),
            r#"{"ok":true}"#
        );

        let written_png = write_picked_png_file(dir.join("card"), &PNG).unwrap();
        assert_eq!(PathBuf::from(&written_png), dir.join("card.png"));
        assert_eq!(fs::read(&written_png).unwrap(), PNG);

        assert_eq!(
            ensure_file_ending(PathBuf::from("a.JSON"), "json"),
            PathBuf::from("a.JSON")
        );
        assert_eq!(
            ensure_file_ending(PathBuf::from("a.txt"), "json"),
            PathBuf::from("a.txt.json")
        );

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sanitizes_default_save_file_names() {
        assert_eq!(
            sanitize_default_file_name(r"..\..\Windows\evil.exe", "backup", "json"),
            "evil.exe.json"
        );
        assert_eq!(
            sanitize_default_file_name("../../../etc/passwd", "backup", "json"),
            "passwd.json"
        );
        assert_eq!(
            sanitize_default_file_name("run.cmd:card.png", "PlayCounter", "png"),
            "run.cmdcard.png"
        );
        assert_eq!(
            sanitize_default_file_name("..", "backup", "json"),
            "backup.json"
        );
        assert_eq!(
            sanitize_default_file_name("playcounter-backup-2026-12-09.json", "backup", "json"),
            "playcounter-backup-2026-12-09.json"
        );
    }
}

#[cfg(test)]
mod csp_policy_tests {
    fn assert_strict_csp(csp: &str, label: &str) {
        let directives: std::collections::HashMap<&str, &str> = csp
            .split(';')
            .filter_map(|part| {
                let trimmed = part.trim();
                if trimmed.is_empty() {
                    return None;
                }
                let mut split = trimmed.splitn(2, char::is_whitespace);
                let name = split.next()?.trim();
                let value = split.next().unwrap_or("").trim();
                Some((name, value))
            })
            .collect();

        assert_eq!(directives.get("default-src"), Some(&"'self'"), "{label}");
        assert_eq!(directives.get("script-src"), Some(&"'self'"), "{label}");
        assert_eq!(directives.get("object-src"), Some(&"'none'"), "{label}");
        assert_eq!(directives.get("base-uri"), Some(&"'none'"), "{label}");
        assert_eq!(directives.get("frame-ancestors"), Some(&"'none'"), "{label}");
        let script_src = directives["script-src"];
        assert!(!script_src.contains("unsafe-inline"), "{label}");
        assert!(!script_src.contains("unsafe-eval"), "{label}");
        let connect_src = directives.get("connect-src").copied().unwrap_or("");
        assert!(connect_src.contains("ipc:"), "{label}");
        assert!(connect_src.contains("http://ipc.localhost"), "{label}");
        assert!(!connect_src.contains("localhost:3003"), "{label}");
        assert!(!connect_src.contains("127.0.0.1"), "{label}");
    }

    #[test]
    fn production_and_test_configs_enable_strict_csp() {
        let prod: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let prod_csp = prod["app"]["security"]["csp"]
            .as_str()
            .expect("tauri.conf.json must set a non-null CSP string");
        assert_strict_csp(prod_csp, "tauri.conf.json");
        assert!(prod_csp.contains("https://api.playcounter.app"));
        assert!(!prod_csp.contains("azurewebsites.net"));

        let dev_csp = prod["app"]["security"]["devCsp"]
            .as_str()
            .expect("tauri.conf.json must set devCsp for local dev");
        assert!(dev_csp.contains("http://localhost:3003"));

        let test: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.test.conf.json")).unwrap();
        let test_csp = test["app"]["security"]["csp"]
            .as_str()
            .expect("tauri.test.conf.json must set a non-null CSP string");
        assert_strict_csp(test_csp, "tauri.test.conf.json");
        assert!(test_csp.contains("https://app-playcounter-api-test.azurewebsites.net"));
    }

    #[test]
    fn desktop_html_entrypoints_have_no_inline_scripts_or_styles() {
        for (name, html) in [
            ("index.html", include_str!("../../index.html")),
            ("overlay.html", include_str!("../../overlay.html")),
            ("quick-note.html", include_str!("../../quick-note.html")),
            ("live-timer.html", include_str!("../../live-timer.html")),
        ] {
            let lower = html.to_ascii_lowercase();
            assert!(
                !lower.contains("<style"),
                "{name} must not contain inline <style> tags (hashes disable style-src unsafe-inline)"
            );
            let mut rest = lower.as_str();
            while let Some(idx) = rest.find("<script") {
                let after = &rest[idx..];
                let tag_end = after.find('>').expect("unclosed <script tag");
                let tag = &after[..=tag_end];
                assert!(
                    tag.contains("src="),
                    "{name} contains an inline <script> without src=: {tag}"
                );
                rest = &after[tag_end + 1..];
            }
        }
    }
}

#[cfg(test)]
mod banner_tests {
    use super::write_banner;
    use std::fs;
    use std::path::PathBuf;

    const PNG: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

    fn covers_dir() -> PathBuf {
        std::env::temp_dir()
            .join(format!("playcounter-banner-{}", uuid::Uuid::new_v4()))
            .join("covers")
    }

    // Discord report, 2026-11-10: a game IGDB does not know had no way to a
    // banner. Its own Custom game cover sits in the same folder.
    #[test]
    fn saves_a_custom_games_banner_next_to_its_cover_without_touching_it() {
        let dir = covers_dir();
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("-12.png"), "own cover").unwrap();

        let path = write_banner(&dir, "custom:-12", "png", PNG.to_vec()).unwrap();

        assert_eq!(PathBuf::from(&path), dir.join("banner-custom--12.png"));
        assert_eq!(fs::read(&path).unwrap(), PNG);
        assert_eq!(
            fs::read_to_string(dir.join("-12.png")).unwrap(),
            "own cover"
        );
        fs::remove_dir_all(dir.parent().unwrap()).unwrap();
    }

    #[test]
    fn creates_the_covers_folder_on_a_first_upload() {
        let dir = covers_dir();
        let jpeg = vec![0xFF, 0xD8, 0xFF, 0xE0];

        let path = write_banner(&dir, "igdb:1942", "jpeg", jpeg).unwrap();

        assert_eq!(PathBuf::from(&path), dir.join("banner-igdb-1942.jpg"));
        fs::remove_dir_all(dir.parent().unwrap()).unwrap();
    }

    #[test]
    fn refuses_with_banner_messages() {
        let dir = covers_dir();
        assert_eq!(
            write_banner(&dir, "custom:-12", "gif", b"GIF89a".to_vec()),
            Err("Banner image must be a PNG, JPG, or WebP file.".to_string())
        );
        // A PNG renamed to .jpg is not a JPG.
        assert_eq!(
            write_banner(&dir, "custom:-12", "jpg", PNG.to_vec()),
            Err("Banner image must be a PNG, JPG, or WebP file.".to_string())
        );
        assert_eq!(
            write_banner(&dir, "custom:-12", "png", Vec::new()),
            Err("Banner image is empty.".to_string())
        );
        let mut too_large = PNG.to_vec();
        too_large.resize(8 * 1024 * 1024 + 1, 0);
        assert_eq!(
            write_banner(&dir, "custom:-12", "png", too_large),
            Err("Banner image must be 8 MB or smaller.".to_string())
        );
        assert!(!dir.exists());
    }
}

#[cfg(test)]
mod tests {
    use super::{
        is_allowed_commons_file_url, is_allowed_hltb_url, is_allowed_igdb_url,
        is_allowed_message_link, is_allowed_microsoft_signin_url, is_allowed_youtube_video_url,
        validate_local_exe_path,
    };

    #[test]
    fn accepts_local_drive_exe_paths_for_icon_and_details() {
        for path in [
            r"C:\Apps\Discord.exe",
            r"D:/Games/Hollow Knight/hollow_knight.EXE",
            r"c:\Program Files (x86)\Steam\steam.exe",
            r"  C:\Tools\app.exe  ",
        ] {
            assert!(
                validate_local_exe_path(path).is_ok(),
                "should accept local exe path {path:?}"
            );
        }
    }

    #[test]
    fn rejects_unc_traversal_and_non_exe_paths_for_icon_and_details() {
        for path in [
            r"\\attacker\share\x.exe",
            r"//attacker/share/x.exe",
            r"\\?\UNC\attacker\share\x.exe",
            r"\\?\C:\Apps\x.exe",
            r"\\.\pipe\x.exe",
            r"C:\Apps\..\Windows\notepad.exe",
            r"C:/Apps/../Windows/notepad.exe",
            r"x.exe",
            r".\x.exe",
            r"C:x.exe",
            r"C:\Apps\notes.txt:x.exe",
            r"C:\Apps\.exe",
            r"C:\Apps\x.exe\",
            r"C:\Apps\x.exe/",
            r"C:\Apps\x.exe.",
            r"C:\Apps\readme.txt",
            "C:\\Apps\\x.exe\0.txt",
            "C:\\Apps\\x\n.exe",
            "",
            "   ",
        ] {
            assert!(
                validate_local_exe_path(path).is_err(),
                "should reject exe path {path:?}"
            );
        }
    }

    #[test]
    fn accepts_a_commons_file_page_and_a_youtube_video() {
        assert!(is_allowed_commons_file_url(
            "https://commons.wikimedia.org/wiki/File:Xbox_Series_S_with_controller_(transparent_background).png"
        ));
        assert!(is_allowed_youtube_video_url(
            "https://www.youtube.com/watch?v=mC_u9ZwlIUc"
        ));
    }

    #[test]
    fn rejects_other_commons_and_youtube_pages() {
        for url in [
            "https://commons.wikimedia.org/wiki/Main_Page",
            "http://commons.wikimedia.org/wiki/File:a.png",
            "https://commons.wikimedia.org.evil.test/wiki/File:a.png",
            "https://commons.wikimedia.org/wiki/File:a b.png",
        ] {
            assert!(!is_allowed_commons_file_url(url), "should reject {url}");
        }
        for url in [
            "https://www.youtube.com/@channel",
            "https://www.youtube.com.evil.test/watch?v=x",
            "https://youtube.com/watch?v=x",
            "https://www.youtube.com/watch?v=a
b",
        ] {
            assert!(!is_allowed_youtube_video_url(url), "should reject {url}");
        }
    }

    #[test]
    fn a_message_link_is_a_plain_web_page() {
        for url in [
            "https://ko-fi.com/playcounter",
            "https://www.youtube.com/watch?v=abc&t=10",
            "https://playcounter.app/tierlists#top",
        ] {
            assert!(is_allowed_message_link(url), "should accept {url}");
        }
        for url in [
            "",
            "http://playcounter.app/",
            "file:///C:/Windows/System32/calc.exe",
            "steam://run/1",
            "javascript:alert(1)",
            "https://playcounter.app@evil.test/",
            "https://user:pass@evil.test/",
            "https://localhost/",
            "https:///",
            "https://evil.test/a b",
            "https://evil.test/a\nb",
            "https://evil.test/\"calc",
            " https://evil.test/",
        ] {
            assert!(!is_allowed_message_link(url), "should reject {url}");
        }
    }

    #[test]
    fn accepts_howlongtobeat_game_and_search_urls() {
        assert!(is_allowed_hltb_url("https://howlongtobeat.com/game/68151"));
        assert!(is_allowed_hltb_url(
            "https://howlongtobeat.com/submit/game/23050"
        ));
        assert!(is_allowed_hltb_url(
            "https://howlongtobeat.com/?q=Hollow%20Knight"
        ));
    }

    #[test]
    fn rejects_urls_that_only_look_like_howlongtobeat() {
        for url in [
            "http://howlongtobeat.com/game/68151",
            "https://howlongtobeat.com.evil.test/game/68151",
            "https://howlongtobeat.com@evil.test/game/68151",
            "https://evil.test/?u=https://howlongtobeat.com/",
            "https://howlongtobeat.com/game/a b",
            "https://howlongtobeat.com/game/a\nb",
            "",
        ] {
            assert!(!is_allowed_hltb_url(url), "should reject {url}");
        }
    }

    #[test]
    fn accepts_igdb_game_and_search_urls() {
        assert!(is_allowed_igdb_url(
            "https://www.igdb.com/games/the-witcher-3-wild-hunt"
        ));
        assert!(is_allowed_igdb_url(
            "https://www.igdb.com/search?type=1&q=Half-Life%202"
        ));
    }

    #[test]
    fn rejects_other_hosts_and_schemes() {
        for url in [
            "https://igdb.com/games/doom",
            "http://www.igdb.com/games/doom",
            "https://www.igdb.com.evil.test/games/doom",
            "https://evil.test/https://www.igdb.com/",
            "file:///C:/Windows/System32/cmd.exe",
            "javascript:alert(1)",
            "",
        ] {
            assert!(!is_allowed_igdb_url(url), "should reject {url}");
        }
    }

    #[test]
    fn rejects_whitespace_and_control_characters() {
        assert!(!is_allowed_igdb_url("https://www.igdb.com/games/a b"));
        assert!(!is_allowed_igdb_url("https://www.igdb.com/games/a\nb"));
        assert!(!is_allowed_igdb_url("https://www.igdb.com/games/a\0b"));
    }

    #[test]
    fn rejects_an_absurdly_long_url() {
        let long = format!("https://www.igdb.com/search?q={}", "a".repeat(4096));
        assert!(!is_allowed_igdb_url(&long));
    }

    #[test]
    fn accepts_microsoft_consumer_oauth_authorize_urls() {
        assert!(is_allowed_microsoft_signin_url(
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize"
        ));
        assert!(is_allowed_microsoft_signin_url(
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?client_id=abc&response_type=code&state=123"
        ));
    }

    #[test]
    fn rejects_unsafe_or_non_authorize_microsoft_signin_urls() {
        let too_long = format!(
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state={}",
            "a".repeat(2048)
        );
        for url in [
            "https://login.microsoftonline.com/",
            "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize/extra",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/x/../authorize",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize#frag",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=1#frag",
            "http://login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com:443/consumers/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com.evil.test/consumers/oauth2/v2.0/authorize",
            "https://user@login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
            "https://user:pass@login.microsoftonline.com/consumers/oauth2/v2.0/authorize",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=a b",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=a\nb",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=a\rb",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=a\tb",
            "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize?state=a\0b",
            "",
            &too_long,
        ] {
            assert!(
                !is_allowed_microsoft_signin_url(url),
                "should reject Microsoft sign-in URL {url:?}"
            );
        }
    }
}

#[cfg(test)]
mod command_acl_tests {
    use serde::Deserialize;
    use std::collections::BTreeSet;
    use tauri::ipc::Origin;

    const LIVE_TIMER_COMMANDS: &[&str] = &[
        "live_timer_ready",
        "live_timer_fit",
        "live_timer_toggle_pause",
    ];
    const NOTIFICATION_OVERLAY_COMMANDS: &[&str] = &[
        "notification_overlay_ready",
        "notification_overlay_finished",
        "notification_overlay_activate",
    ];
    const QUICK_NOTE_COMMANDS: &[&str] = &[
        "quick_note_ready",
        "quick_note_close",
        "quick_add_search",
        "quick_add_pick",
        "quick_add_fit",
        "counter_box_action",
        "screenshot_box_action",
    ];

    fn registered_handler_commands() -> BTreeSet<String> {
        let source = include_str!("lib.rs");
        let start = source
            .find("tauri::generate_handler![")
            .expect("generate_handler! must exist in lib.rs")
            + "tauri::generate_handler![".len();
        let rest = &source[start..];
        let end = rest.find("])").expect("generate_handler! must end with ])");
        let mut commands = BTreeSet::new();
        for raw in rest[..end].split(',') {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let name = trimmed.rsplit("::").next().unwrap().trim();
            assert!(
                commands.insert(name.to_string()),
                "duplicate command in generate_handler!: {name}"
            );
        }
        assert!(
            !commands.is_empty(),
            "failed to parse commands from generate_handler!"
        );
        commands
    }

    #[derive(Deserialize)]
    struct AppCommandsToml {
        permission: Vec<PermissionEntry>,
    }

    #[derive(Deserialize)]
    struct PermissionEntry {
        identifier: String,
        commands: PermissionCommands,
    }

    #[derive(Deserialize)]
    struct PermissionCommands {
        allow: Vec<String>,
    }

    #[test]
    fn every_registered_command_is_mapped_and_isolated_by_window_acl() {
        let registered = registered_handler_commands();
        let live_timer: BTreeSet<&str> = LIVE_TIMER_COMMANDS.iter().copied().collect();
        let overlay: BTreeSet<&str> = NOTIFICATION_OVERLAY_COMMANDS.iter().copied().collect();
        let quick_note: BTreeSet<&str> = QUICK_NOTE_COMMANDS.iter().copied().collect();

        // Check permissions/app-commands.toml has exact parity with generate_handler!.
        let parsed: AppCommandsToml =
            toml::from_str(include_str!("../permissions/app-commands.toml"))
                .expect("permissions/app-commands.toml must be valid TOML");
        let mut manifest_commands = BTreeSet::new();
        for entry in &parsed.permission {
            for cmd in &entry.commands.allow {
                assert!(
                    manifest_commands.insert(cmd.clone()),
                    "command `{cmd}` listed more than once in permissions/app-commands.toml (permission `{}`)",
                    entry.identifier
                );
            }
        }
        let missing_from_manifest: Vec<_> = registered.difference(&manifest_commands).collect();
        let stale_in_manifest: Vec<_> = manifest_commands.difference(&registered).collect();
        assert!(
            missing_from_manifest.is_empty(),
            "commands registered in generate_handler! but missing from permissions/app-commands.toml: {missing_from_manifest:?}"
        );
        assert!(
            stale_in_manifest.is_empty(),
            "commands in permissions/app-commands.toml not registered in generate_handler!: {stale_in_manifest:?}"
        );

        // Verify the compiled Tauri RuntimeAuthority enforces exact per-window isolation.
        let mut context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let authority = context.runtime_authority_mut();
        let local = Origin::Local;
        let remote = Origin::Remote {
            url: tauri::Url::parse("https://evil.test/").unwrap(),
        };

        let live_timer_window = format!("{}0", crate::live_timer::LABEL_PREFIX);
        let overlay_window = format!("{}0", crate::notification_overlay::OVERLAY_LABEL_PREFIX);
        let quick_note_window = crate::quick_note::LABEL;
        let main_window = crate::notification_overlay::MAIN_LABEL;

        for cmd in &registered {
            let cmd = cmd.as_str();
            let in_live_timer = live_timer.contains(cmd);
            let in_overlay = overlay.contains(cmd);
            let in_quick_note = quick_note.contains(cmd);
            let in_main = !in_live_timer && !in_overlay && !in_quick_note;

            assert_eq!(
                authority
                    .resolve_access(cmd, main_window, main_window, &local)
                    .is_some(),
                in_main,
                "unexpected main window ACL decision for `{cmd}`"
            );
            assert_eq!(
                authority
                    .resolve_access(cmd, &live_timer_window, &live_timer_window, &local)
                    .is_some(),
                in_live_timer,
                "unexpected live-timer window ACL decision for `{cmd}`"
            );
            assert_eq!(
                authority
                    .resolve_access(cmd, &overlay_window, &overlay_window, &local)
                    .is_some(),
                in_overlay,
                "unexpected notification-overlay window ACL decision for `{cmd}`"
            );
            assert_eq!(
                authority
                    .resolve_access(cmd, quick_note_window, quick_note_window, &local)
                    .is_some(),
                in_quick_note,
                "unexpected quick-note window ACL decision for `{cmd}`"
            );

            // External sign-in and unknown windows may never invoke any app command.
            for untrusted in [
                "battlenet-sign-in-0",
                "epic-sign-in-0",
                "gog-sign-in-0",
                "playstation-sign-in-0",
                "nintendo-sign-in-0",
                "unknown-window",
                "",
            ] {
                assert!(
                    authority
                        .resolve_access(cmd, untrusted, untrusted, &local)
                        .is_none(),
                    "untrusted window `{untrusted}` must not be allowed `{cmd}`"
                );
            }

            // Remote origins must never invoke any app command, even on the main window.
            assert!(
                authority
                    .resolve_access(cmd, main_window, main_window, &remote)
                    .is_none(),
                "remote origin must not be allowed `{cmd}`"
            );
        }

        // Deny-by-default check: an unlisted command is rejected everywhere.
        for window in [
            main_window,
            live_timer_window.as_str(),
            overlay_window.as_str(),
            quick_note_window,
        ] {
            assert!(
                authority
                    .resolve_access("unlisted_command_must_be_denied", window, window, &local)
                    .is_none(),
                "unlisted command must be denied on `{window}`"
            );
        }
    }
}
