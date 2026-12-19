import type { ClockFormat } from "@playcounter/shared";
import { AccountApiError } from "@playcounter/core/account/api";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import {
  journalHiddenIn,
  playthroughCompletionDates,
} from "@playcounter/core/personalLibrary";
import { publishPlayerCard } from "../account/playerCardStore";
import { HOLDS_EVERYTHING, savedFromRecords } from "@playcounter/core/account/records";
import { setAccountSession, useAccount } from "../account/session";
import { applyFormats, applyLanguage } from "../i18n";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { STORAGE_KEY } from "../persistence";
import { getGameJournal, useAppStore } from "../store";
import { hydrate } from "../tracker";
import { matchesShelf } from "../ui/LibraryOrganization";
import { create } from "zustand";
import { forgetRecords, keepRecords, keptRecords } from "./recordCache";
import {
  apiEndpoint,
  forgetSignIn,
  sessionFrom,
  webServer,
} from "./webAccount";

/* The library in the browser: the account's records, turned into the saved
 * data a PC would have, loaded the way the app loads at its start (hydrate),
 * so every number is counted by the app's own code (docs/web-library-plan.md). */

const COPY_AT_KEY = "playcounter:web:copy-at";

export type WebLibraryState = {
  /** The library is shown: from the copy or fresh from the account. */
  loaded: boolean;
  /** Asking the account for what changed. */
  loading: boolean;
  /** The last ask did not reach the account. */
  offline: boolean;
  /** When the shown library came from the account. */
  copyAt: string | null;
};

export const useWebLibrary = create<WebLibraryState>(() => ({
  loaded: false,
  loading: false,
  offline: false,
  copyAt: readCopyAt(),
}));

function readCopyAt() {
  try {
    return localStorage.getItem(COPY_AT_KEY);
  } catch {
    return null;
  }
}

/** The language and formats the account holds, as the last copy had them:
 *  read before the first paint. The browser's language before any copy. */
export function readCopySettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as {
      settings?: Record<string, unknown>;
    } | null;
    const settings = saved?.settings ?? {};
    return {
      language:
        typeof settings.language === "string" ? settings.language : undefined,
      formatRegion:
        typeof settings.formatRegion === "string"
          ? settings.formatRegion
          : null,
      clockFormat: (settings.clockFormat === "24h" ||
      settings.clockFormat === "12h"
        ? settings.clockFormat
        : "auto") as ClockFormat,
    };
  } catch {
    return {
      language: undefined,
      formatRegion: null,
      clockFormat: "auto" as ClockFormat,
    };
  }
}

/** Loads the saved data the way the app does at its start, then what the
 *  pages need beside it. */
function load() {
  hydrate();
  // Game details (banners, artworks) go to the API this page reaches. The
  // build's own address is "localhost" in development, which a phone in the
  // Wi-Fi does not reach (webAccount.ts, apiEndpoint).
  useAppStore.setState((current) => ({
    settings: { ...current.settings, apiEndpoint: apiEndpoint() },
  }));
  const state = useAppStore.getState();
  applyFormats(state.settings.formatRegion ?? null, state.settings.clockFormat);
  void applyLanguage(state.settings.language);
  // The player's card: the same games and facts My Games gives it.
  publishPlayerCard(
    buildPlayerCard(ownGamesFromState(state), (game) => {
      const journal = getGameJournal(state, { ...game, gameName: game.name });
      return {
        hidden: journalHiddenIn(journal, state.personalShelves, "all"),
        tier: journal.tier,
        tierPos: journal.tierPos,
        status: journal.status,
        statusAt: journal.statusAt,
        favorite: journal.favorite,
        completedAt: playthroughCompletionDates(journal),
        shelfIds: state.personalShelves
          .filter((shelf) =>
            matchesShelf(game, journal, shelf.id, state.personalShelves),
          )
          .map((shelf) => shelf.id),
      };
    }),
  );
  useWebLibrary.setState({ loaded: true });
}

/** The library as this browser last had it, at once. */
export function showCopy() {
  try {
    if (localStorage.getItem(STORAGE_KEY) === null) return;
  } catch {
    return;
  }
  load();
}

/** Asks the account what changed since the copy, and shows it. */
export async function refreshLibrary() {
  if (useWebLibrary.getState().loading) return;
  useWebLibrary.setState({ loading: true });
  try {
    const [kept] = await Promise.all([keptRecords(), refreshAccount()]);
    let after = kept.version;
    let holds = kept.holds;
    const changes = [];
    for (;;) {
      const page = await webServer.pull(after);
      changes.push(...page.records);
      holds = page.holds;
      after = page.hasMore
        ? (page.records.at(-1)?.version ?? page.version)
        : page.version;
      if (!page.hasMore) break;
    }
    const fresh = !useWebLibrary.getState().loaded;
    const changed = changes.length > 0 || holds !== kept.holds;
    await keepRecords(changes, after, holds);
    if (changed || fresh) {
      const { records } = await keptRecords();
      const saved = savedFromRecords(records, {}, {
        holds: holds ?? HOLDS_EVERYTHING,
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      load();
    }
    const copyAt = new Date().toISOString();
    try {
      localStorage.setItem(COPY_AT_KEY, copyAt);
    } catch {
      // The time is only shown while offline.
    }
    useWebLibrary.setState({ loading: false, offline: false, copyAt });
  } catch (error) {
    useWebLibrary.setState({ loading: false, offline: true });
    // The sign-in ended (signed out from a PC, or three months away).
    if (error instanceof AccountApiError && error.status === 401) {
      await forgetLibrary();
    }
  }
}

/** Who the player is, as the account says now: name, title, "since", the
 *  helper count. */
async function refreshAccount() {
  const [account, contributions] = await Promise.all([
    webServer.account(),
    webServer.contributions().catch(() => null),
  ]);
  if (useAccount.getState().session) {
    setAccountSession(sessionFrom(account.account, account.device));
  }
  if (contributions) {
    useAppStore.setState({
      contributionCounts: contributions.counts,
      emulatorContributionCounts: contributions.emulator?.counts,
    });
  }
}

/** Signs this browser out: the server forgets its sign-in, the browser its
 *  copy of the library. */
export async function signOut() {
  try {
    await webServer.signOut();
  } catch {
    // Signed out here all the same; the server ends it after three months.
  }
  await forgetLibrary();
}

async function forgetLibrary() {
  forgetSignIn();
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(COPY_AT_KEY);
  } catch {
    // Nothing kept then.
  }
  await forgetRecords().catch(() => undefined);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useWebLibrary.setState({ loaded: false, loading: false, offline: false, copyAt: null });
}
