//! A visit: signing in on someone else's PC (docs/visit-mode-plan.md). The
//! owner's PlayCounter is put aside while the visit lasts and comes back when
//! it ends; nothing of the guest's stays.
//!
//! The app's own storage (local storage) goes into `state.json`; the owner's
//! folders a guest could read or overwrite are moved next to it. Backups,
//! the install id and the PC's settings stay where they are.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::library::kept_logins::{seal, unseal};

/// The visit started in this run of PlayCounter. A reload of the window
/// keeps it; a new start has none, and so ends the visit.
#[derive(Default)]
pub struct VisitMark(AtomicBool);

/// What a library with a long history starts with; plain JSON follows
/// (packages/core/src/packedSessions.ts).
const PACKED_MARK: char = '~';
const STATE_FILE: &str = "state.json";
const RECOVERY_FILE: &str = "state-recovery.json";
/// The names of the owner's folders, one per line. Written before any of
/// them is moved: an end knows from it alone which folders were the owner's.
const OWNED_FILE: &str = "owned.txt";
/// Written last: everything is aside and the visit begins. Without it the
/// folders in place are still the owner's, and an end deletes nothing.
const STARTED_FILE: &str = "started";
/// What a version before OWNED_FILE wrote, after each move. A visit it
/// started has all of its folders moved.
const MOVED_FILE: &str = "moved.txt";

/// Where the owner's things wait during a visit, and the owner's folders a
/// guest could read or overwrite, by the name they wait under.
pub(crate) struct Places {
    parked: PathBuf,
    folders: Vec<(&'static str, PathBuf)>,
}

fn places(app: &AppHandle) -> Result<Places, String> {
    let data = app.path().app_data_dir().map_err(|error| error.to_string())?;
    let local = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(Places {
        parked: data.join("visit").join("parked"),
        folders: vec![
            ("covers", data.join("covers")),
            ("screenshot-previews", data.join("screenshot-previews")),
            ("logins", local.join("logins")),
        ],
    })
}

fn sign_out_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("visit-sign-out.bin"))
}

fn text(error: std::io::Error) -> String {
    error.to_string()
}

/// Puts the owner's things aside: `state` (their local storage) first, then
/// their folders. Refused while a visit's things are already aside.
///
/// A visit that cannot start leaves nothing aside: what was moved goes
/// back (docs/account-merge-plan.md, B4).
pub(crate) fn park_at(places: &Places, state: &str) -> Result<(), String> {
    if places.parked.exists() {
        return Err("A visit is already on this PC.".to_string());
    }
    let mut moved = Vec::new();
    let aside = (|| {
        fs::create_dir_all(&places.parked).map_err(text)?;
        fs::write(places.parked.join(STATE_FILE), state).map_err(text)?;
        // Local storage will be overwritten by the visit. Keep a second
        // recovery copy alongside it until the owner has been restored.
        fs::write(places.parked.join(RECOVERY_FILE), state).map_err(text)?;
        let owned: Vec<&str> = places
            .folders
            .iter()
            .filter(|(_, folder)| folder.exists())
            .map(|(name, _)| *name)
            .collect();
        fs::write(places.parked.join(OWNED_FILE), owned.join("\n")).map_err(text)?;
        for (name, folder) in &places.folders {
            if owned.contains(name) {
                fs::rename(folder, places.parked.join(name)).map_err(text)?;
                moved.push((*name, folder));
            }
        }
        fs::write(places.parked.join(STARTED_FILE), "").map_err(text)
    })();
    let Err(error) = aside else {
        return Ok(());
    };
    let mut all_back = true;
    for (name, folder) in moved.into_iter().rev() {
        all_back &= fs::rename(places.parked.join(name), folder).is_ok();
    }
    // A folder that could not go back waits where it is: removing the place
    // would remove it. The next end brings it back and deletes nothing.
    if all_back {
        let _ = fs::remove_dir_all(&places.parked);
    }
    Err(error)
}

/// Whether the visit began: everything of the owner's was aside.
fn started_at(places: &Places) -> bool {
    places.parked.join(STARTED_FILE).exists() || places.parked.join(MOVED_FILE).exists()
}

