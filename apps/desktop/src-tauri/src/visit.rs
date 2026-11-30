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

const STATE_FILE: &str = "state.json";
/// The names of the folders that were moved aside, one per line.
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
pub(crate) fn park_at(places: &Places, state: &str) -> Result<(), String> {
    if places.parked.exists() {
        return Err("A visit is already on this PC.".to_string());
    }
    fs::create_dir_all(&places.parked).map_err(text)?;
    fs::write(places.parked.join(STATE_FILE), state).map_err(text)?;
    let mut moved = Vec::new();
    for (name, folder) in &places.folders {
        if folder.exists() {
            fs::rename(folder, places.parked.join(name)).map_err(text)?;
            moved.push(*name);
            // Written after each move: an end that runs after a stop
            // halfway knows which folders were the owner's.
            fs::write(places.parked.join(MOVED_FILE), moved.join("\n")).map_err(text)?;
        }
    }
    Ok(())
}

/// The owner's local storage, while a visit has it aside.
pub(crate) fn parked_state_at(places: &Places) -> Result<Option<String>, String> {
    match fs::read_to_string(places.parked.join(STATE_FILE)) {
        Ok(state) => Ok(Some(state)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(text(error)),
    }
}

/// Ends a visit's folders: the guest's go, the owner's come back, and the
/// place they waited in goes last. Can run again after it stopped halfway.
pub(crate) fn unpark_at(places: &Places) -> Result<(), String> {
    let moved = fs::read_to_string(places.parked.join(MOVED_FILE)).unwrap_or_default();
    let owners: Vec<&str> = moved.lines().collect();
    for (name, folder) in &places.folders {
        let waiting = places.parked.join(name);
        if owners.contains(name) && !waiting.exists() {
            // Already back: an earlier end got this far.
            continue;
        }
        // What is there now is the guest's.
        if folder.exists() {
            fs::remove_dir_all(folder).map_err(text)?;
        }
        if waiting.exists() {
            fs::rename(&waiting, folder).map_err(text)?;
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
pub fn visit_status(app: AppHandle, mark: State<VisitMark>) -> Result<VisitStatus, String> {
    Ok(VisitStatus {
        parked: places(&app)?.parked.exists(),
        marked: mark.0.load(Ordering::SeqCst),
    })
}

#[tauri::command]
pub fn visit_park(app: AppHandle, mark: State<VisitMark>, state: String) -> Result<(), String> {
    park_at(&places(&app)?, &state)?;
    mark.0.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn visit_parked_state(app: AppHandle) -> Result<Option<String>, String> {
    parked_state_at(&places(&app)?)
}

/// Ends the visit on this PC: its folders (above) and its sign-in.
#[tauri::command]
pub fn visit_unpark(app: AppHandle, mark: State<VisitMark>) -> Result<(), String> {
    super::account_token::clear(&app)?;
    unpark_at(&places(&app)?)?;
    mark.0.store(false, Ordering::SeqCst);
    Ok(())
}

/// A visit that ended offline keeps its sign-in (the token and the server's
/// address, as the app writes them), sealed, only to tell the server once it
/// is reachable.
#[tauri::command]
pub fn visit_keep_sign_out(app: AppHandle, kept: String) -> Result<(), String> {
    let sealed = seal(kept.as_bytes())?;
    fs::write(sign_out_path(&app)?, sealed).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn visit_kept_sign_out(app: AppHandle) -> Result<Option<String>, String> {
    let sealed = match fs::read(sign_out_path(&app)?) {
        Ok(sealed) => sealed,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    let bytes = unseal(&sealed).map_err(|_| "Could not open the visit's sign-in.".to_string())?;
    Ok(String::from_utf8(bytes).ok())
}

#[tauri::command]
pub fn visit_forget_sign_out(app: AppHandle) -> Result<(), String> {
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

        park_at(&places, "{\"playcounter:v1\":\"owner\"}").unwrap();

        // Out of the guest's reach.
        assert!(!covers.exists());
        assert!(!logins.exists());
        assert_eq!(
            parked_state_at(&places).unwrap().as_deref(),
            Some("{\"playcounter:v1\":\"owner\"}")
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
        park_at(&places, "{\"first\":true}").unwrap();
        assert!(park_at(&places, "{\"second\":true}").is_err());
        assert_eq!(parked_state_at(&places).unwrap().as_deref(), Some("{\"first\":true}"));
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
}
