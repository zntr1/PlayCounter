// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commitLibraryImports } from "../../library/commit";
import { buildLibraryImportCommit } from "../../library/importPlan";
import { addGameWithoutFile } from "../../library/manualAdd";
import { useAppStore } from "../../store";
import type { LibraryKnownExecutable, Session } from "@playcounter/shared";
import {
  applyKnownGameMatch,
  changeCustomGameLocally,
  findGameMatches,
  rejectFileForGame,
  reportSharedFile,
  removeOwnGameFile,
  reportNegativeMatch,
  submitLocalLinkToCommunity,
  suggestTrackedGameToCommunity,
} from "../../tracker";
import { LibraryTestShell } from "./libraryTestShell";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({ status: "empty" }),
}));

const DATE = "2026-09-28T12:00:00.000Z";
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // The tracker is mocked: each test starts with a clean call history.
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    activeView: "games",
    settings: {
      ...useAppStore.getState().settings,
      gameLaunchingEnabled: true,
      libraryCardSize: "grid",
      libraryShowShelves: false,
      // These are the list's cards; the New row is MyGamesNewRow.test.tsx.
      libraryShowNewRow: false,
    },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function card() {
  return container.querySelector(".game-library-card")!;
}

function cardButton(label: string) {
  return [...card().querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === label,
  );
}

it("offers Set launch file instead of Not launchable, with the Add game file check", async () => {
  addGameWithoutFile({
    id: 1,
    igdbId: 100,
    name: "Dragon Age: Inquisition",
    coverUrl: "",
    source: "igdb",
  });
  await act(() => root.render(<LibraryTestShell />));

  expect(card().textContent).not.toContain("Not launchable");
  const setFile = cardButton("Set launch file");
  expect(setFile).toBeDefined();
  await act(async () => setFile!.click());

  expect(document.body.textContent).toContain(
    "Pick the .exe that starts Dragon Age: Inquisition. PlayCounter tracks it too.",
  );
  // No search: the card's game is fixed, and a file is required.
  expect(document.querySelector('input[aria-label="Game title"]')).toBeNull();
  const confirm = [...document.querySelectorAll("button")].find(
    (button) =>
      button.textContent?.trim() === "Set launch file" &&
      !card().contains(button),
  );
  expect(confirm?.disabled).toBe(true);
});

it("offers Open in Xbox for an Xbox game without a known .exe", async () => {
  commitLibraryImports([
    buildLibraryImportCommit({
      provider: "xbox",
      now: DATE,
      scanned: {
        externalId: "9XBOX",
        playtimeSeconds: 3600,
        lastPlayedUnix: Date.parse(DATE) / 1000,
        installed: false,
        executables: [],
      },
      resolved: {
        key: "xbox:9XBOX",
        status: "resolved",
        game: {
          id: 2,
          igdbId: 200,
          source: "igdb",
          name: "Forza Horizon 5",
          coverUrl: "",
        },
        executables: [],
      },
    })!,
  ]);
  await act(() => root.render(<LibraryTestShell />));

  expect(cardButton("Open in Xbox")).toBeDefined();
  expect(cardButton("Set launch file")).toBeUndefined();
  expect(card().textContent).not.toContain("Not launchable");
});

async function openCardMenu() {
  await act(() =>
    card().dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 10,
        clientY: 10,
      }),
    ),
  );
}

async function openMatchingMenu() {
  await openCardMenu();
  const matching = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Matching",
  );
  expect(matching, "missing Matching").toBeDefined();
  await act(async () => matching!.click());
}

/** Opens Matching on the card menu and picks one of its actions. */
async function matchingAction(label: string) {
  await openMatchingMenu();
  const action = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === label,
  );
  expect(action, `missing ${label}`).toBeDefined();
  await act(async () => action!.click());
}

function menuText() {
  return document.body.textContent ?? "";
}

const DRAGON_AGE = {
  id: 1,
  igdbId: 100,
  name: "Dragon Age: Inquisition",
  coverUrl: "",
  source: "igdb" as const,
};

it("offers no Report or Convert for the user's own .exe on a card with the database game", async () => {
  addGameWithoutFile(DRAGON_AGE);
  useAppStore.getState().setExeCacheEntry({
    exeName: "DragonAgeInquisition.exe",
    state: "matched",
    gameId: -7,
    igdbId: 100,
    gameName: DRAGON_AGE.name,
    coverUrl: "",
    source: "custom",
    identifierSource: "custom",
    shareState: "unshared",
    lastCheckedAt: DATE,
  });
  await act(() => root.render(<LibraryTestShell />));

  await openMatchingMenu();
  expect(menuText()).toContain("Suggest to Community");
  expect(menuText()).not.toContain("Report Wrong Match");
  expect(menuText()).not.toContain("Convert to Custom Game");
});

/** A real session of `exeName` as Dragon Age: proof it ran on this PC. */
function ranAs(id: number, exeName: string, extra: Partial<Session> = {}) {
  return {
    id,
    gameId: 1,
    igdbId: 100,
    gameName: DRAGON_AGE.name,
    coverUrl: "",
    source: "igdb" as const,
    exeName,
    startedAt: DATE,
    endedAt: DATE,
    durationSeconds: 600,
    ...extra,
  };
}

it("offers Report and Convert for an .exe the database matched", async () => {
  useAppStore.getState().setExeCacheEntry({
    exeName: "DragonAgeInquisition.exe",
    state: "matched",
    gameId: 1,
    igdbId: 100,
    gameName: DRAGON_AGE.name,
    coverUrl: "",
    source: "igdb",
    lastCheckedAt: DATE,
  });
  await act(() => root.render(<LibraryTestShell />));

  await openMatchingMenu();
  expect(menuText()).toContain("Report Wrong Match");
  expect(menuText()).toContain("Convert to Custom Game");
  // Nothing of the user's own to change: the database matched this file.
  expect(menuText()).not.toContain("Change Game…");
});

