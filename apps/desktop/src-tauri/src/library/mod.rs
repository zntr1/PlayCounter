pub mod achievements;
pub mod battlenet;
pub mod battlenet_account;
mod battlenet_cookies;
pub mod epic;
pub mod epic_account;
pub mod epic_achievements;
mod exe_scan;
pub mod gog;
pub mod gog_account;
pub mod gog_achievements;
pub mod kept_logins;
pub(crate) mod login_status;
pub mod nintendo_account;
pub mod playstation_account;
pub mod playstation_trophies;
mod scan_account;
pub mod steam;
mod types;
mod vdf;
pub mod watch_folders;
pub mod xbox;
pub mod xbox_login;

use crate::launch::{
    is_absolute_windows_path, is_missing_at, volume_is_present, LaunchError, LaunchErrorKind,
    LaunchPathStatus,
};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

#[tauri::command]
pub async fn library_detect_providers() -> Result<Vec<types::ProviderStatus>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        vec![
            steam::detect(),
            battlenet::detect(),
            epic::detect(),
            gog::detect(),
        ]
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn library_list_accounts(provider: String) -> Result<Vec<types::LocalAccount>, String> {
    if provider != "steam" {
        return Err("PlayCounter cannot import from this launcher.".to_string());
    }
    tauri::async_runtime::spawn_blocking(steam::accounts)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn library_scan(
    provider: String,
    account_id: u32,
    app_ids: Option<Vec<String>>,
) -> Result<types::ScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || match provider.as_str() {
        "steam" => steam::scan(account_id, app_ids.as_deref()),
        "battlenet" => battlenet::scan(),
        "epic" => epic::scan(),
        "gog" => gog::scan(),
        _ => Err("PlayCounter cannot import from this launcher.".to_string()),
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn library_inspect_executable(
    provider: String,
    install_path: String,
    executable_path: String,
) -> Result<exe_scan::ScannedExecutable, String> {
    require_local_provider(&provider)?;
    tauri::async_runtime::spawn_blocking(move || {
        let candidate = exe_scan::executable_from_path(&install_path, &executable_path)?;
        if provider == "battlenet" && !battlenet::game_executable(&candidate.file_name) {
            return Err(
                "Pick the game's executable, rather than a Battle.net launcher or helper."
                    .to_string(),
            );
        }
        if provider == "epic" && !epic::game_executable(&candidate.file_name) {
            return Err(
                "Pick the game's executable, rather than an Epic Games launcher or helper."
                    .to_string(),
            );
        }
        if provider == "gog" && !gog::game_executable(&candidate.file_name) {
            return Err(
                "Pick the game's executable, rather than a GOG installer, helper or emulator."
                    .to_string(),
            );
        }
        Ok(candidate)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn library_scan_xbox_local() -> Result<xbox::XboxLocalScan, String> {
    tauri::async_runtime::spawn_blocking(xbox::scan_local_games)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn library_launch_app(
    window: tauri::Window,
    provider: String,
    external_id: String,
    mode: String,
    // The game's startup arguments. Only Steam takes them.
    args: Option<String>,
) -> Result<(), LaunchError> {
    crate::main_window_only(&window)
        .map_err(|message| LaunchError::new(LaunchErrorKind::Unsupported, message))?;
    tauri::async_runtime::spawn_blocking(move || match provider.as_str() {
        "steam" => steam::launch_app(&external_id, &mode, args.as_deref()),
        "xbox" => xbox::launch_app(&external_id, &mode),
        "battlenet" => battlenet::launch_app(&external_id, &mode),
        "epic" => epic::launch_app(&external_id, &mode),
        "gog" => gog::launch_app(&external_id, &mode),
        _ => Err(LaunchError::new(
            LaunchErrorKind::Unsupported,
            "PlayCounter cannot import from this launcher.",
        )),
    })
    .await
    .map_err(|error| LaunchError::new(LaunchErrorKind::SpawnFailed, error.to_string()))?
}

/// Games a launcher has completely installed on this PC, without the slow
/// executable walk. `None` when the launcher itself is not installed.
#[tauri::command]
pub async fn library_installed_games(
    provider: String,
) -> Result<Option<Vec<types::InstalledGame>>, String> {
    tauri::async_runtime::spawn_blocking(move || match provider.as_str() {
        "steam" => Ok(steam::Installs::read().map(|installs| installs.installed_games())),
        "xbox" => Ok(Some(xbox::installed_games())),
        "battlenet" => Ok(Some(battlenet::installed_games())),
        "epic" => Ok(Some(epic::installed_games())),
        "gog" => Ok(Some(gog::installed_games())),
        _ => Err("PlayCounter cannot list games for this launcher.".to_string()),
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallCheckRequest {
    provider: String,
    external_id: String,
    install_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallCheckReport {
    provider: String,
    external_id: String,
    status: LaunchPathStatus,
}

/// Checks stored launcher installs in the background. `missing` means the
/// launcher no longer has the game; `unreadable` means PlayCounter cannot tell,
/// for example because the drive holding the game is not connected.
#[tauri::command]
pub async fn library_verify_installs(
    installs: Vec<InstallCheckRequest>,
) -> Vec<InstallCheckReport> {
    tauri::async_runtime::spawn_blocking(move || {
        let steam = installs
            .iter()
            .any(|install| install.provider == "steam")
            .then(steam::Installs::read)
            .flatten();
        let xbox = installs
            .iter()
            .any(|install| install.provider == "xbox")
            .then(xbox::InstalledTitles::read);
        let battlenet = installs
            .iter()
            .any(|install| install.provider == "battlenet")
            .then(battlenet::InstalledProducts::read);
        let epic = installs
            .iter()
            .any(|install| install.provider == "epic")
            .then(epic::InstalledApps::read);
        let gog = installs
            .iter()
            .any(|install| install.provider == "gog")
            .then(gog::InstalledApps::read);
        installs
            .into_iter()
            .map(|install| {
                let status = install_status(
                    &install,
                    steam.as_ref(),
                    xbox.as_ref(),
                    battlenet.as_ref(),
                    epic.as_ref(),
                    gog.as_ref(),
                );
                InstallCheckReport {
                    provider: install.provider,
                    external_id: install.external_id,
                    status,
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default()
}

fn install_status(
    install: &InstallCheckRequest,
    steam: Option<&steam::Installs>,
    xbox: Option<&xbox::InstalledTitles>,
    battlenet: Option<&battlenet::InstalledProducts>,
    epic: Option<&epic::InstalledApps>,
    gog: Option<&gog::InstalledApps>,
) -> LaunchPathStatus {
    if !cfg!(windows) {
        return LaunchPathStatus::Unreadable;
    }
    if !is_absolute_windows_path(&install.install_path) {
        return LaunchPathStatus::Invalid;
    }
    let path = Path::new(&install.install_path);
    if !volume_is_present(path) {
        return LaunchPathStatus::Unreadable;
    }
    let installed = match install.provider.as_str() {
        "steam" => steam.and_then(|installs| installs.state(&install.external_id)),
        "xbox" => xbox.and_then(|titles| titles.state(&install.external_id)),
        "battlenet" => {
            let folder_exists = match fs::metadata(path) {
                Ok(metadata) => Some(metadata.is_dir()),
                Err(error) if is_missing_at(path, &error) => Some(false),
                Err(_) => None,
            };
            battlenet
                .and_then(|products| products.state(&install.external_id, folder_exists))
                .or(folder_exists.filter(|exists| !exists))
        }
        "epic" => epic.and_then(|apps| apps.state(&install.external_id)),
        "gog" => gog.and_then(|apps| apps.state(&install.external_id)),
        _ => return LaunchPathStatus::Invalid,
    };
    match installed {
        Some(true) => LaunchPathStatus::Ok,
        Some(false) => LaunchPathStatus::Missing,
        None => LaunchPathStatus::Unreadable,
    }
}

fn require_local_provider(provider: &str) -> Result<(), String> {
    if matches!(provider, "steam" | "xbox" | "battlenet" | "epic" | "gog") {
        Ok(())
    } else {
        Err("PlayCounter cannot import from this launcher.".to_string())
    }
}
