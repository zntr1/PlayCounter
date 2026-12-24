//! Path validation, extension allowlist, folder scanning, and device-local
//! persistence for user-linked game media (`game-media.json`).

use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

/// Maximum media files scanned from a single linked folder so linking a huge
/// root drive can never stall startup.
pub const MAX_FOLDER_ITEMS: usize = 2_000;
/// Maximum subfolder recursion depth when `recursive` is enabled.
const MAX_FOLDER_DEPTH: usize = 6;

const IMAGE_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];
const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "webm", "mov", "m4v", "avi", "wmv"];

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Image,
    Video,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LinkedFolder {
    pub path: String,
    #[serde(default = "default_true")]
    pub recursive: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MediaMeta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<String>,
    #[serde(default)]
    pub added_at_ms: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GameMediaStore {
    #[serde(default = "default_version")]
    pub version: u32,
    #[serde(default)]
    pub files_by_game: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub folders_by_game: HashMap<String, Vec<LinkedFolder>>,
    #[serde(default)]
    pub hidden_by_game: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub meta_by_path: HashMap<String, MediaMeta>,
}

fn default_version() -> u32 {
    1
}

impl Default for GameMediaStore {
    fn default() -> Self {
        Self {
            version: 1,
            files_by_game: HashMap::new(),
            folders_by_game: HashMap::new(),
            hidden_by_game: HashMap::new(),
            meta_by_path: HashMap::new(),
        }
    }
}

/// Strips Windows extended-length prefixes (`\\?\` / `\\?\UNC\`) that neither
/// the asset protocol nor Explorer accept cleanly.
pub fn clean_path_text(path: &Path) -> String {
    let text = path.to_string_lossy();
    if let Some(share) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{share}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text.into_owned()
    }
}

/// Stable comparison key for deduplicating paths across slashes and case.
pub fn normalize_path_key(path: &str) -> String {
    let cleaned = clean_path_text(Path::new(path.trim()));
    let unified = cleaned.replace('\\', "/");
    let trimmed = unified.trim_end_matches('/');
    // Keep bare drive root like "c:" as "c:/".
    let normalized = if trimmed.len() == 2 && trimmed.as_bytes()[1] == b':' {
        format!("{trimmed}/")
    } else {
        trimmed.to_string()
    };
    #[cfg(windows)]
    {
        normalized.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        normalized
    }
}

pub fn media_kind(path: &Path) -> Option<MediaKind> {
    let ext = path.extension()?.to_str()?;
    if IMAGE_EXTENSIONS
        .iter()
        .any(|known| known.eq_ignore_ascii_case(ext))
    {
        Some(MediaKind::Image)
    } else if VIDEO_EXTENSIONS
        .iter()
        .any(|known| known.eq_ignore_ascii_case(ext))
    {
        Some(MediaKind::Video)
    } else {
        None
    }
}

/// True for image formats WIC decodes directly without needing Shell thumbnails.
pub fn is_wic_image(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            ["jpg", "jpeg", "png", "webp", "bmp"]
                .iter()
                .any(|known| known.eq_ignore_ascii_case(ext))
        })
}

/// Preview cache filename for a linked media item. Changes when path, size, or
/// mtime changes.
pub fn preview_name(path: &str, bytes: u64, modified_ms: i64) -> String {
    let key = format!("{}|{bytes}|{modified_ms}", normalize_path_key(path));
    let digest = ring::digest::digest(&ring::digest::SHA256, key.as_bytes());
    let hex: String = digest.as_ref()[..12]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("{hex}.jpg")
}

/// Only skip entire directory names below a linked root. Users can still
/// explicitly link a file or folder inside one of these caches.
fn is_media_cache_dir(name: &str) -> bool {
    const CACHE_DIRS: &[&str] = &[
        // Steam, Medal and common thumbnail folder names.
        "thumbnails",
        ".thumbnails",
        "thumbnail",
        "thumbs",
        ".thumbs",
        "thumb",
        // Generated previews and temporary recorder output, including Medal's Temp.
        "cache",
        "temp",
        "previews",
        // AMD ReLive previews and temporary replay segments.
        "thumb_cache",
        "replay_cache",
        // Synology and QNAP thumbnail directories on network shares.
        "@eaDir",
        "@__thumb",
        ".@__thumb",
    ];
    CACHE_DIRS.iter().any(|dir| name.eq_ignore_ascii_case(dir))
}

