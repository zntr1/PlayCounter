//! Tauri commands for user-linked game media: list, link files/folders,
//! unlink, relocate, remap game key, caption, preview, open, reveal.

use super::{
    files::{
        clean_path_text, media_kind, normalize_path_key, preview_name, scan_folder_media,
        GameMediaStore, LinkedFolder, MediaKind, MAX_FOLDER_ITEMS,
    },
    meta::{read_properties_batch, save_media_preview, MediaProperties},
};
use crate::screenshot::caption::clean_caption;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::UNIX_EPOCH,
};
use tauri::Manager;

pub const STORE_FILE: &str = "game-media.json";
pub const PREVIEWS_DIR: &str = "media-previews";
const META_INDEX_FILE: &str = "index.json";
const PREVIEW_WIDTH: u32 = 480;
const PREVIEW_QUALITY: f32 = 0.82;

static STORE_LOCK: Mutex<()> = Mutex::new(());
static META_CACHE_LOCK: Mutex<()> = Mutex::new(());

type MetaCache = HashMap<String, MediaProperties>;

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LinkedMediaFile {
    pub game_key: String,
    pub path: String,
    pub name: String,
    pub kind: MediaKind,
    pub source: &'static str,
    pub source_folder: String,
    pub bytes: u64,
    pub modified_ms: i64,
    pub encoded_ms: Option<i64>,
    pub duration_seconds: Option<f64>,
    pub preview_path: Option<String>,
    pub caption: Option<String>,
    pub missing: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub files: Vec<LinkedMediaFile>,
    pub folders_by_game: HashMap<String, Vec<LinkedFolder>>,
    pub hidden_counts_by_game: HashMap<String, usize>,
}

fn main_only(window: &tauri::Window) -> Result<(), String> {
    crate::main_window_only(window)?;
    crate::visit::owner_only(window.app_handle())
}

fn text(error: impl ToString) -> String {
    error.to_string()
}

fn store_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|data| data.join(STORE_FILE))
        .map_err(text)
}

fn previews_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|data| data.join(PREVIEWS_DIR))
        .map_err(text)
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn modified_ms(metadata: &fs::Metadata) -> i64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|age| age.as_millis() as i64)
        .unwrap_or(0)
}

