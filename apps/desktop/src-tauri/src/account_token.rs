//! This PC's sign-in to its PlayCounter account: one token, kept the way the
//! launcher sign-ins are (library/kept_logins.rs), encrypted with Windows'
//! own data protection for the signed-in Windows account.
//!
//! Unlike a launcher sign-in, the web UI gets this one: it sends the token
//! with the requests that sync its data. It is never written to the saved
//! data, which ends up in backup files. Other systems keep nothing for now,
//! so there the sign-in ends with the app.
use crate::library::kept_logins::{seal, unseal};
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join("logins")
        .join("playcounter-account.bin"))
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
        Err(_) => return Err("Could not open saved sign-ins.".into()),
    };
    let bytes = unseal(&sealed).map_err(|_| "Could not open saved sign-ins.")?;
    String::from_utf8(bytes)
        .map(Some)
        .map_err(|_| "Could not open saved sign-ins.".into())
}

fn clear_at(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(_) => Err("Could not remove the sign-in.".into()),
    }
}

/// For "Reset local data": the PC is signed out of its account as well.
pub(crate) fn clear(app: &AppHandle) -> Result<(), String> {
    clear_at(&path(app)?)
}

#[tauri::command]
pub fn account_token_save(app: AppHandle, token: String) -> Result<(), String> {
    save_at(&path(&app)?, &token)
}

#[tauri::command]
pub fn account_token_load(app: AppHandle) -> Result<Option<String>, String> {
    load_at(&path(&app)?)
}

#[tauri::command]
pub fn account_token_clear(app: AppHandle) -> Result<(), String> {
    clear(&app)
}

/// What the account's list of PCs calls this one, until the player renames
/// it: the computer's name.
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

    #[test]
    fn a_new_sign_in_replaces_the_old_token() {
        let path = file("replace");
        save_at(&path, "first").unwrap();
        save_at(&path, "second").unwrap();
        assert_eq!(load_at(&path).unwrap().as_deref(), Some("second"));
    }
}
