import type { LiveTimerCorner } from "@playcounter/shared";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  buildOverlayMessage,
  DesktopOverlayQueue,
  DiscoveryAggregator,
  overlayGate,
  OVERLAY_ACTION_EVENT,
  OVERLAY_FINISHED_EVENT,
  type DesktopOverlayKind,
  type DesktopOverlayMessage,
  type OverlayEvent,
  type TrackerOverlayEvent,
} from "./desktopOverlays";
import { coverOverride } from "./pickedCovers";
import { openQuickNote } from "./quickNote";
import { currentPlatform } from "./platform";
import { playedSeconds } from "@playcounter/core/sessionTime";
import { useAppStore, type ActiveSession } from "./store";
import { appLocale, getT } from "./i18n";

const t = getT("overlays");

type BridgeState = {
  generation: number;
  armed: boolean;
  disposed: boolean;
  queue: DesktopOverlayQueue;
  discovery: DiscoveryAggregator;
  teardown: Array<() => void>;
};

let bridge: BridgeState | null = null;
let lastRequestedSessionId: number | null = null;

export function showCurrentSessionOverlay() {
  const state = bridge;
  if (!state || state.disposed) return;
  const sessions = useAppStore
    .getState()
    .activeSessions.filter((session) => !session.recoveredFromCheckpoint);
  const previousIndex = sessions.findIndex(
    (session) => session.id === lastRequestedSessionId,
  );
  const index = (previousIndex + 1) % Math.max(1, sessions.length);
  const session = sessions[index];
  lastRequestedSessionId = session?.id ?? null;
  const context = renderContext();
  const message = buildOverlayMessage(
    "current-session",
    {
      type: "current-session",
      gameName: session?.gameName,
      coverUrl:
        coverOverride(useAppStore.getState(), session) ?? session?.coverUrl,
      durationSeconds: session ? playedSeconds(session, context.nowMs) : 0,
      sessionIndex: index + 1,
      sessionCount: sessions.length,
      showClock: useAppStore.getState().settings.overlayShowClock === true,
    },
    context,
  );
  state.queue.showImmediately(message);
}

/** Waits its turn behind a card already on screen. */
export function showPlaytimeReminderOverlay(todaySeconds: number) {
  const state = bridge;
  if (!state || state.disposed) return;
  const store = useAppStore.getState();
  const session = newestSession(store.activeSessions);
  const message = buildOverlayMessage(
    "playtime-reminder",
    {
      type: "playtime-reminder",
      gameName: session?.gameName,
      coverUrl: coverOverride(store, session) ?? session?.coverUrl,
      todaySeconds,
    },
    renderContext(),
  );
  state.queue.push(message);
}

/** Confirm a hotkey lap over the game without taking focus. */
export function showLapOverlay(session: ActiveSession, title: string) {
  const state = bridge;
  if (!state || state.disposed) return;
  state.queue.showImmediately(
    buildOverlayMessage(
      "current-session",
      {
        type: "lap-started",
        title,
        gameName: session.gameName,
        coverUrl:
          coverOverride(useAppStore.getState(), session) ?? session.coverUrl,
      },
      renderContext(),
    ),
  );
}

/** The pause hotkey's answer while no live timer shows the change. Shown at
 *  once, also with automatic popups off: it answers a key press. */
export function showPauseToggledOverlay(
  session: ActiveSession,
  paused: boolean,
  durationSeconds: number,
) {
  const state = bridge;
  if (!state || state.disposed) return;
  state.queue.showImmediately(
    buildOverlayMessage(
      "current-session",
      {
        type: "pause-toggled",
        paused,
        gameName: session.gameName,
        coverUrl:
          coverOverride(useAppStore.getState(), session) ?? session.coverUrl,
        durationSeconds,
      },
      renderContext(),
    ),
  );
}

/** A counter hotkey's answer when the live timer doesn't show the count. */
export function showCounterOverlay(
  session: ActiveSession,
  counter:
    | { name: string; count: number }
    | "no-counters"
    | "no-controller-counter",
) {
  const state = bridge;
  if (!state || state.disposed) return;
  const coverUrl =
    coverOverride(useAppStore.getState(), session) ?? session.coverUrl;
  state.queue.showImmediately(
    buildOverlayMessage(
      "current-session",
      typeof counter === "object"
        ? {
            type: "counter-changed",
            counterName: counter.name,
            gameName: session.gameName,
            coverUrl,
            count: counter.count,
          }
        : {
            type: "counter-missing",
            reason: counter,
            gameName: session.gameName,
            coverUrl,
          },
      renderContext(),
    ),
  );
}

