import type { Session } from "@playcounter/shared";
import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { ownGamesFromState, type GameSummary } from "@playcounter/core/library/ownGames";
import type { GameStatus, GameTier } from "@playcounter/core/personalLibrary";
import { getGameJournal, useAppStore } from "../store";

/* What the web library's pages read: the games as My Games counts them, and
 * the page's own choices (tab, open game, sort and filters). */

/** The games as My Games has them, built again when the library changes. */
export function useOwnGames() {
  const state = useAppStore();
  return useMemo(() => ownGamesFromState(state), [state]);
}

export function useJournalOf() {
  const state = useAppStore();
  return useMemo(() => {
    const cache = new Map<GameSummary, ReturnType<typeof getGameJournal>>();
    return (game: GameSummary) => {
      let journal = cache.get(game);
      if (!journal) {
        journal = getGameJournal(state, { ...game, gameName: game.name });
        cache.set(game, journal);
      }
      return journal;
    };
  }, [state]);
}

/** A game's key on this page: the one History uses for it. */
export function gameKey(game: GameSummary) {
  return game.historyGameKey ?? `${game.source ?? "null"}:${game.gameId}`;
}

const aliasKey = (gameId: number, source: string | null | undefined) =>
  `${source ?? "null"}:${gameId}`;

/** The game a session counts for, by the names My Games gave the game. */
export function useGameOfSession() {
  const games = useOwnGames();
  return useMemo(() => {
    const byAlias = new Map<string, GameSummary>();
    for (const game of games) {
      for (const alias of game.aliases) {
        const key = aliasKey(alias.gameId, alias.source);
        if (!byAlias.has(key)) byAlias.set(key, game);
      }
    }
    return (session: Pick<Session, "gameId" | "source">) =>
      byAlias.get(aliasKey(session.gameId, session.source)) ?? null;
  }, [games]);
}

/** Whether the page is scrolled down further than `px`. */
export function useScrolledPast(px: number) {
  const [past, setPast] = useState(() => window.scrollY > px);
  useEffect(() => {
    const check = () => setPast(window.scrollY > px);
    window.addEventListener("scroll", check, { passive: true });
    check();
    return () => window.removeEventListener("scroll", check);
  }, [px]);
  return past;
}

const TEXT_INPUTS = new Set(["text", "search", "email", "number", "tel", "url", "password"]);

function isTextField(element: Element | null) {
  if (element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && TEXT_INPUTS.has(element.type);
}

/** Whether a text field has the focus, so a phone shows its keyboard. Bars
 *  fixed to the bottom of the screen ride up with the keyboard there: the
 *  page hides them while one types. */
export function useTyping() {
  const [typing, setTyping] = useState(() => isTextField(document.activeElement));
  useEffect(() => {
    const check = () => setTyping(isTextField(document.activeElement));
    // On focusout the next element has no focus yet: look once it has.
    const later = () => window.setTimeout(check, 0);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return typing;
}

export function toTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/** The search field of My Games. */
export const SEARCH_ID = "web-search";

/** Back to the search field, with the cursor in it. Focused in the tap
 *  itself: a phone opens its keyboard only then. */
export function goToSearch() {
  document.getElementById(SEARCH_ID)?.focus({ preventScroll: true });
  toTop();
}

export type Tab = "library" | "history" | "profile";

function tabFromHash(): Tab {
  const hash = location.hash.replace(/^#\/?/, "");
  return hash === "history" || hash === "profile" ? hash : "library";
}

export function useTab(): [Tab, (tab: Tab) => void] {
  const [tab, setTabState] = useState(tabFromHash);
  useEffect(() => {
    const changed = () => setTabState(tabFromHash());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  const setTab = (next: Tab) => {
    // The tab that is open: back to its top, as on a phone's own apps.
    if (next === tabFromHash()) return toTop();
    location.hash = next === "library" ? "#/" : `#/${next}`;
    window.scrollTo(0, 0);
  };
  return [tab, setTab];
}

/** The open game. Opening one adds a step to the browser's history, so the
 *  phone's Back closes it. */
export const useOpenGame = create<{ key: string | null }>(() => ({
  key: (history.state as { game?: string } | null)?.game ?? null,
}));

export function openGame(key: string) {
  if (useOpenGame.getState().key) history.replaceState({ game: key }, "");
  else history.pushState({ game: key }, "");
  useOpenGame.setState({ key });
}

export function closeGame() {
  if ((history.state as { game?: string } | null)?.game) history.back();
  else useOpenGame.setState({ key: null });
}

window.addEventListener("popstate", () => {
  useOpenGame.setState({
    key: (history.state as { game?: string } | null)?.game ?? null,
  });
});

export type SortKey = "recent" | "playtime" | "name" | "added";
export type View = {
  sort: SortKey;
  /** "all", "favorites" or a shelf's id. */
  shelf: string;
  statuses: GameStatus[];
  tiers: GameTier[];
};

const VIEW_KEY = "playcounter:web:view";
const DEFAULT_VIEW: View = {
  sort: "recent",
  shelf: "all",
  statuses: [],
  tiers: [],
};

function readView(): View {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null") as
      | Partial<View>
      | null;
    return { ...DEFAULT_VIEW, ...(saved ?? {}) };
  } catch {
    return DEFAULT_VIEW;
  }
}

/** Sort and filters: this browser's own, as display settings are each
 *  PC's. */
export const useView = create<View>(readView);

export function setView(change: Partial<View>) {
  useView.setState(change);
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(useView.getState()));
  } catch {
    // Kept until the page closes.
  }
}

export function resetWebView() {
  useOpenGame.setState({ key: null });
  useView.setState(DEFAULT_VIEW, true);
  if (history.state?.game) history.replaceState(null, "");
  try {
    localStorage.removeItem(VIEW_KEY);
  } catch {
    // No persistent view settings.
  }
}
