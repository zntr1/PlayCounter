import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getT } from "./i18n";
import { igdbTerm } from "./igdbTerms";
import { searchLibraryGames } from "./library/gameLookup";
import { addGameWithoutFile } from "./library/manualAdd";
import { inMyGames, myGamesKeys } from "./library/myGamesKeys";
import { nativeText } from "./nativeText";
import {
  GAME_STATUSES,
  gameStatusLabel,
  type GameStatus,
} from "@playcounter/core/personalLibrary";
import { currentPlatform } from "./platform";
import { boxLook } from "./quickNote";
import {
  useAppStore,
  type GameIdentityRef,
  type GameMetadata,
} from "./store";
import { linkServerKnownFiles } from "./tracker";

const t = getT("overlays");
const tDialogs = getT("dialogs");
const tSettings = getT("settings");
const tMyGames = getT("myGames");

/* Quick add (docs/quick-add-plan.md) ─────────────────────────────────────────
   The hotkey opens the note box window as a search box. The box only shows
   and sends: the main window searches, tells it which results are already in
   My Games, and adds the picked game the way Add game does without a file.
   The box remembers the status and shelves of its last pick: the game gets
   them, and a game already in My Games gets them too. */

export const QUICK_ADD_SEARCH_EVENT = "playcounter:quick-add-search";
export const QUICK_ADD_PICK_EVENT = "playcounter:quick-add-pick";

/** A search result as the box shows it. */
export type QuickAddGame = {
  igdbId: number;
  name: string;
  coverUrl: string | null;
  releaseYear: number | null;
  platforms?: string[];
  /** Already in My Games: the box says so instead of adding it. */
  inLibrary: boolean;
};

/** The main window's answer to a search, or to a pick. `updated`: the game
 *  was already in My Games and got the chosen status or shelves. */
export type QuickAddReply =
  | { kind: "results"; query: string; games: QuickAddGame[] }
  | { kind: "error"; query: string; message: string }
  | { kind: "added"; igdbId: number }
  | { kind: "updated"; igdbId: number }
  | { kind: "already"; igdbId: number };

/** What a picked game gets besides being in My Games. */
export type QuickAddChoice = {
  status: GameStatus | null;
  shelfIds: string[];
};

/** A shelf the box offers: only shelves filled by hand. */
export type QuickAddShelf = { id: string; name: string };

/** The box's "Add as": the last choice and the shelves to choose from. */
export type QuickAddAs = QuickAddChoice & { shelves: QuickAddShelf[] };

export type QuickAddLabel =
  | "Quick add game"
  | "Search by game title or IGDB ID"
  | "Search results"
  | "Searching…"
  | "In your library"
  | "{{name}} is already in your library."
  | "No matching games found. Try the English title or another spelling."
  | "Cancel"
  | "Add game"
  | "{{name}} added"
  | "It's in My Games now."
  | "{{name}} updated"
  | "It was already in My Games."
  | "Update game"
  | "Add"
  | "Add as"
  | "No status"
  | "No shelf"
  | "Shelves that fill themselves from filters aren't listed."
  | "search, then add"
  | "pick"
  | "close"
  | "Mobile"
  | "Web"
  | (typeof GAME_STATUSES)[GameStatus];

/** What the box gets. It has no i18n of its own: its texts come along, keyed
 *  by their English. */
export type QuickAddPayload = {
  quickAdd: true;
  labels: Partial<Record<QuickAddLabel, string>>;
  monitor?: string | null;
  locale?: string | null;
  theme: "dark" | "light";
  accentColor: string | null;
  reducedMotion: boolean;
  addAs: QuickAddAs;
};

function quickAddLabels(): Record<QuickAddLabel, string> {
  return {
    "Quick add game": tSettings("Quick add game"),
    "Search by game title or IGDB ID": tDialogs(
      "Search by game title or IGDB ID",
    ),
    "Search results": tDialogs("Search results"),
    "Searching…": tDialogs("Searching…"),
    "In your library": tDialogs("In your library"),
    // The box fills in the name itself.
    "{{name}} is already in your library.": tDialogs(
      "{{name}} is already in your library.",
      { name: "{{name}}" },
    ),
    "No matching games found. Try the English title or another spelling.":
      tDialogs(
        "No matching games found. Try the English title or another spelling.",
      ),
    Cancel: t("Cancel"),
    "Add game": tDialogs("Add game"),
    "{{name}} added": tDialogs("{{name}} added", { name: "{{name}}" }),
    "It's in My Games now.": t("It's in My Games now."),
    "{{name}} updated": t("{{name}} updated", { name: "{{name}}" }),
    "It was already in My Games.": t("It was already in My Games."),
    "Update game": t("Update game"),
    Add: t("Add"),
    "Add as": t("Add as"),
    "No status": tMyGames("No status"),
    "No shelf": t("No shelf"),
    "Shelves that fill themselves from filters aren't listed.": t(
      "Shelves that fill themselves from filters aren't listed.",
    ),
    "search, then add": t("search, then add"),
    pick: t("pick"),
    close: t("close"),
    Mobile: igdbTerm("Mobile"),
    Web: igdbTerm("Web"),
    ...Object.fromEntries(
      (Object.keys(GAME_STATUSES) as GameStatus[]).map((status) => [
        GAME_STATUSES[status],
        gameStatusLabel(status),
      ]),
    ),
  } as Record<QuickAddLabel, string>;
}

/** Where the last pick's status and shelves are kept on this PC. */
const CHOICE_KEY = "playcounter:quick-add-choice";

/** The shelves a game can be put on by hand: filter shelves fill themselves. */
function handShelves(): QuickAddShelf[] {
  return useAppStore
    .getState()
    .personalShelves.filter((shelf) => !shelf.filters)
    .map(({ id, name }) => ({ id, name }));
}

