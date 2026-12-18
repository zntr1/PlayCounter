// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore, type ActiveSession } from "../../store";
import { setPickedCoverFile } from "../../tracker";
import { useGameDetailsRequest } from "../openGameDetails";
import { ActiveGameHero } from "./ActiveGameHero";
import { MyGamesView } from "./MyGamesView";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({ status: "empty" }),
}));

let root: Root;
let container: HTMLDivElement;

const running: ActiveSession = {
  id: 1,
  gameId: 7,
  igdbId: 700,
  gameName: "Elden Ring",
  exeName: "eldenring.exe",
  coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co4jni.jpg",
  source: "igdb",
  startedAt: "2026-12-18T10:00:00.000Z",
  checkpointedAt: "2026-12-18T11:00:00.000Z",
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useGameDetailsRequest.setState({ request: null });
  useAppStore.setState({
    activeView: "now",
    activeSessions: [running],
    settings: {
      ...useAppStore.getState().settings,
      libraryShowShelves: false,
      libraryShowNewRow: false,
    },
  });
  useAppStore.getState().setExeCacheEntry({
    exeName: "eldenring.exe",
    state: "matched",
    gameId: 7,
    igdbId: 700,
    gameName: "Elden Ring",
    coverUrl: running.coverUrl,
    source: "igdb",
    lastCheckedAt: "2026-12-18T10:00:00.000Z",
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

async function renderNowPlayingWithHost({
  session = running,
  renderContent = false,
  tourAnchor,
}: {
  session?: ActiveSession;
  renderContent?: boolean;
  tourAnchor?: string;
} = {}) {
  const state = useAppStore.getState();
  await act(() =>
    root.render(
      <>
        <ActiveGameHero
          session={session}
          elapsedSeconds={3600}
          recentSessions={[]}
          showDurationDays={false}
          exeCache={state.exeCache}
          resolveIgdbId={() => session.igdbId}
          archivedGameSeconds={{}}
          playtimeAdjustments={{}}
          statusLabel="Now playing"
          tourAnchor={tourAnchor}
        />
        <MyGamesView renderContent={renderContent} />
      </>,
    ),
  );
}

const coverButton = () =>
  container.querySelector<HTMLButtonElement>(
    'button[aria-label="Open details for Elden Ring"]',
  );

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const menu = () => document.querySelector<HTMLElement>('[role="menu"]');

const menuItemNamed = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === label,
  );

it("left-clicking the cover opens Game Details in place without leaving Now Playing", async () => {
  await renderNowPlayingWithHost();
  expect(container.querySelector(".game-library-card")).toBeNull();

  await act(async () => {
    coverButton()!.click();
  });

  expect(dialog()?.textContent).toContain("Elden Ring");
  expect(useAppStore.getState().activeView).toBe("now");
});

it("right-clicking the cover opens the existing My Games context menu in place", async () => {
  await renderNowPlayingWithHost();

  await act(async () => {
    coverButton()!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 140,
        clientY: 220,
      }),
    );
  });

  expect(menu()).not.toBeNull();
  expect(menuItemNamed("Open Details")).toBeDefined();
  expect(menuItemNamed("Appearance")).toBeDefined();
  expect(dialog()).toBeNull();

  await act(async () => {
    menuItemNamed("Open Details")!.click();
  });

  expect(menu()).toBeNull();
  expect(dialog()?.textContent).toContain("Elden Ring");
  expect(useAppStore.getState().activeView).toBe("now");
});

it("Appearance > Upload cover works from the Now Playing cover context menu", async () => {
  let picker: HTMLInputElement | undefined;
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (
    this: HTMLInputElement,
  ) {
    picker = this;
  });
  vi.mocked(setPickedCoverFile).mockResolvedValue(undefined);

  await renderNowPlayingWithHost();

  await act(async () => {
    coverButton()!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 180,
      }),
    );
  });

  await act(async () => {
    menuItemNamed("Appearance")!.click();
  });
  await act(async () => {
    menuItemNamed("Upload cover")!.click();
  });

  expect(picker, "expected file picker to open").toBeDefined();
  const file = new File(["png"], "cover.png", { type: "image/png" });
  Object.defineProperty(picker!, "files", {
    value: [file],
    configurable: true,
  });
  await act(async () => {
    picker!.dispatchEvent(new Event("change", { bubbles: true }));
  });

  expect(setPickedCoverFile).toHaveBeenCalledWith(expect.any(String), file);
});

it("Remove from library dialog renders from Now Playing even before My Games cards mount", async () => {
  await renderNowPlayingWithHost({ renderContent: false });

  await act(async () => {
    coverButton()!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 120,
        clientY: 180,
      }),
    );
  });

  const remove = menuItemNamed("Remove from Library");
  expect(remove).toBeDefined();
  await act(async () => {
    remove!.click();
  });

  expect(dialog()?.textContent).toContain("Elden Ring");
});

it("empty cover placeholder is also clickable and right-clickable", async () => {
  const noCover: ActiveSession = { ...running, coverUrl: "" };
  useAppStore.setState({ activeSessions: [noCover] });
  await renderNowPlayingWithHost({ session: noCover });

  expect(coverButton()).not.toBeNull();
  await act(async () => {
    coverButton()!.click();
  });
  expect(dialog()?.textContent).toContain("Elden Ring");
});

it("keeps tour sample covers non-interactive", async () => {
  await renderNowPlayingWithHost({ tourAnchor: "now-playing-demo" });

  expect(coverButton()).toBeNull();
  expect(useGameDetailsRequest.getState().request).toBeNull();
});

it("closing the context menu does not reopen it when My Games mounts later", async () => {
  await renderNowPlayingWithHost({ renderContent: false });

  await act(async () => {
    coverButton()!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 160,
      }),
    );
  });
  expect(menu()).not.toBeNull();

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(menu()).toBeNull();

  await renderNowPlayingWithHost({ renderContent: true });
  expect(menu()).toBeNull();
  expect(dialog()).toBeNull();
});