/** Without a running game the hotkey has nothing to move or hide, so it says
 *  what it did. Null = switched off. */
export function showLiveTimerToggledOverlay(corner: LiveTimerCorner | null) {
  const state = bridge;
  if (!state || state.disposed) return;
  state.queue.showImmediately(
    buildOverlayMessage(
      "live-timer",
      { type: "live-timer", corner },
      renderContext(),
    ),
  );
}

/** The screenshot key's answer, shown at once like the session hotkey's, and
 *  also when automatic popups are off: it answers a key press. */
export function showScreenshotOverlay(
  event: Omit<Extract<OverlayEvent, { type: "screenshot" }>, "type">,
) {
  const state = bridge;
  if (!state || state.disposed) return;
  state.queue.showImmediately(
    buildOverlayMessage(
      "screenshot",
      { type: "screenshot", ...event },
      renderContext(),
    ),
  );
}

/** The game started last, the same pick as the quick note hotkey. */
export function newestSession<
  T extends { startedAt: string; recoveredFromCheckpoint?: boolean },
>(sessions: T[]) {
  return sessions
    .filter((session) => !session.recoveredFromCheckpoint)
    .reduce<
      T | undefined
    >((latest, session) => (!latest || session.startedAt > latest.startedAt ? session : latest), undefined);
}

export type DesktopOverlayMonitor = {
  id: string;
  name: string | null;
  width: number;
  height: number;
  primary: boolean;
};

export function listDesktopOverlayMonitors() {
  return invoke<DesktopOverlayMonitor[]>("notification_overlay_monitors");
}

function showDesktopOverlay(message: DesktopOverlayMessage) {
  const { settings } = useAppStore.getState();
  void safeInvoke("notification_overlay_show", {
    payload: {
      ...message,
      monitor: settings.overlayMonitor ?? "primary",
      corner: settings.overlayCorner ?? "top-right",
    },
  });
}

function overlaysSupported() {
  try {
    return currentPlatform() !== "macos";
  } catch {
    return false;
  }
}

async function safeInvoke<T>(command: string, args?: Record<string, unknown>) {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    console.warn(`desktop overlay command ${command} failed`, error);
    return undefined;
  }
}

function track(state: BridgeState, registration: Promise<UnlistenFn>) {
  let unlisten: UnlistenFn | null = null;
  let cancelled = false;
  void registration.then(
    (handler) => {
      if (cancelled) handler();
      else unlisten = handler;
    },
    (error) => console.warn("desktop overlay listener failed", error),
  );
  state.teardown.push(() => {
    cancelled = true;
    unlisten?.();
    unlisten = null;
  });
}

function renderContext() {
  const settings = useAppStore.getState().settings;
  const media = (
    globalThis as typeof globalThis & {
      matchMedia?: (query: string) => { matches: boolean };
    }
  ).matchMedia;
  return {
    nowMs: Date.now(),
    locale: appLocale(),
    theme: settings.theme,
    accentColor: settings.accentColor,
    reducedMotion:
      typeof media === "function" &&
      media("(prefers-reduced-motion: reduce)").matches,
  } as const;
}

function currentBridge(expected: BridgeState, generation: number) {
  return (
    bridge === expected &&
    !expected.disposed &&
    expected.armed &&
    expected.generation === generation
  );
}

