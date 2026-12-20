import type { LiveAction, LiveSessionState } from "@playcounter/shared";
import { AccountApiError } from "@playcounter/core/account/api";
import { counterName, orderedCounters } from "@playcounter/core/counters";
import { hiddenGameKeys } from "@playcounter/core/personalLibrary";
import { countFromMs, playedMs } from "@playcounter/core/sessionTime";
import { liveServer, type LiveServer } from "./account/runtime";
import { useAccount } from "./account/session";
import { countFromPhone, sessionTallies } from "./counterInput";
import {
  getGameJournal,
  personalGameIdentity,
  useAppStore,
  type AppState,
} from "./store";

/* The running game on the player's iPhone (ios-app-plan.md in the iOS repo,
   4.3). While a game runs on a PC that is signed in, the account's server is
   asked whether an iPhone is there. Only then it is told what runs: with
   every change, and every half minute so it knows this PC is still there.
   What the player taps on the iPhone comes back the same way and is done
   here as if done on the PC. */

/** Changes of one moment travel together, and never more than two requests a
 *  second: an answer "too many" would pause the whole app's requests. */
const SEND_PAUSE_MS = 500;
const HEARTBEAT_MS = 30_000;
/** No iPhone: asked again this often while a game runs. */
const ASK_AGAIN_MS = 2 * 60_000;
/** The server does not know the live game (yet). */
const ASK_LATER_MS = 30 * 60_000;
const RETRY_MS = 5_000;
/** Actions remembered, so one that comes again is not done twice. */
const REMEMBERED = 500;

type Controls = {
  pause: (sessionId: number) => void;
  resume: (sessionId: number) => void;
};

/** What runs, as the iPhone shows it. Games a shelf keeps out of Now Playing
 *  stay out there too. */
export function liveSessions(
  state: AppState,
  nowMs: number,
  notes: boolean,
): LiveSessionState[] {
  if (state.activeSessions.length === 0) return [];
  const identity = personalGameIdentity(state);
  const hidden = hiddenGameKeys(
    state.gameJournals,
    state.personalShelves,
    identity,
    "nowPlaying",
  );
  return state.activeSessions
    .filter((session) => !hidden.has(identity(session)))
    .map((session) => {
      const tallies = sessionTallies(state, session);
      return {
        id: session.id,
        gameName: session.gameName,
        coverUrl: session.coverUrl,
        playedMs: Math.round(playedMs(session, nowMs)),
        paused: session.pausedAt !== undefined,
        ...(session.pausedAt && session.pauseKind
          ? { pauseKind: session.pauseKind }
          : {}),
        ...(session.console ? { console: session.console } : {}),
        ...(session.timer ? { timer: true as const } : {}),
        counters: orderedCounters(getGameJournal(state, session)).map(
          (counter) => ({
            id: counter.id,
            name: counterName(counter),
            shown: counter.shown,
            count: session.counts?.[counter.id] ?? 0,
            total: tallies.get(counter.id)?.all ?? 0,
          }),
        ),
        ...(notes && session.note ? { note: session.note } : {}),
      };
    });
}

/** The same text while only time goes by. */
function picture(state: AppState, sessions: readonly LiveSessionState[]) {
  return JSON.stringify(
    sessions.map(({ playedMs: _playedMs, ...session }) => {
      const active = state.activeSessions.find((it) => it.id === session.id);
      return {
        ...session,
        from: active && countFromMs(active),
        pausedAt: active?.pausedAt,
      };
    }),
  );
}

