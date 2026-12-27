import type {
  EmulatorId,
  GameTimeToBeat,
  LibraryProviderId,
  Session,
} from "@playcounter/shared";
import {
  defaultPlaythroughCompletion,
  isFinishedGameStatus,
  playthroughSeconds,
  type GameJournal,
} from "@playcounter/core/personalLibrary";

/* HowLongToBeat ──────────────────────────────────────────────────────────────
   HowLongToBeat has no public API, so PlayCounter never talks to it. The
   numbers are IGDB's time to beat (through the PlayCounter API), the link to
   a game's HowLongToBeat page comes from Wikidata, and "Add my time" shows the
   player's own run and opens howlongtobeat.com in the browser, where they
   submit it themselves. See docs/howlongtobeat-plan.md. */

const HLTB_ORIGIN = "https://howlongtobeat.com";

const isHltbId = (hltbId?: number): hltbId is number =>
  hltbId !== undefined && Number.isSafeInteger(hltbId) && hltbId > 0;

/** The game's own HowLongToBeat page when its id is known, otherwise
 *  HowLongToBeat's search for the name. Encoded: the shell refuses spaces. */
export function howLongToBeatUrl(name: string, hltbId?: number) {
  return isHltbId(hltbId)
    ? `${HLTB_ORIGIN}/game/${hltbId}`
    : `${HLTB_ORIGIN}/?q=${encodeURIComponent(name.trim())}`;
}

/** HowLongToBeat's form for adding a time to one game. Undefined without the
 *  game's id: the form has no search. */
export function howLongToBeatSubmitUrl(hltbId?: number) {
  return isHltbId(hltbId) ? `${HLTB_ORIGIN}/submit/game/${hltbId}` : undefined;
}

/** The sessions of one run: a named playthrough's, or the default one's
 *  (sessions without a playthrough). The caller scopes them to the game. */
export function runSessions(
  gameSessions: readonly Session[],
  playthroughId: string | null,
) {
  return gameSessions.filter(
    (session) => (session.playthroughId ?? null) === playthroughId,
  );
}

/**
 * The hours of one playthrough: a named one's own sessions and archive. The
 * default playthrough gets everything the named ones do not have, so
 * imported launcher hours and manual adjustments count for it (unlike
 * defaultPlaythroughTime, which leaves them out on purpose).
 */
export function runSeconds({
  playthroughId,
  playthroughIds,
  gameSessions,
  archivedPlaythroughSeconds,
  gameTotalSeconds,
}: {
  playthroughId: string | null;
  playthroughIds: readonly string[];
  gameSessions: readonly Session[];
  archivedPlaythroughSeconds: Record<string, number>;
  gameTotalSeconds: number;
}) {
  if (playthroughId)
    return playthroughSeconds(
      playthroughId,
      gameSessions,
      archivedPlaythroughSeconds,
    );
  const namedSeconds = playthroughIds.reduce(
    (sum, id) =>
      sum + playthroughSeconds(id, gameSessions, archivedPlaythroughSeconds),
    0,
  );
  return Math.max(0, gameTotalSeconds - namedSeconds);
}

/** IGDB's three paces, shown with HowLongToBeat's names: Main story,
 *  Main + extras, Completionist. */
export const PACES = ["hastily", "normally", "completely"] as const;
export type Pace = (typeof PACES)[number];

const PACE_SECONDS = {
  hastily: "hastilySeconds",
  normally: "normallySeconds",
  completely: "completelySeconds",
} as const satisfies Record<Pace, keyof GameTimeToBeat>;

/** The paces IGDB has a number for, shortest first. */
export function timeToBeatMarks(time: GameTimeToBeat | undefined) {
  return PACES.flatMap((pace) => {
    const seconds = time?.[PACE_SECONDS[pace]];
    return typeof seconds === "number" && seconds > 0
      ? [{ pace, seconds }]
      : [];
  }).sort((left, right) => left.seconds - right.seconds);
}

export type TimeToBeatProgress =
  | {
      state: "playing";
      playedSeconds: number;
      nextPace: Pace;
      leftSeconds: number;
    }
  | { state: "past-all"; playedSeconds: number }
  | {
      state: "finished";
      playedSeconds: number;
      averageSeconds?: number;
      pace?: "completely";
    };