export function initializeDesktopOverlays() {
  if (bridge || !overlaysSupported()) return;

  const queue = new DesktopOverlayQueue({
    now: () => Date.now(),
    setTimer: (delay, callback) =>
      globalThis.setTimeout(callback, delay) as unknown as number,
    clearTimer: (handle) => globalThis.clearTimeout(handle),
    show: showDesktopOverlay,
    hide: (id) => {
      void safeInvoke("notification_overlay_hide", { id });
    },
  });
  let state!: BridgeState;
  const discovery = new DiscoveryAggregator({
    now: () => Date.now(),
    setTimer: (delay, callback) =>
      globalThis.setTimeout(callback, delay) as unknown as number,
    clearTimer: (handle) => globalThis.clearTimeout(handle),
    onBurst: async (exeCount) => {
      if (!state || state.disposed || !state.armed || bridge !== state) {
        return false;
      }
      const generation = state.generation;
      const store = useAppStore.getState();
      const event = { type: "discovery-burst", exeCount } as const;
      const kind = overlayGate(event, store.settings);
      if (!kind) return false;
      const message = buildOverlayMessage(kind, event, renderContext());
      if (!currentBridge(state, generation)) return false;
      const settings = useAppStore.getState().settings;
      if (
        settings.desktopOverlaysEnabled !== true ||
        settings.overlayDiscoveries !== true
      ) {
        return false;
      }
      return state.queue.push(message);
    },
  });
  state = {
    generation: 0,
    armed: false,
    disposed: false,
    queue,
    discovery,
    teardown: [],
  };
  bridge = state;

  const unsubscribe = useAppStore.subscribe((store, previous) => {
    if (bridge !== state || state.disposed) return;
    const masterNow = store.settings.desktopOverlaysEnabled === true;
    const masterBefore = previous.settings.desktopOverlaysEnabled === true;
    if (masterNow !== masterBefore) {
      if (!masterNow) clearDesktopOverlays();
      return;
    }
    if (
      (previous.settings.overlayGameNotes === true &&
        store.settings.overlayGameNotes !== true) ||
      (previous.settings.overlayPlaythroughNames === true &&
        store.settings.overlayPlaythroughNames !== true) ||
      (previous.settings.overlayUpdateNote === true &&
        store.settings.overlayUpdateNote !== true)
    ) {
      clearDesktopOverlays();
    }
    const discoveryNow =
      masterNow && store.settings.overlayDiscoveries === true;
    const discoveryBefore =
      masterBefore && previous.settings.overlayDiscoveries === true;
    if (discoveryBefore && !discoveryNow) {
      state.discovery.cancelOpenBurst();
    }
  });
  state.teardown.push(unsubscribe);

  track(
    state,
    listen<string>(OVERLAY_FINISHED_EVENT, ({ payload }) => {
      if (bridge === state && !state.disposed) {
        state.queue.handleFinished(String(payload));
      }
    }),
  );
  track(
    state,
    listen<string>(OVERLAY_ACTION_EVENT, ({ payload }) => {
      if (bridge !== state || state.disposed) return;
      if (payload === "open-now-playing") {
        useAppStore.getState().setActiveView("now");
      } else if (payload === "open-discovered") {
        useAppStore.getState().setActiveView("discovered");
      } else if (/^session-note:\d+$/.test(payload)) {
        if (useAppStore.getState().settings.overlayUpdateNote !== true) return;
        openQuickNote(Number(payload.slice("session-note:".length)));
      }
    }),
  );

  // Devtools escape hatch for checking popup layouts without playing a game:
  // __playcounterOverlayPreview("session-summary")
  previewHost().__playcounterOverlayPreview = previewDesktopOverlay;
  state.teardown.push(() => {
    delete previewHost().__playcounterOverlayPreview;
  });
}

function previewHost() {
  return globalThis as typeof globalThis & {
    __playcounterOverlayPreview?: (kind?: DesktopOverlayKind) => void;
  };
}

export function armDesktopOverlays() {
  if (bridge && !bridge.disposed) bridge.armed = true;
}

export function emitOverlayEvent(event: TrackerOverlayEvent) {
  const state = bridge;
  if (!state || state.disposed || !state.armed) return;
  const store = useAppStore.getState();
  if (store.settings.desktopOverlaysEnabled !== true) return;
  if (!overlayGate(event, store.settings)) return;
  const generation = state.generation;

  void (async () => {
    if (
      event.type === "session-started" &&
      event.targetPids &&
      event.targetPids.length > 0
    ) {
      const ready = await safeInvoke<boolean>(
        "notification_overlay_wait_for_game_window",
        { targetPids: event.targetPids },
      );
      if (ready !== true) return;
    }
    if (!currentBridge(state, generation)) return;
    const settings = useAppStore.getState().settings;
    const kind = overlayGate(event, settings);
    if (!kind) return;
    let gatedEvent = event;
    if (
      (gatedEvent.type === "session-started" ||
        gatedEvent.type === "session-ended") &&
      settings.overlayPlaythroughNames !== true
    ) {
      gatedEvent = { ...gatedEvent, playthroughName: undefined };
    }
    if (
      gatedEvent.type === "session-started" &&
      settings.overlayGameNotes !== true
    ) {
      gatedEvent = { ...gatedEvent, note: undefined };
    }
    if (
      gatedEvent.type === "session-ended" &&
      settings.overlayUpdateNote !== true
    ) {
      gatedEvent = { ...gatedEvent, sessionId: undefined };
    }
    const message = buildOverlayMessage(kind, gatedEvent, renderContext());
    state.queue.push(message);
  })().catch((error) => console.warn("desktop overlay routing failed", error));
}

