import { usePersonalLibraryApi } from "./PersonalLibraryContext";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  gameStatusLabel,
  type GameStatus,
  type GameTier,
} from "@playcounter/core/personalLibrary";
import { type GameIdentityRef } from "../store";
import { assignShelf } from "./libraryGameDrag";
import { getT } from "../i18n";

const t = getT("myGames");

type SelectableGame = GameIdentityRef & { name: string };

export function librarySelectionKey(game: GameIdentityRef) {
  return game.igdbId !== undefined
    ? `igdb#${game.igdbId}`
    : `${game.source ?? "unknown"}:${game.gameId}`;
}

export function useLibrarySelection(
  games: readonly SelectableGame[],
  scope: string,
  enabled: boolean,
) {
  const libraryApi = usePersonalLibraryApi();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRestore = useRef<{ element: HTMLElement; top: number } | null>(
    null,
  );
  const restoreFocus = useRef(false);
  const [active, setActive] = useState(false);
  const [selection, setSelection] = useState(() => ({
    scope,
    keys: new Set<string>(),
    anchor: null as string | null,
  }));
  // My Games builds its list again whenever one game in it changes. With the
  // same games in the same order the keys stay the same array, so what is
  // made from them (the selection, select all) is not made again.
  const lastKeys = useRef<string[]>([]);
  const keys = useMemo(() => {
    const next = games.map(librarySelectionKey);
    const last = lastKeys.current;
    if (
      last.length === next.length &&
      last.every((key, index) => key === next[index])
    ) {
      return last;
    }
    lastKeys.current = next;
    return next;
  }, [games]);
  const available = useMemo(() => new Set(keys), [keys]);
  const selected = useMemo(
    () =>
      new Set(
        active && enabled && selection.scope === scope
          ? [...selection.keys].filter((key) => available.has(key))
          : [],
      ),
    [active, enabled, selection, scope, available],
  );
  const selectedGames = useMemo(
    () =>
      games
        .filter((game) => selected.has(librarySelectionKey(game)))
        .map((game) => ({
          gameId: game.gameId,
          source: game.source,
          igdbId: game.igdbId,
          gameName: game.name,
          coverUrl: game.coverUrl,
        })),
    [games, selected],
  );

  // A changed search/source/shelf starts a fresh selection. Removed or filtered
  // games must not stay selected invisibly, or reappear selected later.
  useEffect(() => {
    setSelection((current) => {
      if (current.scope !== scope || !enabled)
        return { scope, keys: new Set(), anchor: null };
      if ([...current.keys].every((key) => available.has(key))) return current;
      return {
        ...current,
        keys: new Set([...current.keys].filter((key) => available.has(key))),
        anchor:
          current.anchor && available.has(current.anchor)
            ? current.anchor
            : null,
      };
    });
    if (!enabled) setActive(false);
  }, [scope, available, enabled]);

  useLayoutEffect(() => {
    if (scrollRestore.current) {
      const { element, top } = scrollRestore.current;
      element.scrollTop = top;
      scrollRestore.current = null;
    }
    if (restoreFocus.current) {
      restoreFocus.current = false;
      // Applying a status can remove every matching game and disable Select.
      // The search field sits in the title bar, outside the library root.
      const target =
        rootRef.current?.querySelector<HTMLElement>(
          "[data-library-select]:not(:disabled)",
        ) ??
        document.querySelector<HTMLElement>(
          '[role="search"] [placeholder="Search games..."]',
        );
      target?.focus({ preventScroll: true });
    }
  });

  const clear = useCallback(() => {
    setSelection({ scope, keys: new Set(), anchor: null });
  }, [scope]);
  const finish = useCallback(() => {
    restoreFocus.current = true;
    setActive(false);
    clear();
  }, [clear]);

  useEffect(() => {
    if (!active || !enabled) return;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        event.defaultPrevented ||
        libraryApi.getState().activeView !== "games" ||
        document.querySelector('[role="dialog"], [role="menu"]')
      )
        return;
      event.preventDefault();
      finish();
    };
    // Clicking empty space can leave focus outside the library's React root.
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [active, enabled, finish, libraryApi]);
  const toggleMode = () => {
    if (active) finish();
    else if (enabled) {
      clear();
      setActive(true);
    }
  };
  // The list toggleGame works on, read when a card is clicked. So the
  // function itself never changes, and a list that is sorted anew or gets
  // another game does not draw every card again for it.
  const shown = useRef({ keys, available, scope });
  useLayoutEffect(() => {
    shown.current = { keys, available, scope };
  }, [keys, available, scope]);
  const toggleGame = useCallback((key: string, range: boolean) => {
    const { keys, available, scope } = shown.current;
    if (!available.has(key)) return;
    setSelection((current) => {
      const next = new Set(
        current.scope === scope
          ? [...current.keys].filter((entry) => available.has(entry))
          : [],
      );
      const anchor = current.scope === scope ? current.anchor : null;
      const start = anchor ? keys.indexOf(anchor) : -1;
      if (range && start !== -1) {
        const end = keys.indexOf(key);
        for (const entry of keys.slice(
          Math.min(start, end),
          Math.max(start, end) + 1,
        ))
          next.add(entry);
      } else if (next.has(key)) next.delete(key);
      else next.add(key);
      return {
        scope,
        keys: next,
        anchor: range && start !== -1 ? anchor : key,
      };
    });
  }, []);
  const selectAll = useCallback(() => {
    setSelection({ scope, keys: new Set(keys), anchor: null });
  }, [keys, scope]);

  function rememberScroll() {
    const element = rootRef.current?.closest<HTMLElement>(
      "[data-controller-content]",
    );
    if (element) scrollRestore.current = { element, top: element.scrollTop };
  }
  function applyStatus(status: GameStatus | null) {
    if (!selected.size) return;
    rememberScroll();
    const changes = libraryApi
      .getState()
      .setGameStatuses(selectedGames, status);
    const count = changes.length;
    libraryApi.getState().addToast({
      tone: count ? "success" : "info",
      title: count
        ? status
          ? t("{{count}} games marked {{gameStatus}}", {
              count,
              gameStatus: gameStatusLabel(status),
            })
          : t("Status cleared for {{count}} games", { count })
        : status
          ? t("Selected games are already marked {{gameStatus}}", {
              gameStatus: gameStatusLabel(status),
            })
          : t("Selected games already have no status"),
    });
    finish();
  }
  function applyTier(tier: GameTier | null) {
    if (!selected.size) return;
    rememberScroll();
    const count = libraryApi.getState().setGameTiers(selectedGames, tier);
    libraryApi.getState().addToast({
      tone: count ? "success" : "info",
      title: count
        ? tier
          ? t("Tier {{tier}} set for {{count}} games", { count, tier })
          : t("Tier cleared for {{count}} games", { count })
        : tier
          ? t("Selected games already have tier {{tier}}", { tier })
          : t("None of the selected games have a tier."),
    });
    finish();
  }
  function applyShelf(shelfId: string) {
    if (!selected.size) return;
    rememberScroll();
    const blocked = assignShelf(
      selectedGames,
      shelfId,
      libraryApi.getState(),
      libraryApi.getState,
    );
    if (blocked)
      libraryApi.getState().addToast({
        tone: "info",
        title: blocked.title,
        detail: blocked.detail,
      });
    finish();
  }
  /** The New shelf dialog; saving it ends the selection, closing it doesn't. */
  function newShelf() {
    if (!selected.size) return;
    libraryApi.getState().openNewShelf({
      games: selectedGames,
      onSaved: () => {
        rememberScroll();
        finish();
      },
    });
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!active || !enabled || event.defaultPrevented) return;
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      !event.currentTarget.contains(target) ||
      target.closest(
        'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]',
      )
    )
      return;
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "a"
    ) {
      event.preventDefault();
      selectAll();
    }
  }

  return {
    rootRef,
    active: active && enabled,
    selected,
    selectedGames,
    toggleMode,
    toggleGame,
    selectAll,
    clear,
    finish,
    applyStatus,
    applyTier,
    applyShelf,
    newShelf,
    onKeyDown,
  };
}
