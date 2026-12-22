use async_trait::async_trait;
use serde::Serialize;
use std::{
    collections::BTreeMap,
    error::Error,
    sync::{Arc, OnceLock},
};

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessSnapshot {
    pub exe_name: String,
    pub exe_path: Option<String>,
    pub pid: u32,
    pub started_at_unix: u64,
    pub emulator_id: Option<&'static str>,
    pub command_line: Option<Vec<String>>,
    pub working_directory: Option<String>,
    pub window_title: Option<String>,
    pub open_files: Option<Vec<String>>,
    /// The newest entry of an emulator's recent-games list (melonDS only).
    pub recent_file: Option<String>,
    /// The Android app in front (BlueStacks only).
    pub foreground_app: Option<ForegroundApp>,
    /// Loaded Libretro core and content_history.lpl snapshot (RetroArch only).
    pub retroarch: Option<RetroArchState>,
}

/// Loaded Libretro core and top history entry from RetroArch.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RetroArchState {
    pub loaded_core: Option<String>,
    pub modules_readable: bool,
    pub history_top: Option<RetroArchHistoryEntry>,
    /// Off or without room for an entry: the file, if any, is out of date.
    pub history_disabled: bool,
    /// The top entry can be from another running RetroArch.
    pub history_shared: bool,
    pub history_mtime_unix: Option<u64>,
    /// The files in each zip the start arguments name, by the argument.
    pub launch_zips: BTreeMap<String, Vec<String>>,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RetroArchHistoryEntry {
    pub path: String,
    pub label: Option<String>,
    pub core_path: Option<String>,
    pub core_name: Option<String>,
    /// The files in the zip `path` names, when `path` does not say which.
    pub inner_names: Vec<String>,
}

/// An Android app as BlueStacks names it: its package, and its name and Play
/// category when the instance's app list has them.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundApp {
    pub package: String,
    pub label: Option<String>,
    pub category: Option<String>,
}

#[async_trait]
pub trait ProcessScanner: Send + Sync {
    async fn scan(&self) -> Result<Vec<ProcessSnapshot>, Box<dyn Error + Send + Sync>>;
}

pub(crate) mod emulator;

#[cfg(target_os = "windows")]
mod bluestacks;
#[cfg(target_os = "windows")]
mod retroarch;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_os = "windows")]
pub use windows::create_scanner;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::create_scanner;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "linux")]
pub use linux::create_scanner;

/// One persistent scanner for the running app so platform caches (like Windows
/// process exe paths keyed by PID + start time) survive across 5-second polls.
pub fn shared_scanner() -> Arc<dyn ProcessScanner> {
    static SCANNER: OnceLock<Arc<dyn ProcessScanner>> = OnceLock::new();
    Arc::clone(SCANNER.get_or_init(|| Arc::from(create_scanner())))
}
