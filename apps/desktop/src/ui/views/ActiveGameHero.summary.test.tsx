// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toLinkedMedia, useLinkedMedia } from "../../media";
import {
  toScreenshot,
  useScreenshots,
  type ScreenshotFile,
} from "../../screenshots";
import { useAppStore, type ActiveSession } from "../../store";
import { ActiveGameHero } from "./ActiveGameHero";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (path: string) => `asset://${path}`,
}));
vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("../ArtImage", () => ({
  ArtImage: ({ onError: _failed, ...props }: ComponentProps<"img">) => (
    <img {...props} />
  ),
}));

const SUMMARY =
  "A top-down roguelike action-adventure game and remake of the 2011 original, rebuilt from its Flash engine to enable expanded content and features. Players control Isaac through procedurally generated basements.";

vi.mock("../../gameDetails", () => ({
  useGameDetails: () => ({
    status: "ready",
    details: {
      igdbId: 700,
      name: "The Binding of Isaac: Rebirth",
      summary: SUMMARY,
      releaseYear: 2014,
      genres: ["Shooter", "Puzzle"],
      gameModes: [],
      platforms: [],
      artworkUrls: [],
      screenshotUrls: [],
      heroUrls: [],
    },
  }),
}));

const TONIGHT = new Date(2026, 10, 27, 20, 0, 0).getTime();

const running: ActiveSession = {
  id: 2,
  gameId: 7,
  igdbId: 700,
  gameName: "The Binding of Isaac: Rebirth",
  exeName: "isaac-ng.exe",
  coverUrl: "",
  source: "igdb",
  startedAt: new Date(TONIGHT).toISOString(),
  checkpointedAt: new Date(TONIGHT + 15_000).toISOString(),
};

function screenshotFile(ms: number): ScreenshotFile {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  const name = `The Binding of Isaac Rebirth ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}-00.jpg`;
  return {
    path: `C:\\Pictures\\PlayCounter\\The Binding of Isaac Rebirth\\${name}`,
    folder: "The Binding of Isaac Rebirth",
    name,
    bytes: 1000,
    modifiedMs: ms,
    previewPath: `C:\\previews\\${name}`,
    caption: null,
  };
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TONIGHT + 60_000);
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({ activeSessions: [running] });
  useScreenshots.setState({ files: [] });
  useLinkedMedia.setState({
    files: [],
    foldersByGame: {},
    hiddenCountsByGame: {},
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  useScreenshots.setState({ files: [] });
  useLinkedMedia.setState({
    files: [],
    foldersByGame: {},
    hiddenCountsByGame: {},
  });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderHero() {
  const state = useAppStore.getState();
  await act(() =>
    root.render(
      <ActiveGameHero
        session={running}
        elapsedSeconds={15}
        recentSessions={[]}
        showDurationDays={false}
        exeCache={state.exeCache}
        resolveIgdbId={() => running.igdbId}
        archivedGameSeconds={{}}
        playtimeAdjustments={{}}
        statusLabel="Now playing"
      />,
    ),
  );
}

const summaryParagraph = () =>
  container.querySelector<HTMLParagraphElement>('p[lang="en"]');

it("shows a longer game description when the game has no media", async () => {
  await renderHero();
  const paragraph = summaryParagraph()!;
  expect(paragraph.textContent).toBe(SUMMARY);
  expect(paragraph.className).toContain("line-clamp-4");
  expect(paragraph.className).toContain("max-w-xl");
  expect(paragraph.className).not.toContain("line-clamp-2");
});

it("keeps the description compact when screenshots are present and reacts to media changes", async () => {
  await renderHero();
  expect(summaryParagraph()!.className).toContain("line-clamp-4");

  await act(() => {
    useScreenshots.setState({
      files: [toScreenshot(screenshotFile(TONIGHT + 30_000))],
    });
  });

  const compact = summaryParagraph()!;
  expect(compact.className).toContain("line-clamp-2");
  expect(compact.className).toContain("max-w-xl");
  expect(container.querySelector('ul[aria-label="Screenshots"]')).not.toBeNull();

  await act(() => {
    useScreenshots.setState({ files: [] });
  });

  const expandedAgain = summaryParagraph()!;
  expect(expandedAgain.className).toContain("line-clamp-4");
  expect(container.querySelector('ul[aria-label="Screenshots"]')).toBeNull();
});

it("treats missing-only linked media as having no media, and collapses for present linked media", async () => {
  useLinkedMedia.setState({
    files: [
      toLinkedMedia({
        gameKey: "igdb#700",
        path: "C:\\Clips\\isaac.mp4",
        name: "isaac.mp4",
        kind: "video",
        source: "linked-file",
        sourceFolder: "C:\\Clips",
        bytes: 1000,
        modifiedMs: TONIGHT + 20_000,
        encodedMs: null,
        durationSeconds: 12,
        previewPath: null,
        caption: null,
        missing: true,
      }),
    ],
  });

  await renderHero();
  expect(summaryParagraph()!.className).toContain("line-clamp-4");

  await act(() => {
    useLinkedMedia.setState({
      files: [
        toLinkedMedia({
          gameKey: "igdb#700",
          path: "C:\\Clips\\isaac.mp4",
          name: "isaac.mp4",
          kind: "video",
          source: "linked-file",
          sourceFolder: "C:\\Clips",
          bytes: 1000,
          modifiedMs: TONIGHT + 20_000,
          encodedMs: null,
          durationSeconds: 12,
          previewPath: "C:\\previews\\isaac.jpg",
          caption: null,
          missing: false,
        }),
      ],
    });
  });

  expect(summaryParagraph()!.className).toContain("line-clamp-2");
  expect(summaryParagraph()!.className).toContain("max-w-xl");
});