export function createPhoneCompanion(server: LiveServer, controls: Controls) {
  let stopped = false;
  /** The last picture the server took; null: it holds nothing of this PC. */
  let told: string | null = null;
  /** Until when nothing is asked, because no iPhone is there. */
  let quietUntil = 0;
  let wanted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timerAt = Infinity;
  let sending: Promise<void> | null = null;
  let lastSentAt = 0;
  let listening = false;
  /** Done here, and not yet said to the server. */
  const applied = new Set<string>();
  const seen = new Set<string>();

  const signedIn = () => useAccount.getState().session !== null;
  const notes = () => useAccount.getState().session?.holds?.notes === true;

  /** Looks at what runs again in `ms`, or earlier if that is planned. */
  function soon(ms: number) {
    const at = Date.now() + ms;
    if (stopped || at >= timerAt) return;
    clearTimeout(timer);
    timerAt = at;
    timer = setTimeout(() => {
      timerAt = Infinity;
      void send();
    }, ms);
  }

  /** One request at a time; a change during it is looked at afterwards. */
  function send(): Promise<void> {
    sending ??= tell().finally(() => {
      sending = null;
    });
    return sending;
  }

  async function tell() {
    if (stopped || !signedIn()) return;
    const now = Date.now();
    let state = useAppStore.getState();
    let sessions = liveSessions(state, now, notes());
    if (sessions.length === 0 && told === null) return;
    if (now < quietUntil) return soon(quietUntil - now);
    try {
      if (!wanted) {
        wanted = (await server.liveWanted()).wanted;
        if (!wanted) return rest(ASK_AGAIN_MS);
        state = useAppStore.getState();
        sessions = liveSessions(state, Date.now(), notes());
        if (sessions.length === 0) return;
      }
      const next = picture(state, sessions);
      if (
        next === told &&
        applied.size === 0 &&
        Date.now() - lastSentAt < HEARTBEAT_MS
      ) {
        return soon(lastSentAt + HEARTBEAT_MS - Date.now());
      }
      const done = [...applied];
      const answer = await server.liveState({ sessions, applied: done });
      lastSentAt = Date.now();
      for (const opId of done) applied.delete(opId);
      if (!answer.wanted) return rest(ASK_AGAIN_MS);
      told = sessions.length > 0 ? next : null;
      if (told === null) return;
      void listen();
      const after = useAppStore.getState();
      const changed =
        picture(after, liveSessions(after, Date.now(), notes())) !== told;
      soon(changed ? SEND_PAUSE_MS : HEARTBEAT_MS);
    } catch (error) {
      if (
        error instanceof AccountApiError &&
        (error.status === 404 || error.status === 401 || error.status === 403)
      ) {
        // An older server, or a sign-in that ended: the sync tells the player.
        return rest(error.status === 404 ? ASK_LATER_MS : ASK_AGAIN_MS);
      }
      soon(RETRY_MS);
    }
  }

  function rest(ms: number) {
    wanted = false;
    told = null;
    quietUntil = Date.now() + ms;
    soon(ms);
  }

  /** Waits for what the player does on the iPhone, as long as it is told
   *  what runs. */
  async function listen() {
    if (listening) return;
    listening = true;
    try {
      while (!stopped && told !== null) {
        try {
          const { actions } = await server.liveActions();
          if (stopped) return;
          for (const action of actions) take(action);
          if (actions.length > 0) {
            // Said at once: until then the server gives the same ones again.
            await sending;
            await send();
            if (applied.size > 0) await pause(RETRY_MS);
          }
        } catch {
          await pause(RETRY_MS);
        }
      }
    } finally {
      listening = false;
    }
  }

  const pause = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  function take(action: LiveAction) {
    applied.add(action.opId);
    if (seen.has(action.opId)) return;
    seen.add(action.opId);
    if (seen.size > REMEMBERED) {
      const [oldest] = seen;
      seen.delete(oldest);
    }
    switch (action.type) {
      case "count":
        return countFromPhone(action.sessionId, action.counterId, action.delta);
      case "pause":
        return controls.pause(action.sessionId);
      case "resume":
        return controls.resume(action.sessionId);
      case "note":
        useAppStore.getState().setSessionNote(action.sessionId, action.text);
        return;
      // A newer iPhone app can do more: said as done, so it does not wait.
    }
  }

  const unsubscribe = [
    useAppStore.subscribe((state, before) => {
      if (
        state.activeSessions !== before.activeSessions ||
        state.recentSessions !== before.recentSessions ||
        state.archivedCounts !== before.archivedCounts ||
        state.gameJournals !== before.gameJournals ||
        state.personalShelves !== before.personalShelves
      ) {
        // Nothing runs, nothing was told: nothing to do.
        if (state.activeSessions.length > 0 || told !== null) {
          soon(SEND_PAUSE_MS);
        }
      }
    }),
    useAccount.subscribe((state, before) => {
      if (state.session?.accountId === before.session?.accountId) return;
      // Another account, or none: it may have an iPhone, or not.
      wanted = false;
      told = null;
      quietUntil = 0;
      applied.clear();
      soon(SEND_PAUSE_MS);
    }),
  ];
  soon(SEND_PAUSE_MS);

  return {
    dispose() {
      stopped = true;
      clearTimeout(timer);
      for (const stop of unsubscribe) stop();
    },
  };
}

let companion: ReturnType<typeof createPhoneCompanion> | null = null;

export function initializePhoneCompanion(controls: Controls) {
  companion ??= createPhoneCompanion(liveServer, controls);
}

export function disposePhoneCompanion() {
  companion?.dispose();
  companion = null;
}