/** A run against the three marks: how far to the next one, or how it ended
 *  against the middle one (or Completionist for 100% completed). Null without
 *  any numbers. */
export function timeToBeatProgress(
  time: GameTimeToBeat | undefined,
  playedSeconds: number,
  finished: boolean,
  completed = false,
): TimeToBeatProgress | null {
  const marks = timeToBeatMarks(time);
  if (marks.length === 0) return null;
  const played = Math.max(0, playedSeconds);
  if (finished) {
    if (completed) {
      const average = time?.completelySeconds;
      return average && average > 0
        ? {
            state: "finished",
            playedSeconds: played,
            averageSeconds: average,
            pace: "completely",
          }
        : { state: "finished", playedSeconds: played, pace: "completely" };
    }
    const average = time?.normallySeconds;
    return average && average > 0
      ? { state: "finished", playedSeconds: played, averageSeconds: average }
      : { state: "finished", playedSeconds: played };
  }
  const next = marks.find((mark) => played < mark.seconds);
  return next
    ? {
        state: "playing",
        playedSeconds: played,
        nextPace: next.pace,
        leftSeconds: next.seconds - played,
      }
    : { state: "past-all", playedSeconds: played };
}

export type HltbRun = {
  /** Null for the default playthrough. */
  id: string | null;
  /** Null for the default playthrough: the UI names it in the app's language. */
  name: string | null;
  seconds: number;
  finished: boolean;
  /** Compare this run against IGDB's Completionist (100%) marker. */
  completed?: boolean;
  /** Explicit finish date, falling back to the last session for a game status. */
  finishedAt?: string;
  inferredFinishDate?: boolean;
  /** New sessions count towards this playthrough. */
  active: boolean;
  sessions: Session[];
};

/**
 * Every playthrough "Add your time" can be about. For older journals without
 * an explicit completion or reopening, the game's status can date a finish
 * to the last session. Omit an empty, inactive default with no finish date.
 */
export function hltbRuns({
  journal,
  gameSessions,
  archivedPlaythroughSeconds,
  gameTotalSeconds,
}: {
  journal: GameJournal;
  gameSessions: readonly Session[];
  archivedPlaythroughSeconds: Record<string, number>;
  gameTotalSeconds: number;
}): HltbRun[] {
  const named = journal.playthroughs.map(
    (playthrough): HltbRun => ({
      id: playthrough.id,
      name: playthrough.name,
      seconds: playthroughSeconds(
        playthrough.id,
        gameSessions,
        archivedPlaythroughSeconds,
      ),
      finished: Boolean(playthrough.completedAt),
      ...(playthrough.completedAt && playthrough.completion === "completed"
        ? { completed: true }
        : {}),
      finishedAt: playthrough.completedAt ?? undefined,
      active: journal.activePlaythroughId === playthrough.id,
      sessions: runSessions(gameSessions, playthrough.id),
    }),
  );
  const sessions = runSessions(gameSessions, null);
  const seconds = runSeconds({
    playthroughId: null,
    playthroughIds: journal.playthroughs.map(({ id }) => id),
    gameSessions,
    archivedPlaythroughSeconds,
    gameTotalSeconds,
  });
  // Once a run has its own completion, the library status must not also
  // finish later unassigned sessions or leftover imported hours.
  const date = journal.defaultPlaythrough?.completedAt;
  const inferred =
    date === undefined &&
    isFinishedGameStatus(journal.status) &&
    seconds > 0 &&
    !named.some((run) => run.finished);
  const finished = !!date || inferred;
  const completed =
    finished && defaultPlaythroughCompletion(journal) === "completed";
  const defaultRun: HltbRun = {
    id: null,
    name: journal.defaultPlaythrough?.name ?? null,
    seconds,
    finished,
    ...(completed ? { completed: true } : {}),
    finishedAt:
      date ?? (inferred ? runDates(sessions).lastPlayedAt : undefined),
    ...(inferred ? { inferredFinishDate: true } : {}),
    active: journal.activePlaythroughId === null,
    sessions,
  };
  return named.length === 0 || seconds > 0 || defaultRun.active || !!date
    ? [defaultRun, ...named]
    : named;
}