export function noteDiscoveredExecutable(exeName: string) {
  const state = bridge;
  if (!state || state.disposed || !state.armed) return;
  const settings = useAppStore.getState().settings;
  if (
    settings.desktopOverlaysEnabled !== true ||
    settings.overlayDiscoveries !== true
  ) {
    return;
  }
  state.discovery.note(exeName);
}

export function clearDesktopOverlays() {
  const state = bridge;
  if (!state || state.disposed) return;
  state.generation += 1;
  state.queue.clear();
  state.discovery.cancelOpenBurst();
  void safeInvoke("notification_overlay_close");
}

function previewEvent(
  kind: DesktopOverlayKind,
  gameName: string,
  coverUrl: string | undefined,
): OverlayEvent {
  if (kind === "current-session") {
    return {
      type: "current-session",
      gameName,
      coverUrl,
      durationSeconds: 4_200,
      showClock: useAppStore.getState().settings.overlayShowClock === true,
    };
  }
  if (kind === "discovery") {
    return { type: "discovery-burst", exeCount: 3 };
  }
  if (kind === "playtime-reminder") {
    return {
      type: "playtime-reminder",
      gameName,
      coverUrl,
      todaySeconds: 7_200,
    };
  }
  if (kind === "live-timer") {
    return { type: "live-timer", corner: "top-left" };
  }
  if (kind === "action-required") {
    return {
      type: "choice-required",
      exeName: "game.exe",
      candidateCount: 3,
    };
  }
  if (kind === "first-detection" || kind === "session-start") {
    return {
      type: "session-started",
      gameName,
      coverUrl,
      firstAutoDetection: kind === "first-detection",
    };
  }
  return {
    type: "session-ended",
    gameName,
    coverUrl,
    durationSeconds: 13_320,
    totalSeconds: 180_000,
    ...(kind === "milestone"
      ? {
          milestoneTitle: t("50 hours played"),
          milestoneMetric: t("50 HRS"),
          milestoneGameScoped: false,
        }
      : {}),
  };
}

/**
 * Fires a sample popup so the layout can be checked without playing a game.
 * Only the master toggle is honored; the per-kind toggles are bypassed so any
 * kind can be inspected on demand.
 */
export function previewDesktopOverlay(
  kind: DesktopOverlayKind = "first-detection",
) {
  const state = bridge;
  if (!state || state.disposed || !state.armed) return;
  const store = useAppStore.getState();
  if (store.settings.desktopOverlaysEnabled !== true) return;
  const sample = store.recentSessions[0];
  const event = previewEvent(
    kind,
    sample?.gameName ?? t("Sample Game"),
    coverOverride(store, sample) ?? sample?.coverUrl,
  );
  const message = buildOverlayMessage(kind, event, renderContext());
  // Previews deliberately skip the queue. Its gating exists to protect real
  // popups -- one at a time, priority order, a pending cap, and an eight second
  // throttle on passive kinds -- and every one of those can drop or postpone
  // the card the button was just clicked for.
  state.queue.clear();
  showDesktopOverlay(message);
}

export function disposeDesktopOverlays() {
  const state = bridge;
  if (!state || state.disposed) return;
  state.disposed = true;
  state.generation += 1;
  state.armed = false;
  state.queue.dispose();
  state.discovery.dispose();
  void safeInvoke("notification_overlay_close");
  for (const stop of state.teardown.splice(0)) {
    try {
      stop();
    } catch {
      // Teardown is best effort during application shutdown.
    }
  }
  bridge = null;
  lastRequestedSessionId = null;
}

export function desktopOverlayBridgeStateForTests(): {
  armed: boolean;
  generation: number;
} | null {
  return bridge ? { armed: bridge.armed, generation: bridge.generation } : null;
}
