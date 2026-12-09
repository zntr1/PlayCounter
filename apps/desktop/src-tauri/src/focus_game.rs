// Brings a running game's main window back to the foreground after the player
// switched to PlayCounter (e.g. via View + RB in console mode or My Games).
// Reuses close_game's PID / start-time / path verification so a reused PID
// never focuses another program.

use crate::close_game::CloseTarget;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FocusOutcome {
    /// The game window was brought to the foreground.
    Focused,
    /// None of the target processes are running anymore.
    NotRunning,
    /// The game is running, but has no visible window to switch to.
    NoWindow,
    /// Windows refused to switch to the window (e.g. elevated / admin game).
    Blocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WindowCandidate {
    hwnd: isize,
    pid: u32,
    width: i64,
    height: i64,
    unowned: bool,
    iconic: bool,
}

impl WindowCandidate {
    fn area(self) -> i64 {
        self.width.max(0).saturating_mul(self.height.max(0))
    }

    fn game_sized(self) -> bool {
        self.width >= 200 && self.height >= 120
    }
}

/// Picks the window most likely to be the game itself: game-sized windows
/// (>= 200x120) first, then unowned top-level windows over owned dialogs, then
/// largest area (using restored size when minimized so a minimized full-screen
/// game still beats a smaller launcher or popup), then non-minimized on ties.
fn pick_best_window(candidates: &[WindowCandidate]) -> Option<WindowCandidate> {
    candidates
        .iter()
        .copied()
        .filter(|candidate| candidate.area() > 0)
        .max_by_key(|candidate| {
            (
                candidate.game_sized(),
                candidate.unowned,
                candidate.area(),
                !candidate.iconic,
            )
        })
}

#[cfg(windows)]
fn find_game_window(running_pids: &std::collections::HashSet<u32>) -> Option<WindowCandidate> {
    use std::mem;
    use windows_sys::Win32::{
        Foundation::{BOOL, HWND, LPARAM, RECT},
        UI::WindowsAndMessaging::{
            EnumWindows, GetWindow, GetWindowPlacement, GetWindowRect, GetWindowThreadProcessId,
            IsIconic, IsWindowVisible, GW_OWNER, WINDOWPLACEMENT,
        },
    };

    struct Search<'a> {
        pids: &'a std::collections::HashSet<u32>,
        candidates: Vec<WindowCandidate>,
    }

    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let search = &mut *(lparam as *mut Search);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut pid = 0_u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if !search.pids.contains(&pid) {
            return 1;
        }
        let iconic = IsIconic(hwnd) != 0;
        let rect = if iconic {
            let mut placement = mem::zeroed::<WINDOWPLACEMENT>();
            placement.length = mem::size_of::<WINDOWPLACEMENT>() as u32;
            if GetWindowPlacement(hwnd, &mut placement) == 0 {
                return 1;
            }
            placement.rcNormalPosition
        } else {
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return 1;
            }
            rect
        };
        let width = i64::from(rect.right) - i64::from(rect.left);
        let height = i64::from(rect.bottom) - i64::from(rect.top);
        if width <= 0 || height <= 0 {
            return 1;
        }
        let unowned = GetWindow(hwnd, GW_OWNER).is_null();
        search.candidates.push(WindowCandidate {
            hwnd: hwnd as isize,
            pid,
            width,
            height,
            unowned,
            iconic,
        });
        1
    }

    let mut search = Search {
        pids: running_pids,
        candidates: Vec::new(),
    };
    unsafe {
        EnumWindows(Some(visit), &mut search as *mut Search as LPARAM);
    }
    pick_best_window(&search.candidates)
}