fn file_name_text(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn parent_folder_text(path: &Path) -> String {
    path.parent().map(clean_path_text).unwrap_or_default()
}

fn load_meta_cache(previews: &Path) -> MetaCache {
    fs::read(previews.join(META_INDEX_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_meta_cache(previews: &Path, cache: &MetaCache) {
    let Ok(json) = serde_json::to_vec(cache) else {
        return;
    };
    let temp = previews.join(format!("{META_INDEX_FILE}.tmp"));
    if fs::create_dir_all(previews).is_ok() && fs::write(&temp, json).is_ok() {
        let _ = fs::rename(&temp, previews.join(META_INDEX_FILE));
    }
}

/// Grants Tauri's asset protocol read access for all saved linked files and
/// linked folders so `<video>` and `<img>` elements can load them directly.
pub fn authorize_store_paths(app: &tauri::AppHandle, store: &GameMediaStore) {
    let mut grants = MEDIA_GRANTS.lock().unwrap_or_else(|e| e.into_inner());
    if crate::visit::owner_only(app).is_err() {
        return;
    }
    let scope = app.asset_protocol_scope();
    for path in store.files_by_game.values().flatten() {
        let p = Path::new(path);
        if p.is_file() && scope.allow_file(p).is_ok() {
            grants.insert((p.to_owned(), None));
        }
    }
    for folder in store.folders_by_game.values().flatten() {
        let p = Path::new(&folder.path);
        if p.is_dir() && scope.allow_directory(p, folder.recursive).is_ok() {
            grants.insert((p.to_owned(), Some(folder.recursive)));
        }
    }
}

// Tauri keeps grants even for links since removed or relocated. Remember
// every grant in this process, including the precise recursion flag.
type MediaGrants = HashSet<(PathBuf, Option<bool>)>;
static MEDIA_GRANTS: std::sync::LazyLock<Mutex<MediaGrants>> =
    std::sync::LazyLock::new(|| Mutex::new(HashSet::new()));

pub(crate) fn block_visit_assets(app: &tauri::AppHandle) -> Result<(), String> {
    let grants = MEDIA_GRANTS.lock().unwrap_or_else(|e| e.into_inner());
    let scope = app.asset_protocol_scope();
    let data = app.path().app_data_dir().map_err(text)?;
    for folder in [data.join(PREVIEWS_DIR), data.join("screenshot-previews")] {
        scope.forbid_directory(folder, true).map_err(text)?;
    }
    if let Ok(pictures) = app.path().picture_dir() {
        scope.forbid_directory(pictures.join("PlayCounter"), true).map_err(text)?;
    }
    for (path, directory) in grants.iter() {
        match directory {
            Some(recursive) => scope.forbid_directory(path, *recursive),
            None => scope.forbid_file(path),
        }
        .map_err(text)?;
    }
    Ok(())
}

// Bound decoding across both native thumbnail commands. Acquire before
// dispatching so a backlog never occupies the blocking thread pool.
pub(crate) static PREVIEW_WORKERS: tokio::sync::Semaphore =
    tokio::sync::Semaphore::const_new(3);

fn build_snapshot(store: &GameMediaStore, previews: &Path) -> MediaSnapshot {
    let existing_previews: HashSet<String> = fs::read_dir(previews)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();

    struct Pending {
        file: LinkedMediaFile,
        disk_path: PathBuf,
        cache_key: String,
    }

    let mut entries: Vec<Pending> = Vec::new();
    let mut missing_items: Vec<LinkedMediaFile> = Vec::new();

    // Collect every game's media, deduplicating within each game so a file
    // linked individually AND present in a linked folder appears only once.
    let mut game_keys: HashSet<&str> = HashSet::new();
    for k in store.files_by_game.keys() {
        game_keys.insert(k.as_str());
    }
    for k in store.folders_by_game.keys() {
        game_keys.insert(k.as_str());
    }

    for game_key in game_keys {
        let mut seen_for_game: HashSet<String> = HashSet::new();

        if let Some(files) = store.files_by_game.get(game_key) {
            for raw in files {
                let path = PathBuf::from(raw);
                let Some(kind) = media_kind(&path) else {
                    continue;
                };
                let norm = normalize_path_key(raw);
                if !seen_for_game.insert(norm) {
                    continue;
                }
                let caption = store.caption_for(raw);
                match fs::metadata(&path) {
                    Ok(meta) if meta.is_file() => {
                        let m_ms = modified_ms(&meta);
                        let p_name = preview_name(raw, meta.len(), m_ms);
                        let preview_path = existing_previews
                            .contains(&p_name)
                            .then(|| clean_path_text(&previews.join(&p_name)));
                        entries.push(Pending {
                            file: LinkedMediaFile {
                                game_key: game_key.to_string(),
                                path: clean_path_text(&path),
                                name: file_name_text(&path),
                                kind,
                                source: "linked-file",
                                source_folder: parent_folder_text(&path),
                                bytes: meta.len(),
                                modified_ms: m_ms,
                                encoded_ms: None,
                                duration_seconds: None,
                                preview_path,
                                caption,
                                missing: false,
                            },
                            disk_path: path,
                            cache_key: p_name,
                        });
                    }
                    _ => {
                        missing_items.push(LinkedMediaFile {
                            game_key: game_key.to_string(),
                            path: clean_path_text(&path),
                            name: file_name_text(&path),
                            kind,
                            source: "linked-file",
                            source_folder: parent_folder_text(&path),
                            bytes: 0,
                            modified_ms: 0,
                            encoded_ms: None,
                            duration_seconds: None,
                            preview_path: None,
                            caption,
                            missing: true,
                        });
                    }
                }
            }
        }

        if let Some(folders) = store.folders_by_game.get(game_key) {
            for folder in folders {
                let folder_path = Path::new(&folder.path);
                if !folder_path.is_dir() {
                    continue;
                }
                let scanned = scan_folder_media(folder_path, folder.recursive, MAX_FOLDER_ITEMS);
                for disk_path in scanned {
                    let Some(kind) = media_kind(&disk_path) else {
                        continue;
                    };
                    let path_str = clean_path_text(&disk_path);
                    let norm = normalize_path_key(&path_str);
                    if store.is_hidden(game_key, &path_str) || !seen_for_game.insert(norm) {
                        continue;
                    }
                    let Ok(meta) = fs::metadata(&disk_path) else {
                        continue;
                    };
                    let m_ms = modified_ms(&meta);
                    let p_name = preview_name(&path_str, meta.len(), m_ms);
                    let preview_path = existing_previews
                        .contains(&p_name)
                        .then(|| clean_path_text(&previews.join(&p_name)));
                    let caption = store.caption_for(&path_str);
                    entries.push(Pending {
                        file: LinkedMediaFile {
                            game_key: game_key.to_string(),
                            path: path_str,
                            name: file_name_text(&disk_path),
                            kind,
                            source: "linked-folder",
                            source_folder: folder.path.clone(),
                            bytes: meta.len(),
                            modified_ms: m_ms,
                            encoded_ms: None,
                            duration_seconds: None,
                            preview_path,
                            caption,
                            missing: false,
                        },
                        disk_path,
                        cache_key: p_name,
                    });
                }
            }
        }
    }

    // Hydrate cached properties and read uncached ones in a single COM pass.
    let mut cache = {
        let _guard = META_CACHE_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        load_meta_cache(previews)
    };
    let mut uncached_indices = Vec::new();
    let mut uncached_paths = Vec::new();
    for (idx, pending) in entries.iter().enumerate() {
        if !cache.contains_key(&pending.cache_key) {
            uncached_indices.push(idx);
            uncached_paths.push(pending.disk_path.clone());
        }
    }
    if !uncached_paths.is_empty() {
        let freshly_read = read_properties_batch(&uncached_paths);
        for (idx, props) in uncached_indices.into_iter().zip(freshly_read) {
            cache.insert(entries[idx].cache_key.clone(), props);
        }
        let mut next_cache = HashMap::with_capacity(entries.len());
        for pending in &entries {
            if let Some(props) = cache.get(&pending.cache_key) {
                next_cache.insert(pending.cache_key.clone(), props.clone());
            }
        }
        let _guard = META_CACHE_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        save_meta_cache(previews, &next_cache);
        cache = next_cache;
    }

    let mut files: Vec<LinkedMediaFile> = entries
        .into_iter()
        .map(|mut pending| {
            if let Some(props) = cache.get(&pending.cache_key) {
                pending.file.duration_seconds = props.duration_seconds;
                pending.file.encoded_ms = props.encoded_ms;
            }
            pending.file
        })
        .collect();
    files.extend(missing_items);

    let hidden_counts_by_game = store
        .hidden_by_game
        .iter()
        .filter(|(_, list)| !list.is_empty())
        .map(|(game_key, list)| (game_key.clone(), list.len()))
        .collect();

    MediaSnapshot {
        files,
        folders_by_game: store.folders_by_game.clone(),
        hidden_counts_by_game,
    }
}

fn mutate_and_snapshot(
    app: &tauri::AppHandle,
    mutate: impl FnOnce(&mut GameMediaStore) -> Result<bool, String> + Send + 'static,
) -> Result<MediaSnapshot, String> {
    let s_path = store_path(app)?;
    let p_dir = previews_dir(app)?;
    let store = {
        let _guard = STORE_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut store = GameMediaStore::load(&s_path);
        let changed = mutate(&mut store)?;
        if changed {
            store.save(&s_path)?;
        }
        store
    };
    authorize_store_paths(app, &store);
    Ok(build_snapshot(&store, &p_dir))
}

#[tauri::command]
pub async fn media_list_all(
    app: tauri::AppHandle,
    window: tauri::Window,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || mutate_and_snapshot(&handle, |_| Ok(false)))
        .await
        .map_err(text)?
}

#[tauri::command]
pub async fn media_link_files(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    paths: Vec<String>,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ts = now_ms();
        mutate_and_snapshot(&handle, move |store| {
            let added = store.link_files(&game_key, &paths, ts);
            Ok(added > 0)
        })
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_link_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    path: String,
    recursive: Option<bool>,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    let rec = recursive.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        if !Path::new(&path).is_dir() {
            return Err("not a folder".into());
        }
        mutate_and_snapshot(&handle, move |store| {
            Ok(store.link_folder(&game_key, &path, rec))
        })
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_unlink_file(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    path: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        mutate_and_snapshot(
            &handle,
            move |store| Ok(store.unlink_file(&game_key, &path)),
        )
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_unlink_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    path: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        mutate_and_snapshot(&handle, move |store| {
            Ok(store.unlink_folder(&game_key, &path))
        })
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_hide_file(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    path: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        mutate_and_snapshot(&handle, move |store| {
            let unlinked = store.unlink_file(&game_key, &path);
            let hidden = store.hide_file(&game_key, &path);
            Ok(unlinked || hidden)
        })
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_unhide_game_files(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        mutate_and_snapshot(&handle, move |store| Ok(store.unhide_game_files(&game_key)))
    })
    .await
    .map_err(text)?
}

/// Moves a registered linked media file to the OS Recycle Bin (recoverable)
/// and removes any link/preview for it.
#[tauri::command]
pub async fn media_delete(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    path: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let s_path = store_path(&handle)?;
        let p_dir = previews_dir(&handle)?;
        let store = {
            let _guard = STORE_LOCK
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let mut store = GameMediaStore::load(&s_path);
            if !store.is_registered_media(&path) {
                return Err("unregistered media path".into());
            }
            let disk = PathBuf::from(&path);
            if !disk.is_file() {
                return Err("file not found".into());
            }
            if let Ok(meta) = fs::metadata(&disk) {
                let p_name = preview_name(&path, meta.len(), modified_ms(&meta));
                let _ = fs::remove_file(p_dir.join(p_name));
            }
            recycle_path(&disk)?;
            let changed = store.unlink_file(&game_key, &path);
            store.clear_hidden(&game_key, &path);
            let norm = normalize_path_key(&path);
            let meta_removed = store.meta_by_path.remove(&norm).is_some();
            if changed || meta_removed {
                store.save(&s_path)?;
            }
            store
        };
        authorize_store_paths(&handle, &store);
        Ok(build_snapshot(&store, &p_dir))
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_relocate_file(
    app: tauri::AppHandle,
    window: tauri::Window,
    game_key: String,
    old_path: String,
    new_path: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !Path::new(&new_path).is_file() {
            return Err("file not found".into());
        }
        mutate_and_snapshot(&handle, move |store| {
            Ok(store.relocate_file(&game_key, &old_path, &new_path))
        })
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_remap_game_key(
    app: tauri::AppHandle,
    window: tauri::Window,
    old_game_key: String,
    new_game_key: String,
) -> Result<MediaSnapshot, String> {
    main_only(&window)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        mutate_and_snapshot(&handle, move |store| {
            Ok(store.remap_game_key(&old_game_key, &new_game_key))
        })
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_set_caption(
    app: tauri::AppHandle,
    window: tauri::Window,
    path: String,
    caption: Option<String>,
) -> Result<Option<String>, String> {
    main_only(&window)?;
    let s_path = store_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = STORE_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut store = GameMediaStore::load(&s_path);
        if !store.is_registered_media(&path) {
            return Err("unregistered media path".into());
        }
        let cleaned = caption.as_deref().and_then(clean_caption);
        store.set_caption(&path, cleaned.clone(), now_ms());
        store.save(&s_path)?;
        Ok(cleaned)
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_preview(
    app: tauri::AppHandle,
    window: tauri::Window,
    path: String,
) -> Result<String, String> {
    main_only(&window)?;
    let s_path = store_path(&app)?;
    let p_dir = previews_dir(&app)?;
    let permit = PREVIEW_WORKERS.acquire().await.map_err(text)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _permit = permit;
        crate::visit::owner_only(&app)?;
        let store = {
            let _guard = STORE_LOCK
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            GameMediaStore::load(&s_path)
        };
        if !store.is_registered_media(&path) {
            return Err("unregistered media path".into());
        }
        let disk = PathBuf::from(&path);
        let meta = fs::metadata(&disk).map_err(text)?;
        if !meta.is_file() {
            return Err("file not found".into());
        }
        let name = preview_name(&path, meta.len(), modified_ms(&meta));
        let preview = p_dir.join(name);
        if !preview.is_file() {
            fs::create_dir_all(&p_dir).map_err(text)?;
            save_media_preview(&disk, &preview, PREVIEW_WIDTH, PREVIEW_QUALITY)?;
        }
        Ok(clean_path_text(&preview))
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_open(
    app: tauri::AppHandle,
    window: tauri::Window,
    path: String,
) -> Result<(), String> {
    main_only(&window)?;
    let s_path = store_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let store = {
            let _guard = STORE_LOCK
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            GameMediaStore::load(&s_path)
        };
        if !store.is_registered_media(&path) {
            return Err("unregistered media path".into());
        }
        let disk = Path::new(&path);
        if !disk.is_file() {
            return Err("file not found".into());
        }
        crate::shell_open::open_url(&clean_path_text(disk))
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_reveal(
    app: tauri::AppHandle,
    window: tauri::Window,
    path: String,
) -> Result<(), String> {
    main_only(&window)?;
    let s_path = store_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let store = {
            let _guard = STORE_LOCK
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            GameMediaStore::load(&s_path)
        };
        if !store.is_registered_media(&path) {
            return Err("unregistered media path".into());
        }
        let disk = Path::new(&path);
        if !disk.is_file() {
            return Err("file not found".into());
        }
        reveal_path(disk)
    })
    .await
    .map_err(text)?
}

#[tauri::command]
pub async fn media_open_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
    path: String,
) -> Result<(), String> {
    main_only(&window)?;
    let s_path = store_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let store = {
            let _guard = STORE_LOCK
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            GameMediaStore::load(&s_path)
        };
        if !store.is_registered_folder(&path) {
            return Err("unregistered folder path".into());
        }
        let folder = Path::new(&path);
        if !folder.is_dir() {
            return Err("folder not found".into());
        }
        crate::open_folder(folder)
    })
    .await
    .map_err(text)?
}

#[cfg(windows)]
fn recycle_path(path: &Path) -> Result<(), String> {
    use windows::{
        core::PCWSTR,
        Win32::{
            Foundation::{BOOL, HWND},
            UI::Shell::{
                SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT,
                FO_DELETE, SHFILEOPSTRUCTW,
            },
        },
    };
    let mut from: Vec<u16> = clean_path_text(path).encode_utf16().collect();
    from.extend([0, 0]);
    let mut operation = SHFILEOPSTRUCTW {
        hwnd: HWND::default(),
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        pTo: PCWSTR::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT).0 as u16,
        fAnyOperationsAborted: BOOL(0),
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: PCWSTR::null(),
    };
    let result = unsafe { SHFileOperationW(&mut operation) };
    if result == 0 && !operation.fAnyOperationsAborted.as_bool() {
        Ok(())
    } else {
        Err(format!("recycle failed ({result})"))
    }
}

#[cfg(not(windows))]
fn recycle_path(_path: &Path) -> Result<(), String> {
    Err("recycle unsupported on this platform".into())
}

#[cfg(windows)]
fn reveal_path(path: &Path) -> Result<(), String> {
    let target = clean_path_text(path);
    let mut command = std::process::Command::new("explorer.exe");
    use std::os::windows::process::CommandExt;
    command.raw_arg(format!("/select,\"{target}\""));
    command.spawn().map(|_| ()).map_err(text)
}

#[cfg(not(windows))]
fn reveal_path(path: &Path) -> Result<(), String> {
    let Some(parent) = path.parent() else {
        return Err("missing parent folder".into());
    };
    crate::open_folder(parent)
}

/// Checks whether a list of dropped paths contains directories vs files so the
/// frontend can route dropped folders to `media_link_folder` and files to
/// `media_link_files`.
#[tauri::command]
pub async fn media_classify_paths(
    window: tauri::Window,
    paths: Vec<String>,
) -> Result<(Vec<String>, Vec<String>), String> {
    main_only(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut files = Vec::new();
        let mut folders = Vec::new();
        for raw in paths {
            let p = Path::new(&raw);
            if p.is_dir() {
                folders.push(clean_path_text(p));
            } else if p.is_file() && media_kind(p).is_some() {
                files.push(clean_path_text(p));
            }
        }
        Ok((files, folders))
    })
    .await
    .map_err(text)?
}