/** The user's own file for Dragon Age, as Discovered or Add game save it. */
const OWN_FILE = {
  exeName: "DragonAgeInquisition.exe",
  state: "matched" as const,
  gameId: -7,
  igdbId: 100,
  gameName: DRAGON_AGE.name,
  coverUrl: "",
  source: "custom" as const,
  identifierSource: "custom" as const,
  lastCheckedAt: DATE,
};

function dialogButton(label: string) {
  return [...document.querySelectorAll("button")].find(
    (button) =>
      button.textContent?.trim() === label && !card().contains(button),
  );
}

async function suggestFromCard() {
  await matchingAction("Suggest to Community");
}

it("suggests a Custom game that already names its game without a search", async () => {
  vi.mocked(submitLocalLinkToCommunity).mockResolvedValue({
    kind: "submitted",
  });
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await suggestFromCard();

  expect(menuText()).toContain("Suggest to community?");
  expect(menuText()).not.toContain("Suggest community game");
  expect(submitLocalLinkToCommunity).not.toHaveBeenCalled();
  await act(async () => dialogButton("Suggest")!.click());
  expect(submitLocalLinkToCommunity).toHaveBeenCalledWith({
    kind: "exe",
    key: "dragonageinquisition.exe",
  });
});

it("still searches for a Custom game that names no database game", async () => {
  useAppStore.getState().setExeCacheEntry({
    ...OWN_FILE,
    igdbId: undefined,
    gameName: "My Mod",
  });
  await act(() => root.render(<LibraryTestShell />));
  await suggestFromCard();

  expect(menuText()).toContain("Suggest community game");
  expect(menuText()).not.toContain("Suggest to community?");
});

it.each(["unshared", "failed"] as const)(
  "searches for a Custom game without a database game also when it is marked %s",
  async (shareState) => {
    // The server takes a game suggestion only with its IGDB id, so there is
    // nothing to send as it is: the search finds the database game first.
    useAppStore.getState().setExeCacheEntry({
      ...OWN_FILE,
      igdbId: undefined,
      gameName: "My Mod",
      shareState,
    });
    await act(() => root.render(<LibraryTestShell />));
    await suggestFromCard();

    expect(menuText()).toContain("Suggest community game");
    expect(menuText()).not.toContain("Suggest to community?");
    expect(submitLocalLinkToCommunity).not.toHaveBeenCalled();
  },
);

it("offers Change Game for the user's own file, as a search on this PC only", async () => {
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await openMatchingMenu();
  const change = [...document.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "Change Game…",
  );
  expect(change, "missing Change Game").toBeDefined();
  await act(async () => change!.click());

  expect(menuText()).toContain("This PC only");
  expect(dialogButton("Change game")).toBeDefined();
  expect(menuText()).not.toContain("Add and share");
});

it("hides Change Game while a suggestion for the file waits for review", async () => {
  useAppStore.getState().setExeCacheEntry({
    ...OWN_FILE,
    pendingCommunityGame: {
      id: 9,
      igdbId: 100,
      name: DRAGON_AGE.name,
      coverUrl: "",
      source: "community",
    },
    communitySuggestionId: 9,
    communitySuggestionVerified: false,
    communitySuggestionStatus: "pending",
  });
  await act(() => root.render(<LibraryTestShell />));
  await openMatchingMenu();

  expect(menuText()).toContain("Cancel Suggestion");
  expect(menuText()).not.toContain("Change Game…");
});

/** A Dragon Age file the database matched, next to the user's own. */
const DATABASE_FILE = {
  exeName: "DragonAge.exe",
  state: "matched" as const,
  gameId: 1,
  igdbId: 100,
  gameName: DRAGON_AGE.name,
  coverUrl: "",
  source: "igdb" as const,
  lastCheckedAt: DATE,
};

async function openFilesTab(name: string, label = "Files") {
  const details = card().querySelector<HTMLButtonElement>(
    `[aria-label="Open details for ${name}"]`,
  );
  expect(details, "missing details button").not.toBeNull();
  await act(async () => details!.click());
  const files = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  ].find((tab) => tab.textContent?.startsWith(label));
  expect(files, "missing Files tab").toBeDefined();
  await act(async () => files!.click());
}

// The Files tab row, not a session line that names the same file.
function fileRow(exeName: string) {
  const name = [...document.querySelectorAll("span.font-mono")].find(
    (span) => span.textContent === exeName && span.closest(".rounded-lg"),
  );
  expect(name, `missing ${exeName}`).toBeDefined();
  return name!.closest(".rounded-lg")!;
}

function rowButton(row: Element, label: string) {
  return [...row.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === label,
  );
}

it("shows who matched each file and offers Remove only for the user's own", async () => {
  vi.mocked(removeOwnGameFile).mockReturnValue(true);
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await openFilesTab(DRAGON_AGE.name);

  const databaseRow = fileRow("DragonAge.exe");
  const ownRow = fileRow("DragonAgeInquisition.exe");
  expect(databaseRow.textContent).toContain("IGDB");
  expect(ownRow.textContent).toContain("Custom");
  expect(rowButton(databaseRow, "Remove")).toBeUndefined();
  await act(async () => rowButton(ownRow, "Remove")!.click());
  expect(removeOwnGameFile).toHaveBeenCalledWith({
    kind: "exe",
    key: "dragonageinquisition.exe",
  });
});