/// Whether a linked folder covers this file, excluding cache subdirectories.
pub fn path_inside_folder(folder: &str, candidate: &str, recursive: bool) -> bool {
    let folder_key = normalize_path_key(folder);
    let cand_key = normalize_path_key(candidate);
    let prefix = if folder_key.ends_with('/') {
        folder_key
    } else {
        format!("{folder_key}/")
    };
    let Some(rest) = cand_key.strip_prefix(&prefix) else {
        return false;
    };
    if rest.is_empty() {
        return false;
    }
    match rest.rsplit_once('/') {
        None => true,
        Some((dirs, _)) => recursive && !dirs.split('/').any(is_media_cache_dir),
    }
}

impl GameMediaStore {
    pub fn load(path: &Path) -> Self {
        fs::read(path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Self>(&bytes).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let json = serde_json::to_vec_pretty(self).map_err(|error| error.to_string())?;
        let temp = path.with_extension("json.tmp");
        fs::write(&temp, json).map_err(|error| error.to_string())?;
        fs::rename(&temp, path).map_err(|error| {
            let _ = fs::remove_file(&temp);
            error.to_string()
        })
    }

    /// Links supported media files to `game_key`, deduplicating by normalized
    /// path. Returns how many new files were added.
    pub fn link_files(&mut self, game_key: &str, paths: &[String], now_ms: i64) -> usize {
        if game_key.trim().is_empty() {
            return 0;
        }
        let entry = self.files_by_game.entry(game_key.to_string()).or_default();
        let mut seen: HashSet<String> = entry.iter().map(|p| normalize_path_key(p)).collect();
        let mut added = 0;
        for raw in paths {
            let trimmed = raw.trim();
            if trimmed.is_empty() || media_kind(Path::new(trimmed)).is_none() {
                continue;
            }
            let cleaned = clean_path_text(Path::new(trimmed));
            let key = normalize_path_key(&cleaned);
            if seen.insert(key.clone()) {
                entry.push(cleaned);
                self.meta_by_path.entry(key).or_insert(MediaMeta {
                    caption: None,
                    added_at_ms: now_ms,
                });
                added += 1;
            }
        }
        if entry.is_empty() {
            self.files_by_game.remove(game_key);
        }
        // Re-linking an individual file also clears any prior hidden flag.
        for raw in paths {
            self.clear_hidden(game_key, raw);
        }
        added
    }

    /// Links a folder to `game_key`. Updates `recursive` if already present.
    pub fn link_folder(&mut self, game_key: &str, path: &str, recursive: bool) -> bool {
        let trimmed = path.trim();
        if game_key.trim().is_empty() || trimmed.is_empty() {
            return false;
        }
        let cleaned = clean_path_text(Path::new(trimmed));
        let key = normalize_path_key(&cleaned);
        let list = self
            .folders_by_game
            .entry(game_key.to_string())
            .or_default();
        if let Some(existing) = list.iter_mut().find(|f| normalize_path_key(&f.path) == key) {
            let changed = existing.recursive != recursive;
            existing.recursive = recursive;
            return changed;
        }
        list.push(LinkedFolder {
            path: cleaned,
            recursive,
        });
        true
    }

    /// Unlinks one file from `game_key`. Never touches the file on disk.
    pub fn unlink_file(&mut self, game_key: &str, path: &str) -> bool {
        let key = normalize_path_key(path);
        let Some(list) = self.files_by_game.get_mut(game_key) else {
            return false;
        };
        let before = list.len();
        list.retain(|existing| normalize_path_key(existing) != key);
        let removed = list.len() != before;
        if list.is_empty() {
            self.files_by_game.remove(game_key);
        }
        removed
    }

    /// Unlinks a folder from `game_key`. Never touches any files on disk.
    pub fn unlink_folder(&mut self, game_key: &str, path: &str) -> bool {
        let key = normalize_path_key(path);
        let Some(list) = self.folders_by_game.get_mut(game_key) else {
            return false;
        };
        let before = list.len();
        list.retain(|existing| normalize_path_key(&existing.path) != key);
        let removed = list.len() != before;
        if list.is_empty() {
            self.folders_by_game.remove(game_key);
        }
        removed
    }

    /// Replaces a missing/moved file's path with `new_path`, preserving its
    /// local caption if it had one.
    pub fn relocate_file(&mut self, game_key: &str, old_path: &str, new_path: &str) -> bool {
        let trimmed = new_path.trim();
        if trimmed.is_empty() || media_kind(Path::new(trimmed)).is_none() {
            return false;
        }
        let cleaned = clean_path_text(Path::new(trimmed));
        let old_key = normalize_path_key(old_path);
        let new_key = normalize_path_key(&cleaned);
        let Some(list) = self.files_by_game.get_mut(game_key) else {
            return false;
        };
        let Some(pos) = list
            .iter()
            .position(|existing| normalize_path_key(existing) == old_key)
        else {
            return false;
        };
        // If new_path is already linked to this game, drop the old missing entry.
        if old_key != new_key
            && list
                .iter()
                .any(|existing| normalize_path_key(existing) == new_key)
        {
            list.remove(pos);
        } else {
            list[pos] = cleaned;
        }
        if old_key != new_key {
            if let Some(meta) = self.meta_by_path.remove(&old_key) {
                self.meta_by_path.entry(new_key).or_insert(meta);
            }
        }
        true
    }

    /// Moves all linked files and folders from `old_key` to `new_key` when a
    /// custom game is matched to an IGDB entry.
    pub fn remap_game_key(&mut self, old_key: &str, new_key: &str) -> bool {
        if old_key == new_key || old_key.trim().is_empty() || new_key.trim().is_empty() {
            return false;
        }
        let mut changed = false;
        if let Some(old_files) = self.files_by_game.remove(old_key) {
            changed = true;
            let target = self.files_by_game.entry(new_key.to_string()).or_default();
            let mut seen: HashSet<String> = target.iter().map(|p| normalize_path_key(p)).collect();
            for path in old_files {
                if seen.insert(normalize_path_key(&path)) {
                    target.push(path);
                }
            }
        }
        if let Some(old_folders) = self.folders_by_game.remove(old_key) {
            changed = true;
            let target = self.folders_by_game.entry(new_key.to_string()).or_default();
            let mut seen: HashSet<String> =
                target.iter().map(|f| normalize_path_key(&f.path)).collect();
            for folder in old_folders {
                if seen.insert(normalize_path_key(&folder.path)) {
                    target.push(folder);
                }
            }
        }
        if let Some(old_hidden) = self.hidden_by_game.remove(old_key) {
            changed = true;
            let target = self.hidden_by_game.entry(new_key.to_string()).or_default();
            let mut seen: HashSet<String> = target.iter().cloned().collect();
            for key in old_hidden {
                if seen.insert(key.clone()) {
                    target.push(key);
                }
            }
        }
        changed
    }

    /// Hides a file from `game_key` (used for items coming from a linked
    /// folder) without touching the file on disk.
    pub fn hide_file(&mut self, game_key: &str, path: &str) -> bool {
        if game_key.trim().is_empty() || path.trim().is_empty() {
            return false;
        }
        let key = normalize_path_key(path);
        let list = self.hidden_by_game.entry(game_key.to_string()).or_default();
        if list.iter().any(|existing| existing == &key) {
            return false;
        }
        list.push(key);
        true
    }

    /// Restores all hidden files for `game_key`.
    pub fn unhide_game_files(&mut self, game_key: &str) -> bool {
        self.hidden_by_game.remove(game_key).is_some()
    }

    pub fn is_hidden(&self, game_key: &str, path: &str) -> bool {
        let key = normalize_path_key(path);
        self.hidden_by_game
            .get(game_key)
            .is_some_and(|list| list.iter().any(|existing| existing == &key))
    }

    /// Removes a file from a game's hidden list (e.g. when recycled or
    /// explicitly re-linked).
    pub fn clear_hidden(&mut self, game_key: &str, path: &str) {
        let key = normalize_path_key(path);
        if let Some(list) = self.hidden_by_game.get_mut(game_key) {
            list.retain(|existing| existing != &key);
            if list.is_empty() {
                self.hidden_by_game.remove(game_key);
            }
        }
    }

    pub fn set_caption(&mut self, path: &str, caption: Option<String>, now_ms: i64) {
        let key = normalize_path_key(path);
        let entry = self.meta_by_path.entry(key).or_insert(MediaMeta {
            caption: None,
            added_at_ms: now_ms,
        });
        entry.caption = caption;
    }

    pub fn caption_for(&self, path: &str) -> Option<String> {
        self.meta_by_path
            .get(&normalize_path_key(path))
            .and_then(|meta| meta.caption.clone())
    }

    /// True if `path` is a supported media file explicitly linked by the user
    /// OR located inside a user-linked folder.
    pub fn is_registered_media(&self, path: &str) -> bool {
        if media_kind(Path::new(path)).is_none() {
            return false;
        }
        let key = normalize_path_key(path);
        if self
            .files_by_game
            .values()
            .flatten()
            .any(|linked| normalize_path_key(linked) == key)
        {
            return true;
        }
        self.folders_by_game
            .values()
            .flatten()
            .any(|folder| path_inside_folder(&folder.path, path, folder.recursive))
    }

    pub fn is_registered_folder(&self, path: &str) -> bool {
        let key = normalize_path_key(path);
        self.folders_by_game
            .values()
            .flatten()
            .any(|folder| normalize_path_key(&folder.path) == key)
    }
}

/// Lists supported media files inside `folder`, up to `max_items`.
pub fn scan_folder_media(folder: &Path, recursive: bool, max_items: usize) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut visited_dirs = HashSet::new();
    scan_dir_inner(
        folder,
        recursive,
        0,
        max_items,
        &mut visited_dirs,
        &mut found,
    );
    found
}

