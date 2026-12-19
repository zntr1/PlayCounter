import { newestSession } from "./desktopOverlayBridge";
import type { ActiveSession, AppState } from "./store";

/** Timer and counter keys target the newest local game, falling back to
 *  a PlayStation session only when nothing is running on this PC. */
export function hotkeySession(sessions: ActiveSession[]) {
  return (
    newestSession(sessions.filter((s) => !s.console)) ?? newestSession(sessions)
  );
}

/** Other games still have clickable controls, but the keys won't act on them. */
export function shortcutsForSession(state: AppState, sessionId: number) {
  return hotkeySession(state.activeSessions)?.id === sessionId
    ? state.settings
    : null;
}
