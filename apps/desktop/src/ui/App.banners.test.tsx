// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { customHeroArtKey, useAppStore, type ActiveSession } from "../store";
import { STORAGE_KEY } from "../persistence";
import { launchGame } from "../tracker";
import { App } from "./App";
import { useLibrarySources } from "./librarySources";
import { useLibraryLaunchLock } from "./libraryLaunchLock";
import { useProfileStageArt } from "./account/stageArt";
import { setAccountSession } from "../account/session";

vi.mock("../tracker");
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.1.18" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
vi.mock("./views/HistoryView", () => ({
  HistoryView: () => <p>History content</p>,
}));
vi.mock("./views/AchievementsView", () => ({
  AchievementsView: () => <p>Achievements content</p>,
}));
vi.mock("./views/SettingsView", () => ({
  SettingsView: () => <p>Settings content</p>,
}));
vi.mock("./tour/TourUI", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/TourUI")>()),
  WelcomePrompt: () => null,
  TourOverlay: () => null,
}));

const entry = (id: number, name: string) => ({
  exeName: `game${id}.exe`,
  gameId: id,
  gameName: name,
  source: "custom" as const,
  state: "matched" as const,
  lastCheckedAt: "2026-09-20T12:00:00Z",
});
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.mocked(launchGame).mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useLibrarySources.setState(useLibrarySources.getInitialState(), true);
  useLibraryLaunchLock.setState(useLibraryLaunchLock.getInitialState(), true);
  useProfileStageArt.setState(useProfileStageArt.getInitialState(), true);
  useAppStore.setState({
    activeView: "achievements",
    lastSeenReleaseNotesVersion: "1.1.18",
    settings: {
      ...useAppStore.getState().settings,
      viewBannerDetails: false,
    },
    exeCache: new Map([
      ["game-1.exe", entry(-1, "Library favorite")],
      ["game-2.exe", entry(-2, "Shelf favorite")],
    ]),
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

async function renderApp() {
  await act(() => root.render(<App />));
  const state = useAppStore.getState();
  const view = state.activeView;
  const needsGames =
    view === "games" ||
    view === "profile" ||
    (view !== "now" &&
      view !== "history" &&
      state.settings.viewShowHero?.[view] === true);
  if (needsGames) {
    await vi.waitFor(
      () => expect(useLibrarySources.getState().ready).toBe(true),
      { timeout: 5000 },
    );
  }
}

function banner() {
  return container.querySelector('[data-banner-variant="compact"]');
}
async function toggle(label: "Show banner" | "Hide banner") {
  const button = [
    ...container.querySelectorAll<HTMLButtonElement>("button"),
  ].find((item) => item.textContent?.trim() === label);
  expect(button).toBeDefined();
  await act(() => button!.click());
  if (label === "Show banner") {
    await vi.waitFor(
      () => expect(useLibrarySources.getState().ready).toBe(true),
      { timeout: 5000 },
    );
  }
}

async function menuItem(label: string) {
  const more = container.querySelector<HTMLButtonElement>(
    'button[aria-label="More banner options"]',
  );
  expect(more).not.toBeNull();
  await act(() => more!.click());
  const item = [
    ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ].find((element) => element.textContent?.trim() === label);
  expect(item).toBeDefined();
  await act(() => item!.click());
}

it("saves visibility separately for each view without mounting hidden library cards", async () => {
  await renderApp();
  expect(banner()).toBeNull();
  await toggle("Show banner");
  expect(banner()?.querySelector("h2")?.textContent).toBe("Library favorite");
  expect(container.querySelector(".game-library-card")).toBeNull();
  await act(() => useAppStore.getState().setActiveView("settings"));
  expect(banner()).toBeNull();
  await toggle("Show banner");
  expect(banner()).not.toBeNull();
  await toggle("Hide banner");
  expect(banner()).toBeNull();
  await act(() => useAppStore.getState().setActiveView("achievements"));
  expect(banner()).not.toBeNull();
  await act(() => useAppStore.getState().setMyGamesShowHero(false));
  expect(banner()).not.toBeNull();
  expect(
    JSON.parse(localStorage.getItem(STORAGE_KEY)!).settings.viewShowHero,
  ).toEqual({ achievements: true, settings: false });
});

it("lets the banner menu switch between the compact card and full details", async () => {
  useAppStore.getState().setViewShowHero("achievements", true);
  await renderApp();
  expect(banner()).not.toBeNull();
  expect(container.querySelector("main")?.dataset.bannerLayout).toBe("compact");
  await menuItem("Show more banner details");
  expect(banner()).toBeNull();
  expect(
    container.querySelector('[data-banner-variant="full"] h2')?.textContent,
  ).toBe("Library favorite");
  expect(container.querySelector("main")?.dataset.bannerLayout).toBe("full");
  expect(
    JSON.parse(localStorage.getItem(STORAGE_KEY)!).settings.viewBannerDetails,
  ).toBe(true);
  await menuItem("Hide banner details");
  expect(banner()).not.toBeNull();
  expect(container.querySelector("main")?.dataset.bannerLayout).toBe("compact");
});

it("shows no pinned-game banner or toggle on My History", async () => {
  useAppStore.getState().setViewShowHero("history", true);
  useAppStore.getState().setActiveView("history");
  await renderApp();
  expect(banner()).toBeNull();
  expect(container.textContent).toContain("History content");
  expect(
    [...container.querySelectorAll("button")].some((button) =>
      /^(Show|Hide) banner$/.test(button.textContent?.trim() ?? ""),
    ),
  ).toBe(false);
});

// docs/profile-redesign-mockups.html, A (Phil, 2026-11-30): the profile's own
// banner is the page's stage and runs on behind the title bar, as on Now
// Playing. The pinned game's banner, its toggle and the heading stay off.
it("runs the profile's own picture behind the title bar, with no pinned-game banner, toggle or heading", async () => {
  useAppStore.getState().setViewShowHero("profile", true);
  useAppStore.getState().setActiveView("profile");
  useProfileStageArt.setState({ art: { url: "/profile-wall.jpg", y: 40 } });
  await renderApp();
  expect(banner()).toBeNull();
  expect(
    [...container.querySelectorAll("button")].some((button) =>
      /^(Show|Hide) banner$/.test(button.textContent?.trim() ?? ""),
    ),
  ).toBe(false);
  expect(container.textContent).not.toContain("Your player card and showcase");
  for (const selector of [".titlebar-art img", ".view-backdrop img"]) {
    const art = container.querySelector<HTMLImageElement>(selector)!;
    expect(art.getAttribute("src")).toBe("/profile-wall.jpg");
    expect(art.style.objectPosition).toBe("60% 40%");
  }
});

// Phil, 2026-11-30: at the foot of the sidebar the account hid the list on a
// small screen; it moved to the title bar, and nothing there goes away.
it("keeps the account in the title bar, next to the website and Discord", async () => {
  await renderApp();
  const account = container.querySelector('[data-tour="nav-profile"]')!;
  expect(account.closest("header")).not.toBeNull();
  expect(account.closest("aside")).toBeNull();
  for (const label of ["Open notifications", "PlayCounter website", "Discord community"])
    expect(container.querySelector(`header [aria-label="${label}"]`)).not.toBeNull();
});

// docs/visit-mode-plan.md (Phil, 2026-11-30): during a visit a card above
// every page says so, and launcher imports are off: they would bring this
// PC's games into the guest's account.
it("says on every page that this PC is visited, and keeps launcher imports off", async () => {
  setAccountSession({
    accountId: "account-1",
    email: "phil@example.com",
    displayName: "Phil",
    since: "2026-11-22T10:00:00.000Z",
    deviceId: "device-visit",
    deviceName: "PCBANG-23",
    visit: true,
  });
  try {
    await renderApp();
    expect(container.textContent).toContain("You're signed in as a guest");
    for (const view of ["import", "accounts"] as const) {
      await act(() => useAppStore.getState().setActiveView(view));
      expect(container.textContent).toContain("Unavailable in guest mode");
    }
    await act(() => useAppStore.getState().setActiveView("history"));
    expect(container.textContent).toContain("You're signed in as a guest");
  } finally {
    setAccountSession(null);
  }
});

it("keeps Now Playing on the first running game despite a saved library banner preference", async () => {
  const running = ["First running game", "Second running game"].map(
    (gameName, index): ActiveSession => ({
      id: index + 1,
      gameId: -3 - index,
      source: "custom",
      gameName,
      exeName: `running${index + 1}.exe`,
      coverUrl: `/running-${index + 1}-cover.jpg`,
      startedAt: "2026-09-21T12:00:00Z",
      checkpointedAt: "2026-09-21T12:00:00Z",
    }),
  );
  useAppStore.setState({
    activeView: "now",
    activeSessions: running,
    settings: {
      ...useAppStore.getState().settings,
      viewShowHero: { now: true, achievements: true },
      libraryFeaturedGame: { gameId: -1, source: "custom" },
    },
    customHeroArt: {
      [customHeroArtKey(running[0])]: "/first-running-banner.jpg",
      [customHeroArtKey(entry(-1, "Library favorite"))]: "/library-banner.jpg",
    },
  });

  function expectRunningGame(name: string, artwork: string) {
    expect(banner()).toBeNull();
    expect(container.querySelector(".active-hero h2")?.textContent).toBe(name);
    for (const selector of [".titlebar-art img", ".view-backdrop img"]) {
      expect(container.querySelector(selector)?.getAttribute("src")).toBe(
        artwork,
      );
    }
    expect(
      [...container.querySelectorAll("button")].some((button) =>
        /^(Show|Hide) banner$/.test(button.textContent?.trim() ?? ""),
      ),
    ).toBe(false);
  }

  await renderApp();
  expectRunningGame("First running game", "/first-running-banner.jpg");

  await act(() => useAppStore.getState().setActiveView("achievements"));
  expect(banner()?.querySelector("h2")?.textContent).toBe("Library favorite");
  await act(() => useAppStore.getState().setActiveView("now"));
  expectRunningGame("First running game", "/first-running-banner.jpg");

  await act(() => useAppStore.setState({ activeSessions: [running[1]] }));
  expectRunningGame("Second running game", running[1].coverUrl);

  await act(() => useAppStore.setState({ activeSessions: [] }));
  expect(banner()).toBeNull();
  expect(container.querySelector(".titlebar-art")).toBeNull();
  expect(container.querySelector(".view-backdrop")).toBeNull();
  expect(container.textContent).toContain("No game detected");
});

it("runs the banner art on behind the notices above the page", async () => {
  useAppStore.setState({
    activeView: "now",
    activeSessions: [
      {
        id: 1,
        gameId: -3,
        source: "custom",
        gameName: "Running game",
        exeName: "running.exe",
        coverUrl: "/running-cover.jpg",
        startedAt: "2026-09-21T12:00:00Z",
        checkpointedAt: "2026-09-21T12:00:00Z",
      },
    ],
    runtimeError: "Could not save",
  });
  await renderApp();
  const art = container.querySelector(".titlebar-art")!;
  const bar = container.querySelector("header")!;
  const notice = container.querySelector('[role="alert"]')!;
  expect(notice.textContent).toBe("Could not save");
  // One layer behind the title bar and the notices, not one inside the bar.
  expect(bar.contains(art)).toBe(false);
  expect(art.parentElement!.contains(bar)).toBe(true);
  expect(art.parentElement!.contains(notice)).toBe(true);
  // The banner starts its crop lower by the height of the notices.
  expect(
    container.querySelector("main")!.style.getPropertyValue("--hero-lead"),
  ).toContain("var(--notice-height");
});

it("loads a saved banner before opening My Games and follows new play evidence", async () => {
  useAppStore.getState().setViewShowHero("achievements", true);
  await renderApp();
  expect(banner()?.querySelector("h2")?.textContent).toBe("Library favorite");
  await act(() =>
    useAppStore.setState({
      recentSessions: [
        {
          id: 1,
          gameId: -2,
          source: "custom",
          gameName: "Shelf favorite",
          exeName: "game-2.exe",
          startedAt: "2026-09-21T12:00:00Z",
          endedAt: "2026-09-21T13:00:00Z",
          durationSeconds: 3600,
        },
      ],
    }),
  );
  expect(banner()?.querySelector("h2")?.textContent).toBe("Shelf favorite");
  await act(() =>
    useAppStore.setState({ exeCache: new Map(), recentSessions: [] }),
  );
  expect(banner()).toBeNull();
  expect(container.textContent).toContain(
    "once you have games in your library",
  );
  await toggle("Hide banner");
  expect(container.textContent).not.toContain(
    "once you have games in your library",
  );
});

it("uses the global banner on other views after visiting a shelf with its own banner", async () => {
  useAppStore.getState().setActiveView("games");
  useAppStore
    .getState()
    .setLibraryFeaturedGame({ gameId: -1, source: "custom" });
  useAppStore.getState().savePersonalShelf({
    name: "Weekend",
    featuredGame: { gameId: -2, source: "custom" },
  });
  useAppStore.getState().setViewShowHero("achievements", true);
  await renderApp();
  const shelf = [
    ...container.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Library shelf"] [role="tab"]',
    ),
  ].find((button) => button.textContent?.startsWith("Weekend"))!;
  await act(() => shelf.click());
  expect(
    container.querySelector('[data-banner-variant="full"] h2')?.textContent,
  ).toBe("Shelf favorite");
  await act(() => useAppStore.getState().setActiveView("achievements"));
  expect(banner()?.querySelector("h2")?.textContent).toBe("Library favorite");
  await act(() => useAppStore.getState().setActiveView("games"));
  expect(
    container.querySelector('[data-banner-variant="full"] h2')?.textContent,
  ).toBe("Shelf favorite");
});

it("keeps a launch in progress locked when switching to another banner", async () => {
  const { acquireLaunchLock, releaseLaunchLock } =
    useLibraryLaunchLock.getState();
  expect(acquireLaunchLock("library-card")).toBe(true);
  useAppStore.setState({
    settings: {
      ...useAppStore.getState().settings,
      gameLaunchingEnabled: true,
    },
    manualLaunchTargets: new Map([
      [
        "-1:custom",
        {
          exeName: "game-1.exe",
          path: "C:\\Games\\game-1.exe",
          owner: { gameId: -1, source: "custom" },
        },
      ],
    ]),
  });
  useAppStore.getState().setViewShowHero("achievements", true);
  await renderApp();
  const play = banner()!.querySelector<HTMLButtonElement>(
    '[aria-label="Play: Library favorite"]',
  )!;
  expect(play).not.toBeNull();
  await act(() => play.click());
  expect(launchGame).not.toHaveBeenCalled();
  await act(() => releaseLaunchLock("library-card"));
  await act(() => play.click());
  expect(launchGame).toHaveBeenCalledOnce();
});

// docs/history-ranges-plan.md 34: the game goes to the search box as a chip.
it("opens My History filtered to the banner's game, as a chip rather than search text", async () => {
  useAppStore.setState({
    recentSessions: [
      {
        id: 1,
        gameId: -1,
        source: "custom",
        gameName: "Library favorite",
        exeName: "game-1.exe",
        startedAt: "2026-09-20T10:00:00Z",
        endedAt: "2026-09-20T11:00:00Z",
        durationSeconds: 3600,
      },
    ],
  });
  useAppStore.getState().setViewShowHero("achievements", true);
  await renderApp();
  expect(banner()?.querySelector("h2")?.textContent).toBe("Library favorite");
  await menuItem("Show history");
  const state = useAppStore.getState();
  expect(state.activeView).toBe("history");
  expect(state.historyGameKey).not.toBeNull();
  expect(state.historyGameName).toBe("Library favorite");
  expect(state.historyQuery).toBe("");
});

/* Banner art loads softly (Phil, 2026-11-23: "looks so bad while the banner
   isn't loaded yet"). Until the big art has loaded, the banner shows the
   game's blurred cover in its place, and the art fades in once it is there.
   The same art around the banner and behind the title bar fades in too. Art
   the webview already has shows at once. */
function bannerWithArt() {
  useAppStore.setState({
    exeCache: new Map<string, ReturnType<typeof entry> & { coverUrl?: string }>([
      [
        "game-1.exe",
        { ...entry(-1, "Library favorite"), coverUrl: "/library-cover.jpg" },
      ],
      ["game-2.exe", entry(-2, "Shelf favorite")],
    ]),
    customHeroArt: {
      [customHeroArtKey(entry(-1, "Library favorite"))]: "/library-banner.jpg",
    },
  });
  useAppStore.getState().setViewShowHero("achievements", true);
}

const artImages = () =>
  [...container.querySelectorAll<HTMLImageElement>("img")].filter(
    (img) => img.getAttribute("src") === "/library-banner.jpg",
  );

it("keeps the banner art hidden over the blurred cover until it has loaded, then fades it in", async () => {
  bannerWithArt();
  await renderApp();
  const card = banner()!;
  const art = card.querySelector<HTMLImageElement>(
    'img[src="/library-banner.jpg"]',
  )!;
  expect(art.hasAttribute("data-img-loading")).toBe(true);
  // The card shows the game's cover, blurred, in the meantime.
  expect(
    card.querySelector('canvas[data-src="/library-cover.jpg"]'),
  ).not.toBeNull();

  await act(async () => {
    art.dispatchEvent(new Event("load"));
  });

  expect(art.hasAttribute("data-img-loading")).toBe(false);
  expect(art.hasAttribute("data-img-fade-in")).toBe(true);
});

it("fades in the art around the banner and behind the title bar as well", async () => {
  bannerWithArt();
  await renderApp();
  // The card, the continuation around it and the title bar strip.
  expect(artImages().length).toBeGreaterThanOrEqual(3);
  for (const img of artImages())
    expect(img.hasAttribute("data-img-loading")).toBe(true);
});

/* Phil, 2026-11-24: loading pictures shimmer. Only the banner card itself
   does; the art around it and behind the title bar only decorates, and the
   blurred cover under the art is the card's placeholder. */
it("shimmers only the banner card's art while it loads, not the decoration around it", async () => {
  bannerWithArt();
  await renderApp();
  const card = banner()!;
  const shimmering = artImages().filter(
    (img) => !img.hasAttribute("data-no-shimmer"),
  );
  expect(shimmering).toEqual([
    card.querySelector('img[src="/library-banner.jpg"]'),
  ]);
  // The blurred cover is a SoftLight: hidden until painted, never shimmering.
  expect(
    card.querySelector('canvas[data-src="/library-cover.jpg"]'),
  ).not.toBeNull();
});

it("shows banner art the webview already has at once", async () => {
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(
    1920,
  );
  bannerWithArt();
  await renderApp();
  for (const img of artImages()) {
    expect(img.hasAttribute("data-img-loading")).toBe(false);
    expect(img.hasAttribute("data-img-fade-in")).toBe(false);
  }
});
