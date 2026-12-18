// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (path: string) => `asset://${path}`,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
}));

import {
  formatMediaDuration,
  isSupportedMediaPath,
  linkedMediaBySession,
  mediaTimeFromName,
  normalizeMediaPathKey,
  toLinkedMedia,
  useLinkedMedia,
  type LinkedMediaFile,
} from "./media";
import { toScreenshot, useScreenshots } from "./screenshots";
import { useAppStore } from "./store";
import { SessionScreenshots } from "./ui/SessionScreenshots";

const at = (year: number, month: number, day: number, hour: number, min: number, sec = 0) =>
  new Date(year, month - 1, day, hour, min, sec).getTime();

function makeSession(
  id: number,
  igdbId: number,
  gameName: string,
  startMs: number,
  durationSeconds: number,
): Session {
  return {
    id,
    gameId: id,
    igdbId,
    gameName,
    source: "igdb",
    coverUrl: "",
    exeName: "game.exe", // i18n-exempt: sample game file
    startedAt: new Date(startMs).toISOString(),
    endedAt: new Date(startMs + durationSeconds * 1000).toISOString(),
    durationSeconds,
  };
}

function makeLinked(overrides: Partial<LinkedMediaFile> = {}) {
  return toLinkedMedia({
    gameKey: "igdb#119133",
    path: "C:\\Users\\Me\\Videos\\Elden Ring\\Elden Ring 2026.11.22 - 21.12.40.05.DVR.mp4",
    name: "Elden Ring 2026.11.22 - 21.12.40.05.DVR.mp4",
    kind: "video",
    source: "linked-folder",
    sourceFolder: "C:\\Users\\Me\\Videos\\Elden Ring",
    bytes: 42_000_000,
    modifiedMs: at(2026, 11, 22, 21, 12, 40),
    encodedMs: null,
    durationSeconds: 84,
    previewPath: "C:\\previews\\clip.jpg",
    caption: null,
    missing: false,
    ...overrides,
  });
}

describe("mediaTimeFromName", () => {
  it("parses NVIDIA GeForce ShadowPlay filenames", () => {
    expect(
      mediaTimeFromName("Elden Ring 2026.11.22 - 21.12.40.05.DVR.mp4"),
    ).toBe(at(2026, 11, 22, 21, 12, 40));
  });

  it("parses OBS and PlayCounter ISO-style filenames", () => {
    expect(mediaTimeFromName("2026-11-22 21-14-03.mkv")).toBe(
      at(2026, 11, 22, 21, 14, 3),
    );
    expect(mediaTimeFromName("Replay_2026-11-22_21-14-03.mp4")).toBe(
      at(2026, 11, 22, 21, 14, 3),
    );
  });

  it("parses Xbox Game Bar US AM/PM filenames", () => {
    expect(mediaTimeFromName("Elden Ring 11_22_2026 9_12_40 PM.mp4")).toBe(
      at(2026, 11, 22, 21, 12, 40),
    );
    expect(mediaTimeFromName("Elden Ring 11_22_2026 12_05_00 AM.mp4")).toBe(
      at(2026, 11, 22, 0, 5, 0),
    );
  });

  it("parses compact Switch/PS5/Steam timestamps and rejects impossible dates", () => {
    expect(mediaTimeFromName("20261122_211240_clip.mp4")).toBe(
      at(2026, 11, 22, 21, 12, 40),
    );
    expect(mediaTimeFromName("2026-13-45 99-00-00.mp4")).toBeNull();
    expect(mediaTimeFromName("random_boss_fight.mp4")).toBeNull();
  });
});

describe("media helpers", () => {
  it("formats durations in m:ss and h:mm:ss", () => {
    expect(formatMediaDuration(38)).toBe("0:38");
    expect(formatMediaDuration(84)).toBe("1:24");
    expect(formatMediaDuration(3665)).toBe("1:01:05");
  });

  it("validates extensions and normalizes Windows paths", () => {
    expect(isSupportedMediaPath("D:\\Clips\\boss.MP4")).toBe(true);
    expect(isSupportedMediaPath("D:\\Clips\\shot.webp")).toBe(true);
    expect(isSupportedMediaPath("D:\\Clips\\readme.txt")).toBe(false);
    expect(normalizeMediaPathKey("\\\\?\\D:\\Clips\\Boss.MP4")).toBe(
      "d:/clips/boss.mp4",
    );
  });
});

