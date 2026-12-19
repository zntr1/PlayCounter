// @vitest-environment happy-dom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  closeScreenshotViewer,
  toScreenshot,
  useScreenshotViewer,
  useScreenshots,
  type ScreenshotFile,
} from "../screenshots";
import { useAppStore } from "../store";
import { SessionScreenshots } from "./SessionScreenshots";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (path: string) => `asset://${path}`,
}));
// happy-dom can't load asset:// files: every picture would fail.
vi.mock("./ArtImage", () => ({
  ArtImage: ({ onError: _failed, ...props }: ComponentProps<"img">) => (
    <img {...props} />
  ),
}));

function file(name: string, caption: string | null): ScreenshotFile {
  return {
    path: `C:\\Pictures\\PlayCounter\\Elden Ring\\${name}`,
    folder: "Elden Ring",
    name,
    bytes: 1000,
    modifiedMs: 0,
    previewPath: `C:\\previews\\${name}`,
    caption,
  };
}

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const start = new Date(2026, 10, 8, 20, 0, 0).getTime();
  useAppStore.setState({
    activeSessions: [],
    recentSessions: [
      {
        id: 1,
        gameId: 1,
        gameName: "Elden Ring",
        exeName: "eldenring.exe",
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(start + 2 * 3_600_000).toISOString(),
        durationSeconds: 2 * 3600,
      },
    ],
  });
  useScreenshots.setState({
    files: [
      toScreenshot(file("Elden Ring 2026-11-08 20-31-00.jpg", "Boss arena")),
      toScreenshot(file("Elden Ring 2026-11-08 20-58-00.jpg", null)),
    ],
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() =>
    root.render(<SessionScreenshots sessionId={1} gameName="Elden Ring" />),
  );
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  closeScreenshotViewer();
  useScreenshots.setState({ files: [] });
  vi.unstubAllGlobals();
});

it("shows one journal preview with the remaining count and opens every picture", async () => {
  await act(() =>
    root.render(
      <SessionScreenshots sessionId={1} gameName="Elden Ring" singlePreview />,
    ),
  );
  const tiles = container.querySelectorAll<HTMLButtonElement>("li button");
  expect(tiles).toHaveLength(1);
  expect(tiles[0].textContent).toBe("+1");
  expect(tiles[0].getAttribute("aria-label")).toBe("Open screenshot 1 of 2");
  await act(() => tiles[0].click());
  const { shots, index } = useScreenshotViewer.getState();
  expect(index).toBe(0);
  expect(shots).toEqual(useScreenshots.getState().files);
});

it("shows a picture's new preview once it was marked up", async () => {
  const [first, second] = useScreenshots.getState().files;
  await act(() =>
    useScreenshots.setState({
      files: [
        {
          ...first,
          modifiedMs: 9000,
          pictureMs: 9000,
          previewPath: "C:\\previews\\marked.jpg",
        },
        second,
      ],
    }),
  );
  const [tile] = [...container.querySelectorAll("li button img")];
  expect(tile.getAttribute("src")).toBe("asset://C:\\previews\\marked.jpg");
});

it("marks pictures with a caption and shows the caption on hover", () => {
  const [captioned, plain] = [...container.querySelectorAll("li button")];
  expect(captioned.getAttribute("title")).toBe("Boss arena");
  expect(captioned.querySelector("[data-caption-mark]")).not.toBeNull();
  expect(plain.hasAttribute("title")).toBe(false);
  expect(plain.querySelector("[data-caption-mark]")).toBeNull();
});

it("keeps a small picture as it is when only its caption changes", async () => {
  const [first, second] = useScreenshots.getState().files;
  const before = container.querySelector("li button img");
  await act(() =>
    useScreenshots.setState({
      files: [
        {
          ...first,
          caption: "Boss arena, again",
          modifiedMs: 7000,
          previewPath: "C:\\previews\\renamed.jpg",
        },
        second,
      ],
    }),
  );
  // The same element: nothing loads again or shimmers.
  expect(container.querySelector("li button img")).toBe(before);
});