it("keeps the hours of a removed own file on the game's card", async () => {
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  useAppStore.setState({
    recentSessions: [
      {
        id: 1,
        gameId: OWN_FILE.gameId,
        igdbId: 100,
        gameName: DRAGON_AGE.name,
        coverUrl: "",
        source: "custom",
        exeName: OWN_FILE.exeName,
        startedAt: DATE,
        endedAt: DATE,
        durationSeconds: 3600,
      },
    ],
  });
  await act(() => root.render(<LibraryTestShell />));
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(card().textContent).toContain("1 session");

  await act(async () =>
    useAppStore.getState().removeExeCacheEntry(OWN_FILE.exeName),
  );
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(card().textContent).toContain("1 session");
});

// docs/history-ranges-plan.md 34: the game goes to the search box as a chip.
it.each(["the card menu", "the card's session count", "Details"])(
  "opens My History from %s with the game as a chip, not as search text",
  async (from) => {
    useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
    useAppStore.setState({
      recentSessions: [ranAs(1, DATABASE_FILE.exeName)],
    });
    await act(() => root.render(<LibraryTestShell />));
    if (from === "the card menu") {
      await openMatchingMenu();
      await clickButtonWith("Show History");
    } else if (from === "Details") {
      await openFilesTab(DRAGON_AGE.name);
      await clickButtonWith("General");
      await clickButtonWith("Show in History");
    } else {
      await act(async () =>
        card()
          .querySelector<HTMLButtonElement>(
            `[aria-label="Show 1 session for ${DRAGON_AGE.name} in history"]`,
          )!
          .click(),
      );
    }

    const state = useAppStore.getState();
    expect(state.activeView).toBe("history");
    expect(state.historyGameKey).not.toBeNull();
    expect(state.historyGameName).toBe(DRAGON_AGE.name);
    expect(state.historyQuery).toBe("");
  },
);

it("searches My History by name for a game without sessions", async () => {
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await openMatchingMenu();
  await clickButtonWith("Show History");

  const state = useAppStore.getState();
  expect(state.activeView).toBe("history");
  expect(state.historyGameKey).toBeNull();
  expect(state.historyQuery).toBe(DRAGON_AGE.name);
});

it("badges a card by who matched each file, the database's and the user's own", async () => {
  // DATABASE_FILE was matched while running: no identifierSource, its
  // source says who matched it. It must not lose its badge to OWN_FILE.
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  await act(() => root.render(<LibraryTestShell />));

  const legend = card().querySelector('[role="tooltip"]')!.textContent ?? "";
  expect(legend).toContain("How this file was matched");
  expect(legend).toContain("IGDB");
  expect(legend).toContain("Custom");
});

it("badges an IGDB game's file that only the community knows as Community", async () => {
  // The first bug of Add game: THAW.exe is known to the community only.
  useAppStore.getState().setExeCacheEntry({
    ...DATABASE_FILE,
    identifierSource: "community",
  });
  await act(() => root.render(<LibraryTestShell />));

  const legend = card().querySelector('[role="tooltip"]')!.textContent ?? "";
  expect(legend).toContain("Community");
  expect(legend).not.toContain("IGDB has this file name on record");
});

it("searches again for a Custom game the community turned down", async () => {
  useAppStore.getState().setExeCacheEntry({
    ...OWN_FILE,
    communitySuggestionId: 9,
    communitySuggestionStatus: "rejected",
    communitySuggestionNote: "Wrong game",
  });
  await act(() => root.render(<LibraryTestShell />));
  await suggestFromCard();

  expect(menuText()).toContain("Suggest community game");
  expect(menuText()).not.toContain("Suggest to community?");
  expect(submitLocalLinkToCommunity).not.toHaveBeenCalled();
});