function lastActivityMs(run: HltbRun) {
  const times = [runDates(run.sessions).lastPlayedAt, run.finishedAt]
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter(Number.isFinite);
  return times.length > 0 ? Math.max(...times) : Number.NEGATIVE_INFINITY;
}

/**
 * The playthrough the tab starts on: the one played or finished last. That is
 * the active one while you play it, and the one you just finished right after
 * finishing it, although finishing makes the default playthrough active again.
 */
export function preferredRun(runs: readonly HltbRun[]) {
  let best: HltbRun | undefined;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const run of runs) {
    const ms = lastActivityMs(run);
    if (ms > bestMs || (ms === bestMs && run.active)) {
      best = run;
      bestMs = ms;
    }
  }
  return best ?? runs.find((run) => run.active) ?? runs[0];
}

/** HowLongToBeat's form asks for hours, minutes and seconds separately. */
export function splitDuration(totalSeconds: number) {
  const whole = Math.max(0, Math.floor(totalSeconds));
  return {
    hours: Math.floor(whole / 3_600),
    minutes: Math.floor((whole % 3_600) / 60),
    seconds: whole % 60,
  };
}

/** When a run was first and last played. Empty when its sessions are gone
 *  (counted in totals by an earlier version) or it only has imported hours. */
export function runDates(sessions: readonly Session[]): {
  startedAt?: string;
  lastPlayedAt?: string;
} {
  let startedAt: string | undefined;
  let lastPlayedAt: string | undefined;
  for (const session of sessions) {
    if (!startedAt || Date.parse(session.startedAt) < Date.parse(startedAt))
      startedAt = session.startedAt;
    const end = session.endedAt ?? session.startedAt;
    if (!lastPlayedAt || Date.parse(end) > Date.parse(lastPlayedAt))
      lastPlayedAt = end;
  }
  return {
    ...(startedAt ? { startedAt } : {}),
    ...(lastPlayedAt ? { lastPlayedAt } : {}),
  };
}

/* HowLongToBeat's own platform and store names (Playnite's HltbPlatform.cs
   and HltbStorefront.cs). Its form is English, so these stay English: the
   player picks the same words there. Undefined = PlayCounter can't tell, the
   player picks. */

const EMULATOR_PLATFORMS: Record<EmulatorId, string | undefined> = {
  dosbox: "PC",
  // GameCube or Wii.
  dolphin: undefined,
  pcsx2: "PlayStation 2",
  // Game Boy, Game Boy Color or Game Boy Advance; content keys drop the
  // file extension that would tell them apart.
  mgba: undefined,
  cemu: "Wii U",
  rpcs3: "PlayStation 3",
  ppsspp: "PlayStation Portable",
  duckstation: "PlayStation",
  ryujinx: "Nintendo Switch",
  eden: "Nintendo Switch",
  yuzu: "Nintendo Switch",
  suyu: "Nintendo Switch",
  azahar: "Nintendo 3DS",
  melonds: "Nintendo DS",
  xenia: "Xbox 360",
  shadps4: "PlayStation 4",
  bluestacks: "Mobile",
  project64: "Nintendo 64",
  snes9x: "Super Nintendo",
  mesen: undefined,
  vita3k: "PlayStation Vita",
  xemu: "Xbox",
  flycast: "Dreamcast",
  // By the game's console: RETROARCH_PLATFORMS.
  retroarch: undefined,
};

/** RetroArch's content keys start with the console. Left out: consoles that
 *  are two on HowLongToBeat (Game Boy and Color, GameCube and Wii). */
