import { AccountApiError } from "@playcounter/core/account/api";
import { buildPlayerCard } from "@playcounter/core/account/playerCard";
import {
  journalHiddenIn,
  playthroughCompletionDates,
} from "@playcounter/core/personalLibrary";
import { publishPlayerCard, usePlayerCard } from "../account/playerCardStore";
import {
  HOLDS_EVERYTHING,
  savedFromRecords,
} from "@playcounter/core/account/records";
import { useAccount } from "../account/session";
import { applyFormats, applyLanguage } from "../i18n";
import { ownGamesFromState } from "@playcounter/core/library/ownGames";
import { getGameJournal, useAppStore, useToolUsage } from "../store";
import { hydrate } from "../tracker";
import { matchesShelf } from "../ui/LibraryOrganization";
import { create } from "zustand";
import { resetWebView } from "./state";
import {
  forgetRecords,
  keepRecords,
  keptRecords,
  type Kept,
} from "./recordCache";
import {
  apiEndpoint,
  forgetSignIn,
  sessionFrom,
  webServer,
  webOwner,
} from "./webAccount";

/* The library in the browser: the account's records, turned into the saved
 * data a PC would have, loaded the way the app loads at its start (hydrate),
 * so every number is counted by the app's own code (docs/web-library-plan.md). */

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
  copyAt: null,
}));

function clearLibrary() {
  resetWebView();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useToolUsage.setState(useToolUsage.getInitialState(), true);
  usePlayerCard.setState({ card: null });
  useWebLibrary.setState(useWebLibrary.getInitialState(), true);
}

// Every transition passes through null, including sign-ins in another tab.
useAccount.subscribe(({ session }) => {
  if (!session) clearLibrary();
});
void forgetRecords().catch(() => undefined);

function load({ records, holds, copyAt }: Kept) {
  const saved = savedFromRecords(
    records,
    {},
    { holds: holds ?? HOLDS_EVERYTHING },
  );
  hydrate({ webCopy: saved });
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
  useWebLibrary.setState({ loaded: true, copyAt });
}

/** Read the copy even offline. Only the same sign-in may use its cursor. */
export async function refreshLibrary() {
  const owner = webOwner();
  if (!owner || useWebLibrary.getState().loading) return;
  useWebLibrary.setState({ loading: true });
  try {
    const kept = await keptRecords(owner);
    if (owner !== webOwner()) return;
    if (kept.copyAt && kept.copyAt !== useWebLibrary.getState().copyAt)
      load(kept);
    const [account, contributions] = await Promise.all([
      webServer.account(),
      webServer.contributions().catch(() => null),
    ]);
    if (owner !== webOwner()) return;
    if (account.account.id !== useAccount.getState().session?.accountId) {
      await forgetLibrary();
      return;
    }
    useAccount.setState({
      session: sessionFrom(account.account, account.device),
    });
    let after = kept.version;
    let holds = kept.holds;
    const changes = [];
    for (;;) {
      const page = await webServer.pull(after);
      if (owner !== webOwner()) return;
      changes.push(...page.records);
      holds = page.holds;
      after = page.hasMore
        ? (page.records.at(-1)?.version ?? page.version)
        : page.version;
      if (!page.hasMore) break;
    }
    const copyAt = await keepRecords(owner, changes, after, holds);
    if (owner !== webOwner()) return;
    // A routine refresh with no changes only advances the offline timestamp.
    // If another tab won the write, read back its newer records instead.
    if (
      copyAt &&
      kept.copyAt &&
      changes.length === 0 &&
      holds?.notes === kept.holds?.notes &&
      holds?.softwareTime === kept.holds?.softwareTime
    ) {
      useWebLibrary.setState({ copyAt });
    } else {
      const fresh = await keptRecords(owner);
      if (owner !== webOwner()) return;
      load(fresh);
    }
    if (contributions) {
      useAppStore.setState({
        contributionCounts: contributions.counts,
        emulatorContributionCounts: contributions.emulator?.counts,
      });
    }
    useWebLibrary.setState({ loading: false, offline: false });
  } catch (error) {
    if (owner !== webOwner()) return;
    useWebLibrary.setState({ loading: false, offline: true });
    if (error instanceof AccountApiError && error.status === 401) {
      await forgetLibrary();
    }
  }
}

export async function signOut() {
  // Capture the old token synchronously. Invalidate this generation before
  // waiting for either the server or the browser to finish cleaning up.
  const remote = webServer.signOut().catch(() => undefined);
  await Promise.all([forgetLibrary(), remote]);
}

async function forgetLibrary() {
  forgetSignIn();
  await forgetRecords().catch(() => undefined);
}
