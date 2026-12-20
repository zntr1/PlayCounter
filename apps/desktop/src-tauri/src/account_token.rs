//! This PC's sign-in to its PlayCounter account: one token, kept the way the
//! launcher sign-ins are (library/kept_logins.rs), encrypted with Windows'
//! own data protection for the signed-in Windows account.
//!
//! Unlike a launcher sign-in, the web UI gets this one: it sends the token
//! with the requests that sync its data. It is never written to the saved
//! data, which ends up in backup files. Other systems keep nothing for now,
//! so there the sign-in ends with the app.
//!
//! Next to it lies the key this PC made for itself (`pc_key_at`): the
//! account knows the PC by it. The install id cannot say which PC signs in:
//! a PC that was set up from another PC's backup has that PC's.
use crate::library::kept_logins::{seal, unseal};
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join("logins")
        .join("playcounter-account.bin"))
}

fn key_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(path(app)?.with_file_name("playcounter-pc.bin"))
}

/// The key this PC made for itself, made at the first ask. Sealed like the
/// sign-in: a copy of the file on another PC cannot be opened there, so
/// that PC makes its own. None when the key cannot be kept (other systems
/// than Windows): a key that changes with every start would make this PC a
/// new one each time, so it sends none and is known by its install id.
fn pc_key_at(path: &Path) -> Option<String> {
    let kept = fs::read(path)
        .ok()
        .and_then(|sealed| unseal(&sealed).ok())
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .and_then(|text| Uuid::parse_str(text.trim()).ok());
    if let Some(key) = kept {
        return Some(key.hyphenated().to_string());
    }
    let key = Uuid::new_v4().hyphenated().to_string();
    save_at(path, &key).ok().map(|_| key)
}

fn save_at(path: &Path, token: &str) -> Result<(), String> {
    let sealed = seal(token.as_bytes())?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|_| "Could not save the sign-in.")?;
    }
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, sealed).map_err(|_| "Could not save the sign-in.")?;
    fs::rename(&temporary, path).map_err(|_| {
        let _ = fs::remove_file(&temporary);
        "Could not save the sign-in.".to_string()
    })
}

/// A missing file means "not signed in". A file that cannot be read or
/// opened is an error and stays: it does not prove the sign-in is gone.
fn load_at(path: &Path) -> Result<Option<String>, String> {
    let sealed = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Couldn't access your saved sign-ins. Please try again.".into()),
    };
    let bytes = unseal(&sealed).map_err(|_| "Couldn't access your saved sign-ins. Please try again.")?;
    String::from_utf8(bytes)
        .map(Some)
        .map_err(|_| "Couldn't access your saved sign-ins. Please try again.".into())
}

fn clear_at(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(_) => Err("Could not remove the sign-in.".into()),
    }
}

/// The sign-in and, next to it, the PC's key.
fn clear_both_at(token: &Path) -> Result<(), String> {
    clear_at(token)?;
    clear_at(&token.with_file_name("playcounter-pc.bin"))
}

/// For "Reset local data": the PC is signed out of its account as well,
/// and is a new PC from then on, with a new key. Kept, the key would make
/// the account take a reset PC for the one it was (when the sign-out did
/// not reach the server) and hand it its old install id again, which the
/// reset has just replaced.
pub(crate) fn clear(app: &AppHandle) -> Result<(), String> {
    clear_both_at(&path(app)?)
}

#[tauri::command]
pub fn account_token_save(
    app: AppHandle,
    window: tauri::Window,
    token: String,
) -> Result<(), String> {
    crate::main_window_only(&window)?;
    save_at(&path(&app)?, &token)
}

#[tauri::command]
pub fn account_token_load(app: AppHandle, window: tauri::Window) -> Result<Option<String>, String> {
    crate::main_window_only(&window)?;
    load_at(&path(&app)?)
}

#[tauri::command]
pub fn account_token_clear(app: AppHandle, window: tauri::Window) -> Result<(), String> {
    crate::main_window_only(&window)?;
    clear(&app)
}

/// The key the account knows this PC by; null when it cannot be kept.
#[tauri::command]
pub fn account_pc_key(app: AppHandle, window: tauri::Window) -> Result<Option<String>, String> {
    crate::main_window_only(&window)?;
    Ok(pc_key_at(&key_path(&app)?))
}