it("changes the game of the user's own file to the picked result, sending nothing", async () => {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
    Response.json({
      candidates: [
        { igdbId: 300, name: "Dragon Age: Origins", coverUrl: "origins.jpg" },
      ],
      hasMore: false,
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(changeCustomGameLocally).mockReturnValue({
    id: OWN_FILE.gameId,
    igdbId: 300,
    name: "Dragon Age: Origins",
    coverUrl: "origins.jpg",
    source: "custom",
  });
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await openMatchingMenu();
  await act(async () =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Change Game…")!
      .click(),
  );
  await act(async () => dialogButton("Search")!.click());
  const result = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("Dragon Age: Origins"),
  );
  expect(result, "missing search result").toBeDefined();
  await act(async () => result!.click());
  await act(async () =>
    document
      .getElementById("community-suggestion-form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );

  expect(changeCustomGameLocally).toHaveBeenCalledWith(
    { kind: "exe", key: "dragonageinquisition.exe" },
    expect.objectContaining({ igdbId: 300, name: "Dragon Age: Origins" }),
  );
  expect(useAppStore.getState().toasts.at(-1)?.title).toBe("Game changed");
  expect(
    fetchMock.mock.calls.some(([url]) =>
      String(url).includes("/api/community/suggestions"),
    ),
  ).toBe(false);
  expect(submitLocalLinkToCommunity).not.toHaveBeenCalled();
});

it("opens the search from Check for Matches without sending anything", async () => {
  vi.mocked(findGameMatches).mockResolvedValue({ games: [] });
  // Before, "Search the database" sent a not yet shared file right away.
  useAppStore.getState().setExeCacheEntry({
    ...OWN_FILE,
    shareState: "unshared",
  });
  await act(() => root.render(<LibraryTestShell />));
  await matchingAction("Check for Matches");
  const searchDatabase = dialogButton("Search the database");
  expect(searchDatabase, "missing Search the database").toBeDefined();
  await act(async () => searchDatabase!.click());

  expect(menuText()).toContain("Suggest community game");
  expect(submitLocalLinkToCommunity).not.toHaveBeenCalled();
});

/** Another Dragon Age file the server knows, never started on this PC. */
const NEVER_RAN_FILE = { ...DATABASE_FILE, exeName: "DAOrigin.exe" };

function reportFromCard() {
  return matchingAction("Report Wrong Match");
}

function fileChoice(exeName: string) {
  return [...document.querySelectorAll("button")].find(
    (button) => button.querySelector("span.font-mono")?.textContent === exeName,
  );
}

function clickButtonWith(text: string) {
  const button = [...document.querySelectorAll("button")].find((item) =>
    item.textContent?.includes(text),
  );
  expect(button, `missing ${text}`).toBeDefined();
  return act(async () => button!.click());
}

it("offers Report and Check for an imported file that never ran here", async () => {
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  // A manual session only borrows the file name: it does not count as a run.
  useAppStore.setState({
    recentSessions: [ranAs(1, DATABASE_FILE.exeName, { origin: "manual" })],
  });
  await act(() => root.render(<LibraryTestShell />));

  await openMatchingMenu();
  expect(menuText()).toContain("Report Wrong Match");
  expect(menuText()).toContain("Check for Matches");
  await openFilesTab(DRAGON_AGE.name);
  expect(fileRow(DATABASE_FILE.exeName).textContent).toContain(
    "Never ran on this PC",
  );
});

it("asks which file is wrong and reports only that file", async () => {
  vi.mocked(reportNegativeMatch).mockResolvedValue({
    localBlockApplied: true,
    ignoreFileUpdated: true,
    report: "recorded",
  });
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore
    .getState()
    .setExeCacheEntry({ ...DATABASE_FILE, exeName: "DAInquisition.exe" });
  useAppStore.getState().setExeCacheEntry(NEVER_RAN_FILE);
  useAppStore.setState({
    recentSessions: [
      ranAs(1, DATABASE_FILE.exeName),
      ranAs(2, "DAInquisition.exe"),
    ],
  });
  await act(() => root.render(<LibraryTestShell />));
  await reportFromCard();

  expect(menuText()).toContain("Which file is wrong?");
  expect(fileChoice("DAInquisition.exe")?.textContent).toContain("Last ran");
  // An imported file can be matched wrong too: shown, and it can be picked.
  expect(fileChoice(NEVER_RAN_FILE.exeName)?.textContent).toContain(
    "Never ran on this PC",
  );
  expect(fileChoice(NEVER_RAN_FILE.exeName)?.disabled).toBe(false);
  await act(async () => fileChoice(NEVER_RAN_FILE.exeName)!.click());
  await clickButtonWith("part of the game");
  await act(async () => dialogButton("Ignore and report")!.click());

  expect(reportNegativeMatch).toHaveBeenCalledOnce();
  expect(reportNegativeMatch).toHaveBeenCalledWith(
    NEVER_RAN_FILE.exeName,
    [],
    undefined,
  );
});

it.each([false, true])(
  "offers to keep or delete only the picked file's recorded playtime (delete=%s)",
  async (remove) => {
    vi.mocked(reportNegativeMatch).mockResolvedValue({
      localBlockApplied: true,
      ignoreFileUpdated: true,
      report: "recorded",
    });
    const main = DATABASE_FILE.exeName;
    const helper = "DAHelper.exe";
    const recorded = ranAs(2, helper.toLowerCase(), { durationSeconds: 5260 });
    useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
    useAppStore
      .getState()
      .setExeCacheEntry({ ...DATABASE_FILE, exeName: helper });
    useAppStore.setState({
      recentSessions: [
        ranAs(1, main),
        recorded,
        ranAs(3, helper, { origin: "manual" }),
      ],
    });
    await act(() => root.render(<LibraryTestShell />));
    await reportFromCard();
    await act(async () => fileChoice(helper)!.click());
    await clickButtonWith("part of the game");
    expect(menuText()).toContain("1 session");
    expect(menuText()).toContain("1h 27m");
    expect(menuText()).toContain("synced devices");
    await act(async () => dialogButton("Back")!.click());
    expect(reportNegativeMatch).not.toHaveBeenCalled();
    await clickButtonWith("part of the game");
    await clickButtonWith(
      remove ? "Ignore + delete 1 session" : "Ignore and keep playtime",
    );
    expect(reportNegativeMatch).toHaveBeenCalledWith(
      helper,
      [],
      remove ? expect.objectContaining({ sessions: [recorded] }) : undefined,
    );
  },
);

it.each([
  ["recorded", "Thanks, DAOrigin.exe has been reported", "the next time it runs"],
  ["failed", "The report could not be sent", "Nothing was changed"],
] as const)(
  "reports the picked file as shared by several games (%s)",
  async (report, title, detail) => {
    vi.mocked(reportSharedFile).mockResolvedValue({ report, running: false });
    useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
    useAppStore.getState().setExeCacheEntry(NEVER_RAN_FILE);
    await act(() => root.render(<LibraryTestShell />));
    await reportFromCard();
    await act(async () => fileChoice(NEVER_RAN_FILE.exeName)!.click());
    await clickButtonWith("Several games use this file name");
    expect(reportSharedFile).not.toHaveBeenCalled();
    await clickButtonWith("Report DAOrigin.exe");

    expect(reportSharedFile).toHaveBeenCalledExactlyOnceWith("DAOrigin.exe", {
      gameId: DATABASE_FILE.gameId,
      source: DATABASE_FILE.source,
    });
    expect(reportNegativeMatch).not.toHaveBeenCalled();
    const toast = useAppStore.getState().toasts.at(-1);
    expect(toast?.title).toBe(title);
    expect(toast?.detail).toContain(detail);
  },
);

it("shows how each file ran in Details and reports the file picked there", async () => {
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(NEVER_RAN_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  useAppStore.setState({
    recentSessions: [
      ranAs(1, DATABASE_FILE.exeName),
      ranAs(2, OWN_FILE.exeName, { gameId: OWN_FILE.gameId, source: "custom" }),
    ],
  });
  await act(() => root.render(<LibraryTestShell />));
  await openFilesTab(DRAGON_AGE.name);

  const databaseRow = fileRow(DATABASE_FILE.exeName);
  const neverRanRow = fileRow(NEVER_RAN_FILE.exeName);
  const ownRow = fileRow(OWN_FILE.exeName);
  expect(databaseRow.textContent).toContain("Last ran");
  expect(neverRanRow.textContent).toContain("Never ran on this PC");
  expect(rowButton(neverRanRow, "Report")).toBeDefined();
  // The user's own file is changed or removed, not reported.
  expect(rowButton(ownRow, "Report")).toBeUndefined();

  await act(async () => rowButton(databaseRow, "Report")!.click());
  expect(menuText()).not.toContain("Which file is wrong?");
  expect(menuText()).toContain(`${DATABASE_FILE.exeName} · Last ran`);
  expect(menuText()).toContain("It's a different game");
});

it("sends a different game for the reported file, not the user's own file on the card", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes("/api/community/suggestions")
      ? Response.json({ id: 5, verified: false })
      : Response.json({
          candidates: [
            { igdbId: 300, name: "Dragon Age: Origins", coverUrl: "o.jpg" },
          ],
          hasMore: false,
        }),
  );
  vi.stubGlobal("fetch", fetchMock);
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  useAppStore.setState({ recentSessions: [ranAs(1, DATABASE_FILE.exeName)] });
  await act(() => root.render(<LibraryTestShell />));
  await reportFromCard();
  await clickButtonWith("a different game");
  const input = document.querySelector<HTMLInputElement>(
    'input[placeholder="Search by game title or IGDB ID…"]',
  )!;
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "Dragon Age");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => dialogButton("Search")!.click());
  await clickButtonWith("Dragon Age: Origins");
  await act(async () =>
    document
      .getElementById("community-suggestion-form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );

  const post = fetchMock.mock.calls.find(([url]) =>
    String(url).includes("/api/community/suggestions"),
  ) as unknown as [string, RequestInit] | undefined;
  expect(post, "missing suggestion request").toBeDefined();
  expect(JSON.parse(String(post![1].body))).toMatchObject({
    exeName: DATABASE_FILE.exeName,
    origin: "wrong_game",
    previousMatch: { source: "igdb", gameId: 1, igdbId: 100 },
  });
  // This PC records the suggestion on the same file, not on OWN_FILE.
  expect(suggestTrackedGameToCommunity).toHaveBeenCalledWith(
    DATABASE_FILE.exeName,
    "Dragon Age: Origins",
    "o.jpg",
    5,
    false,
    300,
  );
});

it("asks which file to check and checks only that file", async () => {
  vi.mocked(findGameMatches).mockResolvedValue({ games: [] });
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  useAppStore.getState().setExeCacheEntry(NEVER_RAN_FILE);
  useAppStore.setState({ recentSessions: [ranAs(1, DATABASE_FILE.exeName)] });
  await act(() => root.render(<LibraryTestShell />));
  await matchingAction("Check for Matches");

  expect(menuText()).toContain("Which file?");
  expect(fileChoice(NEVER_RAN_FILE.exeName)?.disabled).toBe(false);
  expect(fileChoice(OWN_FILE.exeName)?.disabled).toBe(false);
  expect(findGameMatches).not.toHaveBeenCalled();
  await act(async () => fileChoice(DATABASE_FILE.exeName)!.click());

  expect(findGameMatches).toHaveBeenCalledWith(DATABASE_FILE.exeName);
  expect(findGameMatches).not.toHaveBeenCalledWith(OWN_FILE.exeName);
});

it("lists cs2.exe once, however the import, the server and the session spell it", async () => {
  const CS2 = {
    id: 5,
    igdbId: 500,
    name: "Counter-Strike 2",
    coverUrl: "",
    source: "igdb" as const,
  };
  const importCs2 = (spelling: string) =>
    commitLibraryImports([
      buildLibraryImportCommit({
        provider: "steam",
        now: DATE,
        scanned: {
          externalId: "730",
          playtimeSeconds: 3600,
          lastPlayedUnix: Date.parse(DATE) / 1000,
          installed: true,
          executables: [],
        },
        resolved: {
          key: "steam:730",
          status: "resolved",
          game: CS2,
          executables: [
            {
              platform: "windows",
              kind: "exe",
              value: spelling,
              provenance: "igdb",
              verified: true,
            },
          ],
        },
      })!,
    ]);
  importCs2("CS2.exe");
  importCs2("cs2.exe");
  const imported = [...useAppStore.getState().libraryImports.values()].find(
    (entry) => entry.externalId === "730",
  );
  expect(imported?.linkedExeNames).toEqual(["CS2.exe"]);

  useAppStore.setState({
    recentSessions: [
      ranAs(1, "cs2.exe", {
        gameId: CS2.id,
        igdbId: CS2.igdbId,
        gameName: CS2.name,
      }),
    ],
  });
  await act(() => root.render(<LibraryTestShell />));
  await openFilesTab(CS2.name);

  const rows = [...document.querySelectorAll("span.font-mono")].filter(
    (span) =>
      span.textContent?.toLowerCase() === "cs2.exe" &&
      span.closest(".rounded-lg"),
  );
  expect(rows).toHaveLength(1);
  // The name the file ran as.
  expect(rows[0].textContent).toBe("cs2.exe");
});

it("takes the picked file off the game from the report picker", async () => {
  vi.mocked(rejectFileForGame).mockResolvedValue({ report: "recorded" });
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(NEVER_RAN_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await reportFromCard();
  await act(async () => fileChoice(NEVER_RAN_FILE.exeName)!.click());

  expect(menuText()).toContain(
    `${NEVER_RAN_FILE.exeName} isn't ${DRAGON_AGE.name}'s game file`,
  );
  await clickButtonWith(`doesn't belong to ${DRAGON_AGE.name}`);
  await act(async () => dialogButton("Remove from game")!.click());

  expect(rejectFileForGame).toHaveBeenCalledOnce();
  expect(rejectFileForGame).toHaveBeenCalledWith(
    NEVER_RAN_FILE.exeName,
    expect.objectContaining({ gameId: 1, source: "igdb", igdbId: 100 }),
  );
  expect(useAppStore.getState().toasts.at(-1)?.title).toBe(
    `${NEVER_RAN_FILE.exeName} removed from ${DRAGON_AGE.name}`,
  );
});

it("no longer lists a file taken off the game; its sessions stay", async () => {
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.setState({
    recentSessions: [ranAs(1, "SupportTool.exe")],
    rejectedGameFiles: [
      {
        exeName: "supporttool.exe",
        gameId: 1,
        source: "igdb",
        igdbId: 100,
        rejectedAt: DATE,
      },
    ],
  });
  await act(() => root.render(<LibraryTestShell />));
  expect(card().textContent).toContain("1 session");
  await openFilesTab(DRAGON_AGE.name);

  const rows = [...document.querySelectorAll("span.font-mono")].filter((span) =>
    span.closest(".rounded-lg"),
  );
  expect(rows.map((span) => span.textContent)).toEqual([DATABASE_FILE.exeName]);
});

it("opens Report wrong match for the checked file from Check for matches", async () => {
  vi.mocked(findGameMatches).mockResolvedValue({ games: [] });
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await matchingAction("Check for Matches");
  expect(menuText()).not.toContain("This is not a game");

  await clickButtonWith("Report wrong match…");

  expect(menuText()).toContain(
    `${DRAGON_AGE.name} is the wrong match for ${DATABASE_FILE.exeName}`,
  );
  expect(reportNegativeMatch).not.toHaveBeenCalled();
});

it("accepts a database match for the user's own file, not the card's IGDB file", async () => {
  // The Custom file a cancelled suggestion left on the IGDB game's card.
  vi.mocked(findGameMatches).mockResolvedValue({
    games: [
      {
        id: DRAGON_AGE.id,
        igdbId: DRAGON_AGE.igdbId,
        name: DRAGON_AGE.name,
        coverUrl: "",
        source: "igdb",
      },
    ],
  });
  useAppStore.getState().setExeCacheEntry(DATABASE_FILE);
  useAppStore.getState().setExeCacheEntry(OWN_FILE);
  await act(() => root.render(<LibraryTestShell />));
  await matchingAction("Check for Matches");
  await act(async () => fileChoice(OWN_FILE.exeName)!.click());
  expect(findGameMatches).toHaveBeenCalledWith(OWN_FILE.exeName);

  await act(async () => dialogButton("Use this match")!.click());

  expect(applyKnownGameMatch).toHaveBeenCalledOnce();
  expect(applyKnownGameMatch).toHaveBeenCalledWith(
    OWN_FILE.exeName,
    expect.objectContaining({ source: "igdb", id: DRAGON_AGE.id }),
  );
});

/* A game that only comes from PlayStation plays on the console: Sony's
   sign-in tracks it, never a file on this PC. Elden Ring and Rocket League
   with their copies as Sony lists them on a real account. */
const ELDEN_RING = {
  id: 7,
  igdbId: 119133,
  name: "Elden Ring",
  coverUrl: "",
  source: "igdb" as const,
};
const ROCKET_LEAGUE = {
  id: 8,
  igdbId: 11198,
  name: "Rocket League",
  coverUrl: "",
  source: "igdb" as const,
};

function importFrom(
  provider: "playstation" | "epic" | "nintendo",
  externalId: string,
  game: typeof ELDEN_RING,
  consoleTitleIds?: string[],
  executables: LibraryKnownExecutable[] = [],
) {
  commitLibraryImports([
    buildLibraryImportCommit({
      provider,
      now: DATE,
      scanned: {
        externalId,
        playtimeSeconds: 45_000,
        hasPlayedEvidence: true,
        inAccountLibrary: true,
        installed: false,
        executables: [],
        ...(consoleTitleIds ? { consoleTitleIds } : {}),
      },
      resolved: {
        key: `${provider}:${externalId}`,
        status: "resolved",
        game,
        executables,
      },
    })!,
  ]);
}

function importEldenRingFromPlayStation() {
  importFrom("playstation", "10000333", ELDEN_RING, [
    "CUSA18638_00",
    "PPSA04609_00",
  ]);
}

/** Elden Ring on the PS5: Sony's copy id stands where a file name would. */
const PS5_SESSION = {
  id: 1,
  gameId: ELDEN_RING.id,
  igdbId: ELDEN_RING.igdbId,
  gameName: ELDEN_RING.name,
  coverUrl: "",
  source: "igdb" as const,
  exeName: "PPSA04609_00",
  startedAt: DATE,
  console: "PS5" as const,
};

function trackingWarning() {
  return card().querySelector(`[title="New sessions won't be tracked yet"]`);
}

function filesPanel() {
  return document.querySelector("#game-details-panel-files")?.textContent ?? "";
}

it("plays a PlayStation-only game on the console: no warning sign, and the card says Not launchable", async () => {
  importEldenRingFromPlayStation();
  await act(() => root.render(<LibraryTestShell />));

  expect(trackingWarning()).toBeNull();
  expect(cardButton("Set launch file")).toBeUndefined();
  expect(card().textContent).toContain("Not launchable");
});

it("doesn't warn on a game from an emulator PlayCounter tracks but can't start", async () => {
  const emulator = {
    emulatorId: "bluestacks",
    label: "BlueStacks",
    contentKey: "bluestacks:title_id:com.kiloo.subwaysurf",
    display: "Subway Surf",
    trust: "recognized" as const,
  };
  const game = {
    gameId: 42,
    igdbId: 420,
    gameName: "Subway Surfers",
    coverUrl: "",
    source: "igdb" as const,
  };
  const played = {
    ...game,
    id: 1,
    exeName: "",
    startedAt: DATE,
    endedAt: DATE,
    durationSeconds: 120,
    emulator,
  };
  useAppStore.setState({ recentSessions: [played] });
  await act(() => root.render(<LibraryTestShell />));
  expect(trackingWarning()).not.toBeNull();

  await act(async () =>
    useAppStore.getState().setEmulatorMapping({
      ...emulator,
      ...game,
      contentKind: "title_id",
      contentValue: "com.kiloo.subwaysurf",
      decision: "game",
      confidence: "user",
      decidedAt: DATE,
      lastSeenAt: DATE,
    }),
  );
  expect(trackingWarning()).toBeNull();
  expect(card().querySelector('[aria-label^="Play "]')).toBeNull();
});

// docs/nintendo-import-plan.md, "What gets built" 4: a game only from
// Nintendo plays on the console like a PlayStation-only game.
it("plays a Nintendo-only game on the console: no warning sign, no launch file, and the card says Not launchable", async () => {
  importFrom(
    "nintendo",
    "0100000000010000",
    {
      id: 9,
      igdbId: 26758,
      name: "Super Mario Odyssey",
      coverUrl: "",
      source: "igdb",
    },
    undefined,
    [
      {
        value: "SuperMarioOdyssey.exe",
        kind: "exe",
        platform: "windows",
        provenance: "igdb",
        verified: true,
      },
    ],
  );
  await act(() => root.render(<LibraryTestShell />));

  expect(trackingWarning()).toBeNull();
  expect(cardButton("Set launch file")).toBeUndefined();
  expect(card().textContent).toContain("Not launchable");
  expect(useAppStore.getState().exeCache.size).toBe(0);
});

it("says Not launchable also when the database knows the PC version's .exe", async () => {
  // Horizon Zero Dawn in the PlayStation library (2026-11-02): the import
  // linked HorizonZeroDawn.exe, so the card offered Set launch file.
  importFrom(
    "playstation",
    "200937",
    { ...ELDEN_RING, id: 21, igdbId: 11156, name: "Horizon Zero Dawn" },
    ["CUSA01967_00"],
    [
      {
        platform: "windows",
        kind: "exe",
        value: "HorizonZeroDawn.exe",
        provenance: "igdb",
        verified: true,
      },
    ],
  );
  await act(() => root.render(<LibraryTestShell />));

  expect(card().textContent).toContain("Not launchable");
  expect(cardButton("Set launch file")).toBeUndefined();
  expect(card().innerHTML).not.toContain("has this file name on record");
  expect(trackingWarning()).toBeNull();
});

it("counts no Sony game id as a file, while the game runs on the PS5 or after", async () => {
  importEldenRingFromPlayStation();
  useAppStore.setState({
    activeSessions: [{ ...PS5_SESSION, checkpointedAt: DATE }],
  });
  await act(() => root.render(<LibraryTestShell />));
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(card().innerHTML).not.toContain("has this file name on record");
  expect(card().textContent).toContain("Not launchable");

  await act(async () =>
    useAppStore.setState({
      activeSessions: [],
      recentSessions: [
        {
          ...PS5_SESSION,
          endedAt: DATE,
          durationSeconds: 3600,
          origin: "playstation",
        },
      ],
    }),
  );
  expect(card().textContent).toContain("1 session");
  expect(card().innerHTML).not.toContain("has this file name on record");
  expect(card().textContent).toContain("Not launchable");
  await openFilesTab(ELDEN_RING.name);
  expect(filesPanel()).not.toContain("PPSA04609_00");
});

it("shows a PlayStation-only game no file matches and no Installed here in Details", async () => {
  importEldenRingFromPlayStation();
  await act(() => root.render(<LibraryTestShell />));
  await openFilesTab(ELDEN_RING.name);

  expect(filesPanel()).toContain("PlayStation ID");
  expect(filesPanel()).not.toContain("Known file matches");
  expect(filesPanel()).not.toContain("Installed here");
});

it("keeps the PC options of a PlayStation game that is also on Epic Games", async () => {
  importFrom("playstation", "203715", ROCKET_LEAGUE, ["CUSA01433_00"]);
  importFrom("epic", "Sugar", ROCKET_LEAGUE);
  await act(() => root.render(<LibraryTestShell />));

  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(trackingWarning()).not.toBeNull();
  expect(cardButton("Set launch file")).toBeDefined();
  await openFilesTab(ROCKET_LEAGUE.name);
  expect(filesPanel()).toContain("Known file matches");
  // Epic's copy can be installed here, the PlayStation copy never.
  expect(filesPanel().match(/Installed here/g)).toHaveLength(1);
});

it("brings the PC options back once the PC version of a PlayStation game runs here", async () => {
  importEldenRingFromPlayStation();
  useAppStore.getState().setExeCacheEntry({
    exeName: "eldenring.exe",
    state: "matched",
    gameId: ELDEN_RING.id,
    igdbId: ELDEN_RING.igdbId,
    gameName: ELDEN_RING.name,
    coverUrl: "",
    source: "igdb",
    lastCheckedAt: DATE,
  });
  useAppStore.setState({
    recentSessions: [
      {
        id: 2,
        gameId: ELDEN_RING.id,
        igdbId: ELDEN_RING.igdbId,
        gameName: ELDEN_RING.name,
        coverUrl: "",
        source: "igdb",
        exeName: "eldenring.exe",
        startedAt: DATE,
        endedAt: DATE,
        durationSeconds: 3600,
      },
    ],
  });
  await act(() => root.render(<LibraryTestShell />));

  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(card().textContent).not.toContain("Not launchable");
  expect(cardButton("Set launch file")).toBeDefined();
});

it("offers no Check for Matches for a PlayStation game that was also added by hand", async () => {
  addGameWithoutFile(ELDEN_RING);
  importEldenRingFromPlayStation();
  await act(() => root.render(<LibraryTestShell />));

  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  await openMatchingMenu();
  expect(menuText()).toContain("Move to PlayCounter");
  expect(menuText()).not.toContain("Check for Matches");
});

const phoneSession: Session = {
  id: 501,
  gameId: 101,
  igdbId: 1101,
  gameName: "Angry Birds",
  source: "igdb",
  origin: "iphone",
  exeName: "",
  startedAt: DATE,
  endedAt: DATE,
  durationSeconds: 1800,
};

it("shows phone play in PlayCounter App without PC warnings or file actions", async () => {
  useAppStore.setState({ recentSessions: [phoneSession] });
  addGameWithoutFile(DRAGON_AGE);
  await act(() => root.render(<LibraryTestShell />));
  const tab = container.querySelector<HTMLButtonElement>("#library-tab-mobile");
  expect(tab?.textContent).toContain("PlayCounter App");
  const mobileMark = 'img[src="/brand/playcounter-mobile.svg"]';
  expect(tab?.querySelector(mobileMark)).not.toBeNull();
  await act(async () => tab!.click());
  expect(
    container.querySelector('[data-tour="games-toolbar"] h2')?.textContent,
  ).toBe("PlayCounter App");
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(card().textContent).toContain("Angry Birds");
  expect(
    card().querySelector(
      `[title="PlayCounter App: Played on your iPhone"] ${mobileMark}`,
    ),
  ).not.toBeNull();
  expect(trackingWarning()).toBeNull();
  expect(cardButton("Set launch file")).toBeUndefined();
  expect(card().textContent).toContain("Not launchable");
  await openFilesTab("Angry Birds", "Origin");
  expect(filesPanel()).toContain("PlayCounter App");
  expect(
    document.querySelector(`#game-details-panel-files ${mobileMark}`),
  ).not.toBeNull();
  expect(filesPanel()).toContain("Recorded on iPhone");
  expect(filesPanel()).not.toContain("Known file matches");
});

it("marks and unmarks a game in the menu without changing its sessions", async () => {
  addGameWithoutFile(DRAGON_AGE);
  await act(() => root.render(<LibraryTestShell />));
  expect(trackingWarning()).not.toBeNull();
  await openCardMenu();
  await clickButtonWith("Mark as mobile game");
  expect(trackingWarning()).toBeNull();
  expect(cardButton("Set launch file")).toBeUndefined();
  expect(card().textContent).toContain("Not launchable");
  expect(container.querySelector("#library-tab-mobile")).not.toBeNull();
  expect(
    card().querySelector(
      '[title="PlayCounter App: Marked as a mobile game"]',
    ),
  ).not.toBeNull();
  await openCardMenu();
  expect(menuText()).not.toContain("Check for Matches");
  await clickButtonWith("Remove mobile tag");
  expect(trackingWarning()).not.toBeNull();
  expect(container.querySelector("#library-tab-mobile")).toBeNull();
  expect(useAppStore.getState().recentSessions).toEqual([]);
});

it("keeps the PC controls for a mobile game with an Epic copy", async () => {
  importFrom("epic", "Sugar", ROCKET_LEAGUE);
  useAppStore.setState({
    recentSessions: [
      {
        ...phoneSession,
        gameId: ROCKET_LEAGUE.id,
        igdbId: ROCKET_LEAGUE.igdbId,
        gameName: ROCKET_LEAGUE.name,
      },
    ],
  });
  await act(() => root.render(<LibraryTestShell />));
  expect(container.querySelectorAll(".game-library-card")).toHaveLength(1);
  expect(
    card().querySelector('[title="PlayCounter App: Played on your iPhone"]'),
  ).not.toBeNull();
  expect(card().querySelector('[title^="New PC sessions"]')).not.toBeNull();
  expect(cardButton("Set launch file")).toBeDefined();
  await openFilesTab(ROCKET_LEAGUE.name);
  expect(filesPanel()).toContain("Recorded on iPhone");
  expect(filesPanel()).toContain("Known file matches");
});