fn scan_dir_inner(
    dir: &Path,
    recursive: bool,
    depth: usize,
    max_items: usize,
    visited_dirs: &mut HashSet<String>,
    found: &mut Vec<PathBuf>,
) {
    if found.len() >= max_items || depth > MAX_FOLDER_DEPTH {
        return;
    }
    let canonical = fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf());
    if !visited_dirs.insert(normalize_path_key(&clean_path_text(&canonical))) {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if found.len() >= max_items {
            return;
        }
        let path = entry.path();
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_file() {
            if media_kind(&path).is_some() {
                found.push(path);
            }
        } else if recursive
            && metadata.is_dir()
            && !is_media_cache_dir(&entry.file_name().to_string_lossy())
        {
            scan_dir_inner(&path, recursive, depth + 1, max_items, visited_dirs, found);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempFolder(PathBuf);

    impl TempFolder {
        fn new() -> Self {
            let path =
                std::env::temp_dir().join(format!("playcounter-media-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }
    }

    impl Drop for TempFolder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn recognizes_allowed_images_and_videos_only() {
        for image in [
            "a.jpg", "a.JPEG", "a.png", "a.webp", "a.gif", "a.bmp", "a.avif",
        ] {
            assert_eq!(
                media_kind(Path::new(image)),
                Some(MediaKind::Image),
                "{image}"
            );
        }
        for video in [
            "a.mp4", "a.MKV", "a.webm", "a.mov", "a.m4v", "a.avi", "a.wmv",
        ] {
            assert_eq!(
                media_kind(Path::new(video)),
                Some(MediaKind::Video),
                "{video}"
            );
        }
        for rejected in ["a.exe", "a.txt", "a.json", "a.mp4.lnk", "noext"] {
            assert_eq!(media_kind(Path::new(rejected)), None, "{rejected}");
        }
    }

    #[test]
    fn deduplicates_paths_and_never_touches_disk_on_unlink() {
        let temp = TempFolder::new();
        let clip = temp.0.join("boss.mp4");
        fs::write(&clip, b"video-data").unwrap();
        let clip_str = clip.to_string_lossy().into_owned();
        let clip_fwd = clip_str.replace('\\', "/");

        let mut store = GameMediaStore::default();
        assert_eq!(
            store.link_files("igdb:1", &[clip_str.clone(), clip_fwd], 100),
            1
        );
        assert!(store.is_registered_media(&clip_str));

        // Unlinking removes the link but leaves the file completely untouched.
        assert!(store.unlink_file("igdb:1", &clip_str));
        assert!(!store.is_registered_media(&clip_str));
        assert!(clip.is_file());
        assert_eq!(fs::read(&clip).unwrap(), b"video-data");
    }

    #[test]
    fn round_trips_store_json_and_preserves_missing_paths() {
        let temp = TempFolder::new();
        let json = temp.0.join("game-media.json");
        let missing = r"E:\UnpluggedDrive\EldenRing.mp4".to_string();

        let mut store = GameMediaStore::default();
        store.link_files("igdb:119133", std::slice::from_ref(&missing), 500);
        store.link_folder("igdb:119133", r"D:\Clips\Elden Ring", true);
        store.set_caption(&missing, Some("Parry chain".into()), 501);
        store.save(&json).unwrap();

        let loaded = GameMediaStore::load(&json);
        assert_eq!(loaded, store);
        assert_eq!(loaded.caption_for(&missing), Some("Parry chain".into()));
    }

    #[test]
    fn relocates_missing_file_and_keeps_caption() {
        let mut store = GameMediaStore::default();
        let old = r"E:\Old\boss.mp4";
        let new = r"D:\Moved\boss.mp4";
        store.link_files("igdb:1", &[old.into()], 100);
        store.set_caption(old, Some("No hit".into()), 101);

        assert!(store.relocate_file("igdb:1", old, new));
        assert_eq!(store.files_by_game["igdb:1"], vec![new.to_string()]);
        assert_eq!(store.caption_for(new), Some("No hit".into()));
        assert!(!store.is_registered_media(old));
        assert!(store.is_registered_media(new));
    }

    #[test]
    fn remaps_game_key_merging_without_duplicates() {
        let mut store = GameMediaStore::default();
        store.link_files("custom:1", &[r"D:\a.mp4".into(), r"D:\b.png".into()], 1);
        store.link_files("igdb:42", &[r"D:\a.mp4".into()], 2);
        store.link_folder("custom:1", r"D:\Clips\Game", true);

        assert!(store.remap_game_key("custom:1", "igdb:42"));
        assert!(!store.files_by_game.contains_key("custom:1"));
        assert_eq!(store.files_by_game["igdb:42"].len(), 2);
        assert_eq!(store.folders_by_game["igdb:42"].len(), 1);
    }

    #[test]
    fn checks_folder_containment_with_recursive_flag() {
        assert!(path_inside_folder(
            r"D:\Clips\ER",
            r"D:\Clips\ER\a.mp4",
            false
        ));
        assert!(!path_inside_folder(
            r"D:\Clips\ER",
            r"D:\Clips\ER\sub\a.mp4",
            false
        ));
        assert!(path_inside_folder(
            r"D:\Clips\ER",
            r"D:\Clips\ER\sub\a.mp4",
            true
        ));
        assert!(!path_inside_folder(
            r"D:\Clips\ER",
            r"D:\Clips\ER2\a.mp4",
            true
        ));
    }

    #[test]
    fn scans_folder_respecting_recursive_and_cap() {
        let temp = TempFolder::new();
        fs::create_dir_all(temp.0.join("nested")).unwrap();
        fs::write(temp.0.join("clip1.mp4"), b"x").unwrap();
        fs::write(temp.0.join("notes.txt"), b"x").unwrap();
        fs::write(temp.0.join("nested").join("clip2.mkv"), b"x").unwrap();
        fs::write(temp.0.join("nested").join("shot.png"), b"x").unwrap();

        let flat = scan_folder_media(&temp.0, false, 100);
        assert_eq!(flat.len(), 1);

        let deep = scan_folder_media(&temp.0, true, 100);
        assert_eq!(deep.len(), 3);

        let capped = scan_folder_media(&temp.0, true, 2);
        assert_eq!(capped.len(), 2);
    }

    #[test]
    fn steam_screenshots_exclude_thumbnail_copies_unless_explicitly_linked() {
        let temp = TempFolder::new();
        let shots = temp.0.join("screenshots");
        let thumbnails = shots.join("Thumbnails");
        fs::create_dir_all(&thumbnails).unwrap();
        let name = "20261224211240_1.jpg";
        let original = shots.join(name);
        let preview = thumbnails.join(name);
        fs::write(&original, b"full").unwrap();
        fs::write(&preview, b"small").unwrap();

        assert_eq!(scan_folder_media(&shots, true, 10), [original.clone()]);
        assert_eq!(scan_folder_media(&temp.0, true, 10), [original]);
        assert_eq!(scan_folder_media(&thumbnails, true, 10), [preview.clone()]);

        let mut store = GameMediaStore::default();
        let path = clean_path_text(&preview);
        store.link_folder("game", &clean_path_text(&shots), true);
        assert!(!store.is_registered_media(&path));
        store.link_files("game", std::slice::from_ref(&path), 1);
        assert!(store.is_registered_media(&path));
        store.unlink_file("game", &path);
        store.link_folder("game", &clean_path_text(&thumbnails), true);
        assert!(store.is_registered_media(&path));
    }

    #[test]
    fn skips_cache_trees_but_keeps_similarly_named_media() {
        let temp = TempFolder::new();
        for dir in [
            ".thumbnails",
            "THUMBS",
            ".thumbs",
            "thumb_cache",
            "replay_cache",
            "@eaDir",
            "@__thumb",
            ".@__thumb",
        ] {
            let nested = temp.0.join(dir).join("nested");
            fs::create_dir_all(&nested).unwrap();
            fs::write(nested.join("preview.jpg"), b"x").unwrap();
        }
        let album = temp.0.join("My Thumbnails");
        fs::create_dir(&album).unwrap();
        let shot = album.join("thumbnail.jpg");
        fs::write(&shot, b"x").unwrap();

        assert_eq!(scan_folder_media(&temp.0, true, 100), [shot.clone()]);
        assert_eq!(scan_folder_media(&temp.0, true, 1), [shot]);
    }

    #[test]
    fn keeps_nvidia_clips_and_skips_only_exact_cache_subfolders() {
        let temp = TempFolder::new();
        let game = temp.0.join("NVIDIA").join("Elden Ring");
        let clip = game.join("Elden Ring 2026.11.22 - 21.12.40.05.DVR.mp4");
        let shot = game.join("My Previews").join("Temple.png");
        fs::create_dir_all(shot.parent().unwrap()).unwrap();
        fs::write(&clip, b"clip").unwrap();
        fs::write(&shot, b"shot").unwrap();

        let mut store = GameMediaStore::default();
        store.link_folder("game", &clean_path_text(&temp.0), true);
        for dir in ["Cache", "TEMP", "Previews"] {
            let folder = game.join(dir);
            fs::create_dir(&folder).unwrap();
            let preview = folder.join("generated.mp4");
            fs::write(&preview, b"temp").unwrap();
            assert!(!store.is_registered_media(&clean_path_text(&preview)));
            assert_eq!(scan_folder_media(&folder, true, 10), [preview]);
        }

        let scanned = scan_folder_media(&temp.0, true, 10);
        assert_eq!(scanned.len(), 2);
        for original in [clip, shot] {
            assert!(scanned.contains(&original));
            assert!(store.is_registered_media(&clean_path_text(&original)));
        }
    }

    #[test]
    fn hides_and_restores_linked_folder_files_without_touching_disk() {
        let mut store = GameMediaStore::default();
        let clip = r"C:\Videos\Elden Ring\bad_clip.mp4";
        store.link_folder("igdb#1", r"C:\Videos\Elden Ring", true);

        assert!(store.hide_file("igdb#1", clip));
        assert!(!store.hide_file("igdb#1", clip));
        assert!(store.is_hidden("igdb#1", clip));

        assert!(store.unhide_game_files("igdb#1"));
        assert!(!store.is_hidden("igdb#1", clip));
    }
}