#[cfg(windows)]
fn focus_blocking(targets: &[CloseTarget]) -> FocusOutcome {
    use std::collections::HashSet;
    use windows_sys::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{
            AllowSetForegroundWindow, BringWindowToTop, GetForegroundWindow,
            GetWindowThreadProcessId, IsIconic, IsWindow, SetForegroundWindow, ShowWindow,
            SW_RESTORE,
        },
    };

    let running = crate::close_game::running_targets(targets);
    if running.is_empty() {
        return FocusOutcome::NotRunning;
    }
    let running_set: HashSet<u32> = running.into_iter().collect();
    let Some(candidate) = find_game_window(&running_set) else {
        return FocusOutcome::NoWindow;
    };
    let hwnd = candidate.hwnd as HWND;
    // SAFETY: plain Win32 calls; hwnd came from EnumWindows and IsWindow is
    // re-checked right before activating it.
    unsafe {
        if IsWindow(hwnd) == 0 {
            return FocusOutcome::NoWindow;
        }
        let _ = AllowSetForegroundWindow(candidate.pid);
        if IsIconic(hwnd) != 0 {
            // Restore minimized windows back to their previous normal or
            // maximized state. Never call SW_RESTORE on a non-minimized
            // window, which would un-maximize a maximized game.
            ShowWindow(hwnd, SW_RESTORE);
        }
        let _ = BringWindowToTop(hwnd);
        let focused = SetForegroundWindow(hwnd) != 0;
        let fg = GetForegroundWindow();
        let mut fg_pid = 0_u32;
        if !fg.is_null() {
            GetWindowThreadProcessId(fg, &mut fg_pid);
        }
        if running_set.contains(&fg_pid) || (focused && IsIconic(hwnd) == 0) {
            FocusOutcome::Focused
        } else {
            FocusOutcome::Blocked
        }
    }
}

#[cfg(windows)]
#[tauri::command]
pub async fn focus_game_processes(
    window: tauri::Window,
    targets: Vec<CloseTarget>,
) -> Result<FocusOutcome, String> {
    crate::main_window_only(&window)?;
    // Reveal briefly sets PlayCounter always-on-top for 250ms; clear it first
    // so PlayCounter cannot sit over the game window we are switching back to.
    let _ = window.set_always_on_top(false);
    tauri::async_runtime::spawn_blocking(move || focus_blocking(&targets))
        .await
        .map_err(|error| error.to_string())
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn focus_game_processes(
    window: tauri::Window,
    _targets: Vec<CloseTarget>,
) -> Result<FocusOutcome, String> {
    crate::main_window_only(&window)?;
    Err("Switching to a running game is only supported on Windows.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(
        hwnd: isize,
        width: i64,
        height: i64,
        unowned: bool,
        iconic: bool,
    ) -> WindowCandidate {
        WindowCandidate {
            hwnd,
            pid: 100,
            width,
            height,
            unowned,
            iconic,
        }
    }

    #[test]
    fn picks_the_largest_unowned_game_window_even_when_minimized() {
        let candidates = [
            candidate(1, 400, 300, true, false),
            candidate(2, 1920, 1080, true, true),
            candidate(3, 1920, 1080, false, false),
        ];
        assert_eq!(pick_best_window(&candidates).map(|item| item.hwnd), Some(2));
    }

    #[test]
    fn falls_back_to_small_visible_windows_and_ignores_zero_area() {
        assert_eq!(pick_best_window(&[candidate(1, 0, 0, true, false)]), None);
        let small = [
            candidate(1, 0, 100, true, false),
            candidate(2, 160, 144, true, false),
        ];
        assert_eq!(pick_best_window(&small).map(|item| item.hwnd), Some(2));
    }

    #[test]
    fn prefers_non_minimized_window_on_equal_size() {
        let candidates = [
            candidate(1, 1280, 720, true, true),
            candidate(2, 1280, 720, true, false),
        ];
        assert_eq!(pick_best_window(&candidates).map(|item| item.hwnd), Some(2));
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn reports_no_window_for_a_windowless_process_and_not_running_after_exit() {
        use crate::process::create_scanner;
        use std::{
            os::windows::process::CommandExt,
            process::{Command, Stdio},
        };
        use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

        let command = std::env::var_os("COMSPEC").expect("Windows command interpreter");
        let mut child = Command::new(&command)
            .args(["/D", "/Q"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .expect("start test process");
        let snapshot = create_scanner()
            .scan()
            .await
            .expect("scan processes")
            .into_iter()
            .find(|snapshot| snapshot.pid == child.id())
            .expect("the scan sees the test process");
        let targets = vec![CloseTarget {
            pid: snapshot.pid,
            started_at_unix: snapshot.started_at_unix,
            exe_path: snapshot.exe_path,
        }];

        assert_eq!(focus_blocking(&targets), FocusOutcome::NoWindow);
        let _ = child.kill();
        let _ = child.wait();
        assert_eq!(focus_blocking(&targets), FocusOutcome::NotRunning);
    }
}