/// The owner's local storage, while a visit has it aside. None when the
/// visit never began: the storage in place is the owner's then, and newer
/// than the copy.
pub(crate) fn parked_state_at(places: &Places) -> Result<Option<String>, String> {
    if !started_at(places) {
        return Ok(None);
    }
    for name in [STATE_FILE, RECOVERY_FILE] {
        let Ok(state) = fs::read_to_string(places.parked.join(name)) else {
            continue;
        };
        let Ok(back) = serde_json::from_str::<std::collections::HashMap<String, String>>(&state) else {
            continue;
        };
        if let Some(saved) = back.get("playcounter:v1") {
            let saved = saved.strip_prefix(PACKED_MARK).unwrap_or(saved);
            if serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(saved).is_err() {
                continue;
            }
        }
        return Ok(Some(state));
    }
    Err("Could not read the parked PlayCounter library.".to_string())
}

fn owner_access_at(places: &Places, marked: bool) -> Result<(), String> {
    if marked || places.parked.try_exists().map_err(text)? {
        return Err("Unavailable during a visit.".into());
    }
    Ok(())
}

/// Native commands cannot rely on the webview's marker. A parked directory
/// also protects the owner during crash recovery, before a webview starts.
pub(crate) fn owner_only(app: &AppHandle) -> Result<(), String> {
    let marked = app.state::<VisitMark>().0.load(Ordering::SeqCst);
    owner_access_at(&places(app)?, marked)
}