/// The computer's name: what the account's list of PCs and the sessions
/// played here call this PC. A name the player gives it is kept next to it,
/// in the saved data (packages/core/src/pcNames.ts).
#[tauri::command]
pub fn account_device_name() -> String {
    ["COMPUTERNAME", "HOSTNAME"]
        .iter()
        .filter_map(|name| std::env::var(name).ok())
        .map(|name| name.trim().to_string())
        .find(|name| !name.is_empty())
        .unwrap_or_else(|| "PC".into())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn file(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "playcounter-account-token-{}-{name}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir.join("logins").join("playcounter-account.bin")
    }

    #[test]
    fn a_saved_token_comes_back_and_is_not_on_disk_in_clear() {
        let path = file("round-trip");
        let token = "Zq3vX0aB9cD8eF7gH6iJ5kL4mN3oP2qR1sT0uV9wX8y";
        save_at(&path, token).unwrap();
        assert_eq!(load_at(&path).unwrap().as_deref(), Some(token));
        let on_disk = fs::read(&path).unwrap();
        assert!(!on_disk
            .windows(token.len())
            .any(|window| window == token.as_bytes()));
    }

    #[test]
    fn no_file_means_not_signed_in_and_clearing_twice_is_fine() {
        let path = file("missing");
        assert_eq!(load_at(&path).unwrap(), None);
        save_at(&path, "token").unwrap();
        clear_at(&path).unwrap();
        clear_at(&path).unwrap();
        assert_eq!(load_at(&path).unwrap(), None);
    }

    #[test]
    fn a_file_that_cannot_be_opened_is_an_error_and_stays() {
        let path = file("broken");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, b"not a sealed token").unwrap();
        assert!(load_at(&path).is_err());
        assert!(path.exists());
    }

    // docs/account-merge-plan.md, B5: each PC has a key of its own for the
    // account, made on the PC, kept next to its sign-in.
    #[test]
    fn the_pcs_key_is_made_once_and_stays() {
        let path = file("key").with_file_name("playcounter-pc.bin");
        let first = pc_key_at(&path).unwrap();
        assert!(Uuid::parse_str(&first).is_ok());
        assert_eq!(pc_key_at(&path).as_deref(), Some(first.as_str()));
        let on_disk = fs::read(&path).unwrap();
        assert!(!on_disk
            .windows(first.len())
            .any(|window| window == first.as_bytes()));
    }

    #[test]
    fn a_key_file_from_another_pc_cannot_be_opened_and_this_pc_makes_its_own() {
        let path = file("key-copied").with_file_name("playcounter-pc.bin");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        // What Windows' data protection of another PC wrote: not openable here.
        fs::write(&path, b"sealed on another PC").unwrap();
        let own = pc_key_at(&path).unwrap();
        assert!(Uuid::parse_str(&own).is_ok());
        assert_eq!(pc_key_at(&path).as_deref(), Some(own.as_str()));
    }

    #[test]
    fn two_pcs_make_two_keys() {
        let desktop = file("key-desktop").with_file_name("playcounter-pc.bin");
        let laptop = file("key-laptop").with_file_name("playcounter-pc.bin");
        assert_ne!(pc_key_at(&desktop), pc_key_at(&laptop));
    }

    // "Reset local data" and the end of a visit: nothing of the sign-in
    // stays, and the PC is a new one to the account afterwards.
    #[test]
    fn clearing_the_sign_in_removes_the_token_and_the_key() {
        let token = file("clear-both");
        let key = token.with_file_name("playcounter-pc.bin");
        save_at(&token, "token").unwrap();
        let before = pc_key_at(&key).unwrap();

        clear_both_at(&token).unwrap();

        assert_eq!(load_at(&token).unwrap(), None);
        assert!(!key.exists());
        assert_ne!(pc_key_at(&key).unwrap(), before);
        // Twice is fine, as with the token alone.
        clear_both_at(&token).unwrap();
        clear_both_at(&token).unwrap();
    }

    #[test]
    fn a_key_that_was_cleared_is_made_anew() {
        let path = file("key-cleared").with_file_name("playcounter-pc.bin");
        let before = pc_key_at(&path).unwrap();
        clear_at(&path).unwrap();
        let after = pc_key_at(&path).unwrap();
        assert_ne!(before, after);
    }

    #[test]
    fn a_new_sign_in_replaces_the_old_token() {
        let path = file("replace");
        save_at(&path, "first").unwrap();
        save_at(&path, "second").unwrap();
        assert_eq!(load_at(&path).unwrap().as_deref(), Some("second"));
    }
}