describe("linkedMediaBySession", () => {
  it("matches clips strictly to sessions of the same game, including the 2-minute post-close grace window", () => {
    const start = at(2026, 11, 22, 20, 0, 0);
    const eldenSession = makeSession(10, 119133, "Elden Ring", start, 3600);
    const otherGameSession = makeSession(11, 999999, "Hades", start, 3600);

    const midSessionClip = makeLinked({
      path: "C:\\Videos\\Elden Ring\\Elden Ring 2026.11.22 - 20.30.00.01.DVR.mp4",
      name: "Elden Ring 2026.11.22 - 20.30.00.01.DVR.mp4",
    });
    const savedRightAfterClose = makeLinked({
      path: "C:\\Videos\\Elden Ring\\Elden Ring 2026.11.22 - 21.01.30.01.DVR.mp4",
      name: "Elden Ring 2026.11.22 - 21.01.30.01.DVR.mp4",
    });
    const outsideSession = makeLinked({
      path: "C:\\Videos\\Elden Ring\\Elden Ring 2026.11.22 - 22.00.00.01.DVR.mp4",
      name: "Elden Ring 2026.11.22 - 22.00.00.01.DVR.mp4",
    });
    const missingClip = makeLinked({
      path: "E:\\Missing\\Elden Ring 2026.11.22 - 20.45.00.01.DVR.mp4",
      name: "Elden Ring 2026.11.22 - 20.45.00.01.DVR.mp4",
      missing: true,
    });

    const map = linkedMediaBySession(
      [midSessionClip, savedRightAfterClose, outsideSession, missingClip],
      [eldenSession, otherGameSession],
      at(2026, 11, 22, 23, 0, 0),
    );

    expect(map.get(eldenSession.id)?.map((c) => c.name)).toEqual([
      midSessionClip.name,
      savedRightAfterClose.name,
    ]);
    // Never matched to another game's overlapping session.
    expect(map.get(otherGameSession.id)).toBeUndefined();
  });
});

describe("SessionScreenshots with linked GeForce clips", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    useAppStore.setState(useAppStore.getInitialState(), true);
    useScreenshots.setState({ files: [] });
    useLinkedMedia.setState({ files: [], foldersByGame: {} });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("shows linked GeForce clips alongside PlayCounter screenshots on the session row", async () => {
    const start = at(2026, 11, 22, 20, 0, 0);
    const eldenSession = makeSession(42, 119133, "Elden Ring", start, 7200);
    useAppStore.setState({ recentSessions: [eldenSession] });

    useScreenshots.setState({
      files: [
        toScreenshot({
          path: "C:\\Pictures\\PlayCounter\\Elden Ring\\Elden Ring 2026-11-22 21-14-03.jpg",
          folder: "Elden Ring",
          name: "Elden Ring 2026-11-22 21-14-03.jpg",
          bytes: 1200,
          modifiedMs: at(2026, 11, 22, 21, 14, 3),
          previewPath: "C:\\previews\\shot.jpg",
          caption: "Victory",
        }),
      ],
    });
    useLinkedMedia.setState({
      files: [makeLinked({ durationSeconds: 84, caption: "Margit parry" })],
      foldersByGame: {
        "igdb#119133": [
          { path: "C:\\Users\\Me\\Videos\\Elden Ring", recursive: true },
        ],
      },
    });

    await act(() =>
      root.render(<SessionScreenshots sessionId={42} gameName="Elden Ring" />),
    );

    const tiles = container.querySelectorAll("li");
    expect(tiles).toHaveLength(2);
    // Clip at 21:12 comes first, then screenshot at 21:14, with duration pill.
    expect(tiles[0].textContent).toContain("1:24");
    expect(tiles[0].querySelector("[data-caption-mark]")).not.toBeNull();
    expect(tiles[1].querySelector("[data-caption-mark]")).not.toBeNull();
  });
});