/// Ends a visit's folders: the guest's go, the owner's come back, and the
/// place they waited in goes last. Can run again after it stopped halfway.
///
/// A folder is deleted only as the guest's: when the visit began, and the
/// owner's copy of it waits aside or the owner had none. A folder the
/// owner's list names and that does not wait is the owner's, back or never
/// moved, and is left alone.
pub(crate) fn unpark_at(places: &Places) -> Result<(), String> {
    let started = started_at(places);
    let owned = fs::read_to_string(places.parked.join(OWNED_FILE))
        .or_else(|_| fs::read_to_string(places.parked.join(MOVED_FILE)))
        .ok();
    for (name, folder) in &places.folders {
        let waiting = places.parked.join(name);
        if waiting.exists() {
            if folder.exists() {
                if !started {
                    // Both are the owner's: the visit never began, and
                    // PlayCounter made the folder anew meanwhile.
                    return Err(format!(
                        "The folder {name} waits aside and is in place too."
                    ));
                }
                fs::remove_dir_all(folder).map_err(text)?;
            }
            fs::rename(&waiting, folder).map_err(text)?;
        } else if started
            && owned
                .as_deref()
                .is_some_and(|list| !list.lines().any(|owner| owner == *name))
            && folder.exists()
        {
            // The owner had none: what is there now is the guest's.
            fs::remove_dir_all(folder).map_err(text)?;
        }
    }
    if places.parked.exists() {
        fs::remove_dir_all(&places.parked).map_err(text)?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisitStatus {
    /// The owner's things are aside: a visit is on, or one ended halfway.
    parked: bool,
    /// The visit started in this run of PlayCounter.
    marked: bool,
}

#[tauri::command]
pub fn visit_status(
    app: AppHandle,
    window: tauri::Window,
    mark: State<VisitMark>,
) -> Result<VisitStatus, String> {
    crate::main_window_only(&window)?;
    let parked = places(&app)?.parked.try_exists().map_err(text)?;
    let marked = mark.0.load(Ordering::SeqCst);
    if parked || marked {
        // Asset grants live across a webview reload. Revoke them before
        // the guest UI mounts. The owner's return restarts the process.
        crate::media::commands::block_visit_assets(&app)?;
    }
    Ok(VisitStatus { parked, marked })
}

#[tauri::command]
pub fn visit_park(
    app: AppHandle,
    window: tauri::Window,
    mark: State<VisitMark>,
    state: String,
) -> Result<(), String> {
    crate::main_window_only(&window)?;
    park_at(&places(&app)?, &state)?;
    mark.0.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn visit_parked_state(app: AppHandle, window: tauri::Window) -> Result<Option<String>, String> {
    crate::main_window_only(&window)?;
    parked_state_at(&places(&app)?)
}

/// Ends the visit on this PC: its folders (above) and its sign-in.
#[tauri::command]
pub fn visit_unpark(
    app: AppHandle,
    window: tauri::Window,
    mark: State<VisitMark>,
) -> Result<(), String> {
    crate::main_window_only(&window)?;
    super::account_token::clear(&app)?;
    unpark_at(&places(&app)?)?;
    mark.0.store(false, Ordering::SeqCst);
    Ok(())
}

/// A visit that ended offline keeps its sign-in (the token and the server's
/// address, as the app writes them), sealed, only to tell the server once it
/// is reachable.
#[tauri::command]
pub fn visit_keep_sign_out(
    app: AppHandle,
    window: tauri::Window,
    kept: String,
) -> Result<(), String> {
    crate::main_window_only(&window)?;
    let sealed = seal(kept.as_bytes())?;
    fs::write(sign_out_path(&app)?, sealed).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn visit_kept_sign_out(
    app: AppHandle,
    window: tauri::Window,
) -> Result<Option<String>, String> {
    crate::main_window_only(&window)?;
    let sealed = match fs::read(sign_out_path(&app)?) {
        Ok(sealed) => sealed,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    let bytes = unseal(&sealed).map_err(|_| "Could not open the visit's sign-in.".to_string())?;
    Ok(String::from_utf8(bytes).ok())
}

#[tauri::command]
pub fn visit_forget_sign_out(app: AppHandle, window: tauri::Window) -> Result<(), String> {
    crate::main_window_only(&window)?;
    match fs::remove_file(sign_out_path(&app)?) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    struct Temp(PathBuf);
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn setup() -> (Temp, Places) {
        let root = std::env::temp_dir().join(format!("playcounter-visit-{}", uuid::Uuid::new_v4()));
        let data = root.join("Roaming");
        let local = root.join("Local");
        fs::create_dir_all(&data).unwrap();
        fs::create_dir_all(&local).unwrap();
        let places = Places {
            parked: data.join("visit").join("parked"),
            folders: vec![
                ("covers", data.join("covers")),
                ("screenshot-previews", data.join("screenshot-previews")),
                ("logins", local.join("logins")),
            ],
        };
        (Temp(root), places)
    }

    fn put(folder: &Path, file: &str, text: &str) {
        fs::create_dir_all(folder).unwrap();
        fs::write(folder.join(file), text).unwrap();
    }

    fn read(folder: &Path, file: &str) -> Option<String> {
        fs::read_to_string(folder.join(file)).ok()
    }

    #[test]
    fn a_visit_puts_the_owners_folders_and_storage_aside() {
        let (_temp, places) = setup();
        let covers = &places.folders[0].1;
        let logins = &places.folders[2].1;
        put(covers, "igdb-1.jpg", "owner's cover");
        put(logins, "epic.bin", "owner's Epic");

        park_at(&places, "{\"playcounter:v1\":\"{}\"}").unwrap();

        // Out of the guest's reach.
        assert!(!covers.exists());
        assert!(!logins.exists());
        assert_eq!(
            parked_state_at(&places).unwrap().as_deref(),
            Some("{\"playcounter:v1\":\"{}\"}")
        );
    }

    #[test]
    fn the_end_of_a_visit_erases_the_guests_folders_and_brings_the_owners_back() {
        let (_temp, places) = setup();
        let covers = &places.folders[0].1;
        let previews = &places.folders[1].1;
        put(covers, "igdb-1.jpg", "owner's cover");
        park_at(&places, "{}").unwrap();
        // During the visit the guest uploads covers and makes previews.
        put(covers, "igdb-1.jpg", "guest's cover");
        put(covers, "igdb-2.jpg", "guest's other cover");
        put(previews, "shot.jpg", "guest's preview");

        unpark_at(&places).unwrap();

        assert_eq!(read(covers, "igdb-1.jpg").as_deref(), Some("owner's cover"));
        assert_eq!(read(covers, "igdb-2.jpg"), None);
        // The owner had no previews: the guest's are gone, not kept.
        assert!(!previews.exists());
        assert!(!places.parked.exists());
        assert_eq!(parked_state_at(&places).unwrap(), None);
    }

    #[test]
    fn a_second_visit_is_refused_while_one_is_aside() {
        let (_temp, places) = setup();
        park_at(&places, "{\"first\":\"true\"}").unwrap();
        assert!(park_at(&places, "{\"second\":true}").is_err());
        assert_eq!(parked_state_at(&places).unwrap().as_deref(), Some("{\"first\":\"true\"}"));
    }

    #[test]
    fn an_end_that_stopped_halfway_can_run_again_without_losing_the_owners_folders() {
        let (_temp, places) = setup();
        let covers = &places.folders[0].1;
        let logins = &places.folders[2].1;
        put(covers, "igdb-1.jpg", "owner's cover");
        put(logins, "epic.bin", "owner's Epic");
        park_at(&places, "{}").unwrap();
        put(logins, "epic.bin", "guest's Epic");
        // The first end brought the covers back, then stopped.
        fs::rename(places.parked.join("covers"), covers).unwrap();

        unpark_at(&places).unwrap();

        assert_eq!(read(covers, "igdb-1.jpg").as_deref(), Some("owner's cover"));
        assert_eq!(read(logins, "epic.bin").as_deref(), Some("owner's Epic"));
        assert!(!places.parked.exists());
    }

    // docs/account-merge-plan.md, B4: "a failed step never costs the owner
    // anything".

    /// The places of `setup`, with a last folder that cannot be moved: the
    /// place it would wait in does not exist.
    fn with_a_folder_that_cannot_move(places: &Places) -> Places {
        let mut folders = places.folders.clone();
        let stuck = places.folders[2].1.with_file_name("stuck");
        put(&stuck, "kept.bin", "owner's");
        folders.push(("nowhere/stuck", stuck));
        Places {
            parked: places.parked.clone(),
            folders,
        }
    }

    #[test]
    fn a_visit_that_cannot_start_puts_back_what_it_moved_and_leaves_nothing_aside() {
        let (_temp, places) = setup();
        let places = with_a_folder_that_cannot_move(&places);
        let covers = &places.folders[0].1;
        let logins = &places.folders[2].1;
        put(covers, "igdb-1.jpg", "owner's cover");
        put(logins, "epic.bin", "owner's Epic");

        assert!(park_at(&places, "{\"playcounter:v1\":\"{}\"}").is_err());

        assert_eq!(read(covers, "igdb-1.jpg").as_deref(), Some("owner's cover"));
        assert_eq!(read(logins, "epic.bin").as_deref(), Some("owner's Epic"));
        assert!(!places.parked.exists());
        // And a visit can start afterwards.
        assert_eq!(parked_state_at(&places).unwrap(), None);
    }

    #[test]
    fn an_end_after_a_start_that_stopped_halfway_deletes_nothing_of_the_owners() {
        let (_temp, places) = setup();
        let covers = &places.folders[0].1;
        let previews = &places.folders[1].1;
        let logins = &places.folders[2].1;
        // As an older start left it, or one whose folders could not go back:
        // the covers aside, the sign-ins never moved, no visit begun.
        put(&places.parked.join("covers"), "igdb-1.jpg", "owner's cover");
        fs::write(places.parked.join(STATE_FILE), "{\"playcounter:v1\":\"old\"}").unwrap();
        fs::write(places.parked.join(OWNED_FILE), "covers\nlogins").unwrap();
        put(logins, "epic.bin", "owner's Epic");
        // The owner went on using PlayCounter and took a screenshot.
        put(previews, "shot.jpg", "owner's preview");

        // The storage in place is the owner's and newer: no copy is handed out.
        assert_eq!(parked_state_at(&places).unwrap(), None);
        unpark_at(&places).unwrap();

        assert_eq!(read(covers, "igdb-1.jpg").as_deref(), Some("owner's cover"));
        assert_eq!(read(logins, "epic.bin").as_deref(), Some("owner's Epic"));
        assert_eq!(read(previews, "shot.jpg").as_deref(), Some("owner's preview"));
        assert!(!places.parked.exists());
    }

    #[test]
    fn an_end_keeps_both_when_a_folder_waits_aside_and_the_owner_made_it_anew() {
        let (_temp, places) = setup();
        let covers = &places.folders[0].1;
        put(&places.parked.join("covers"), "igdb-1.jpg", "owner's cover");
        fs::write(places.parked.join(OWNED_FILE), "covers").unwrap();
        put(covers, "igdb-2.jpg", "owner's newer cover");

        assert!(unpark_at(&places).is_err());

        assert_eq!(read(covers, "igdb-2.jpg").as_deref(), Some("owner's newer cover"));
        assert_eq!(
            read(&places.parked.join("covers"), "igdb-1.jpg").as_deref(),
            Some("owner's cover")
        );
    }

    #[test]
    fn the_owners_list_is_written_before_a_folder_moves() {
        let (_temp, places) = setup();
        put(&places.folders[0].1, "igdb-1.jpg", "owner's cover");
        put(&places.folders[2].1, "epic.bin", "owner's Epic");

        park_at(&places, "{}").unwrap();

        assert_eq!(
            fs::read_to_string(places.parked.join(OWNED_FILE)).unwrap(),
            "covers\nlogins"
        );
        assert!(places.parked.join(STARTED_FILE).exists());
    }

    #[test]
    fn a_visit_an_older_version_started_still_ends() {
        let (_temp, places) = setup();
        let covers = &places.folders[0].1;
        let previews = &places.folders[1].1;
        put(&places.parked.join("covers"), "igdb-1.jpg", "owner's cover");
        fs::write(places.parked.join(STATE_FILE), "{\"playcounter:v1\":\"{}\"}").unwrap();
        fs::write(places.parked.join(MOVED_FILE), "covers").unwrap();
        put(covers, "igdb-1.jpg", "guest's cover");
        put(previews, "shot.jpg", "guest's preview");

        assert_eq!(
            parked_state_at(&places).unwrap().as_deref(),
            Some("{\"playcounter:v1\":\"{}\"}")
        );
        unpark_at(&places).unwrap();

        assert_eq!(read(covers, "igdb-1.jpg").as_deref(), Some("owner's cover"));
        assert!(!previews.exists());
        assert!(!places.parked.exists());
    }

    #[test]
    fn a_missing_or_broken_snapshot_never_means_an_unstarted_visit() {
        let (_temp, places) = setup();
        park_at(&places, "{}").unwrap();
        for broken in [r#"{"playcounter:v1":"{"}"#, r#"{"playcounter:v1":35}"#] {
            fs::write(places.parked.join(STATE_FILE), broken).unwrap();
            assert_eq!(parked_state_at(&places).unwrap().as_deref(), Some("{}"));
        }
        fs::remove_file(places.parked.join(STATE_FILE)).unwrap();
        assert_eq!(parked_state_at(&places).unwrap().as_deref(), Some("{}"));
        fs::write(places.parked.join(RECOVERY_FILE), "{").unwrap();
        for _ in 0..2 {
            assert!(parked_state_at(&places).is_err());
            assert!(places.parked.join(STARTED_FILE).exists());
        }
    }

    /// A long history is saved packed: one character, then JSON
    /// (packages/core/src/packedSessions.ts).
    #[test]
    fn a_packed_library_comes_back_unchanged() {
        let (_temp, places) = setup();
        let state = r#"{"playcounter:v1":"~{\"sessions\":{\"v\":1,\"entries\":[],\"rows\":[]}}"}"#;
        park_at(&places, state).unwrap();
        assert_eq!(parked_state_at(&places).unwrap().as_deref(), Some(state));

        // The first copy is broken: the second one is taken.
        for broken in [
            r#"{"playcounter:v1":"~{\"sessions\":{\"v\":1,"}"#,
            r#"{"playcounter:v1":"~"}"#,
            r#"{"playcounter:v1":"~~{}"}"#,
            r#"{"playcounter:v1":"~[]"}"#,
        ] {
            fs::write(places.parked.join(STATE_FILE), broken).unwrap();
            assert_eq!(parked_state_at(&places).unwrap().as_deref(), Some(state));
        }
        fs::write(places.parked.join(RECOVERY_FILE), r#"{"playcounter:v1":"~{"}"#).unwrap();
        assert!(parked_state_at(&places).is_err());
    }

    #[test]
    fn permanent_backups_and_media_are_owner_only_even_after_a_crash() {
        let (_temp, places) = setup();
        assert!(owner_access_at(&places, false).is_ok());
        park_at(&places, "{}").unwrap();
        assert!(owner_access_at(&places, true).is_err());
        assert!(owner_access_at(&places, false).is_err());
        unpark_at(&places).unwrap();
        assert!(owner_access_at(&places, false).is_ok());
    }
}