/** The choice with what no longer exists left out. */
function cleanChoice(
  choice: Partial<QuickAddChoice> | null | undefined,
  shelves: readonly QuickAddShelf[],
): QuickAddChoice {
  const status =
    typeof choice?.status === "string" &&
    Object.hasOwn(GAME_STATUSES, choice.status)
      ? choice.status
      : null;
  const ids = Array.isArray(choice?.shelfIds) ? choice.shelfIds : [];
  return {
    status,
    shelfIds: [...new Set(ids)].filter((id) =>
      shelves.some((shelf) => shelf.id === id),
    ),
  };
}

function rememberedChoice(shelves: readonly QuickAddShelf[]) {
  let saved: Partial<QuickAddChoice> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? "null");
  } catch {
    saved = null;
  }
  return cleanChoice(saved, shelves);
}

function rememberChoice(choice: QuickAddChoice) {
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch (error) {
    console.error("quick add choice not saved", error);
  }
}

/** The quick add hotkey: the box over whatever is in front, game or not. */
export function openQuickAdd() {
  if (currentPlatform() === "macos") return;
  const payload: QuickAddPayload = {
    quickAdd: true,
    labels: quickAddLabels(),
    ...boxLook(),
    addAs: (() => {
      const shelves = handShelves();
      return { ...rememberedChoice(shelves), shelves };
    })(),
  };
  void invoke("quick_note_open", { payload }).catch((error) =>
    console.error("quick add failed to open", error),
  );
}

function reply(next: QuickAddReply) {
  return invoke("quick_add_reply", { reply: next }).catch((error) =>
    console.error("quick add reply failed", error),
  );
}

let searchController: AbortController | null = null;
/** The last search's games, for the pick that follows it. */
let lastResults: GameMetadata[] = [];

/** The same search as Add game. A newer search cancels this one. */
export async function searchQuickAdd(query: string) {
  searchController?.abort();
  const controller = new AbortController();
  searchController = controller;
  try {
    const games = await searchLibraryGames(
      useAppStore.getState().settings.apiEndpoint,
      query,
      { signal: controller.signal, mainGamesAndRemastersOnly: false },
    );
    if (controller.signal.aborted) return;
    lastResults = games;
    const keys = myGamesKeys(useAppStore.getState());
    await reply({
      kind: "results",
      query,
      games: games.map((game) => ({
        // Every search result has one: parseLibraryGameMetadata refuses
        // a game without it.
        igdbId: game.igdbId!,
        name: game.name,
        coverUrl: game.coverUrl || null,
        releaseYear: game.releaseYear ?? null,
        ...(game.platforms?.length ? { platforms: game.platforms } : {}),
        inLibrary: inMyGames(keys, game),
      })),
    });
  } catch (error) {
    if (controller.signal.aborted) return;
    await reply({
      kind: "error",
      query,
      message: nativeText(
        error instanceof Error ? error.message : String(error),
      ),
    });
  }
}

/** The status, and the shelves added to (never taken off). */
function applyChoice(game: GameMetadata, choice: QuickAddChoice) {
  const ref: GameIdentityRef = {
    gameId: game.id,
    source: game.source,
    igdbId: game.igdbId,
  };
  const state = useAppStore.getState();
  if (choice.status) state.setGameStatuses([ref], choice.status);
  for (const shelfId of choice.shelfIds) state.addGamesToShelf([ref], shelfId);
}

/** Adds the picked game like Add game without a file, with the chosen status
 *  and shelves, and links the files the server knows for it. A game already
 *  in My Games only gets the choice; with nothing chosen it stays as it is.
 *  The choice is remembered for the next box. */
export async function pickQuickAdd(igdbId: number, picked: QuickAddChoice) {
  const game = lastResults.find((found) => found.igdbId === igdbId);
  if (!game) return;
  const choice = cleanChoice(picked, handShelves());
  rememberChoice(choice);
  const nothing = choice.status === null && choice.shelfIds.length === 0;
  if (
    inMyGames(myGamesKeys(useAppStore.getState()), game) ||
    !addGameWithoutFile(game)
  ) {
    if (nothing) {
      await reply({ kind: "already", igdbId });
      return;
    }
    applyChoice(game, choice);
    await reply({ kind: "updated", igdbId });
    return;
  }
  applyChoice(game, choice);
  await reply({ kind: "added", igdbId });
  await linkServerKnownFiles(game);
}

let lifecycle: { disposed: boolean; unlisten?: UnlistenFn } | null = null;

/** Answers what the box sends. */
export function initializeQuickAdd() {
  if (lifecycle) return;
  const state: { disposed: boolean; unlisten?: UnlistenFn } = {
    disposed: false,
  };
  lifecycle = state;
  void Promise.all([
    listen<{ query: string }>(QUICK_ADD_SEARCH_EVENT, ({ payload }) => {
      if (!state.disposed) void searchQuickAdd(payload.query);
    }),
    listen<{ igdbId: number } & Partial<QuickAddChoice>>(
      QUICK_ADD_PICK_EVENT,
      ({ payload }) => {
        if (!state.disposed)
          void pickQuickAdd(payload.igdbId, {
            status: payload.status ?? null,
            shelfIds: payload.shelfIds ?? [],
          });
      },
    ),
  ])
    .then((handlers) => {
      const unlisten = () => handlers.forEach((handler) => handler());
      if (state.disposed) unlisten();
      else state.unlisten = unlisten;
    })
    .catch((error) => console.error("quick add listener failed", error));
}

export function disposeQuickAdd() {
  if (!lifecycle) return;
  lifecycle.disposed = true;
  lifecycle.unlisten?.();
  lifecycle = null;
  searchController?.abort();
  searchController = null;
}