const RETROARCH_PLATFORMS: Partial<Record<string, string>> = {
  nes: "NES",
  snes: "Super Nintendo",
  n64: "Nintendo 64",
  gba: "Game Boy Advance",
  nds: "Nintendo DS",
  "3ds": "Nintendo 3DS",
  wiiu: "Wii U",
  vb: "Virtual Boy",
  gamewatch: "Game & Watch",
  ps1: "PlayStation",
  ps2: "PlayStation 2",
  ps3: "PlayStation 3",
  ps4: "PlayStation 4",
  psp: "PlayStation Portable",
  vita: "PlayStation Vita",
  xbox: "Xbox",
  xbox360: "Xbox 360",
  md: "Sega Mega Drive/Genesis",
  sms: "Sega Master System",
  gg: "Sega Game Gear",
  sg1000: "SG-1000",
  segacd: "Sega CD",
  "32x": "Sega 32X",
  saturn: "Sega Saturn",
  dc: "Dreamcast",
  pcfx: "NEC PC-FX",
  ngp: "Neo Geo Pocket",
  neogeocd: "Neo Geo CD",
  ws: "WonderSwan",
  atari2600: "Atari 2600",
  atari5200: "Atari 5200",
  atari7800: "Atari 7800",
  atari8bit: "Atari 8-bit Family",
  atarist: "Atari ST",
  lynx: "Atari Lynx",
  jaguar: "Atari Jaguar",
  "3do": "3DO",
  coleco: "ColecoVision",
  intellivision: "Intellivision",
  odyssey2: "Philips Videopac G7000",
  vectrex: "Vectrex",
  cdi: "Philips CD-i",
  arcade: "Arcade",
  dos: "PC",
  amiga: "Amiga",
  c64: "Commodore 64",
  vic20: "Commodore VIC-20",
  pet: "Commodore PET",
  msx: "MSX",
  zx81: "ZX81",
  spectrum: "ZX Spectrum",
  cpc: "Amstrad CPC",
  apple2: "Apple II",
  bbcmicro: "BBC Micro",
  mac: "Mac",
  pc98: "NEC PC-9801/21",
  x1: "Sharp X1",
  x68000: "Sharp X68000",
  fmtowns: "FM Towns",
};

/** `retroarch:rom:snes|chrono trigger (usa)` → "Super Nintendo". */
function retroArchPlatform(contentKey: string) {
  const system = /^retroarch:rom:([^|]+)\|/.exec(contentKey)?.[1] ?? "";
  return Object.hasOwn(RETROARCH_PLATFORMS, system)
    ? RETROARCH_PLATFORMS[system]
    : undefined;
}

function sessionPlatform(session: Session): string | undefined {
  if (session.origin === "playstation")
    return session.console === "PS4" ? "PlayStation 4" : "PlayStation 5";
  if (session.origin === "iphone") return "Mobile";
  if (session.emulator?.emulatorId === "retroarch")
    return retroArchPlatform(session.emulator.contentKey);
  if (session.emulator)
    return EMULATOR_PLATFORMS[session.emulator.emulatorId as EmulatorId];
  return "PC";
}

/** The platform a run was played on, the one with the most hours if several.
 *  PC for a run without sessions: imported hours come from PC launchers. */
export function hltbPlatform(sessions: readonly Session[]) {
  if (sessions.length === 0) return "PC";
  const seconds = new Map<string | undefined, number>();
  for (const session of sessions) {
    const platform = sessionPlatform(session);
    seconds.set(
      platform,
      (seconds.get(platform) ?? 0) + Math.max(0, session.durationSeconds ?? 0),
    );
  }
  let best: string | undefined;
  let bestSeconds = -1;
  for (const [platform, total] of seconds) {
    if (total > bestSeconds) {
      best = platform;
      bestSeconds = total;
    }
  }
  return best;
}

const STOREFRONTS: Record<LibraryProviderId, string | undefined> = {
  steam: "Steam",
  epic: "Epic Games",
  gog: "GOG",
  battlenet: "Battle.net",
  playstation: "PlayStation Store",
  // Nintendo eShop or a cartridge: Nintendo doesn't say which.
  nintendo: undefined,
  // Xbox Store, Microsoft Store or Xbox Game Pass.
  xbox: undefined,
};

/** The store a game came from, when it came from exactly one. */
export function hltbStorefront(providers: readonly LibraryProviderId[]) {
  const distinct = [...new Set(providers)];
  return distinct.length === 1 ? STOREFRONTS[distinct[0]] : undefined;
}
