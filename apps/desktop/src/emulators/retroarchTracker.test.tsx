// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Game } from "@playcounter/shared";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (value: string) => value,
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

import { useAppStore } from "../store";
import {
  resetEmulatorLookupCooldownsForTests,
  scanProcessesNow,
  searchEmulatorGames,
} from "../tracker";
import { EmulatorGamePicker } from "../ui/views/emulators/EmulatorGamePicker";

describe("retroarch pre-backend resilience and picker UX", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    invokeMock.mockReset();
    resetEmulatorLookupCooldownsForTests();
    localStorage.clear();
    useAppStore.setState(useAppStore.getInitialState(), true);
    useAppStore.setState({
      backendHealth: {
        status: "online",
        checkedAt: new Date().toISOString(),
        detail: null,
      },
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://api.example.test",
        emulatorDetection: true,
        emulatorContentLookup: true,
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("isolates HTTP 400 per emulator in mixed resolve batches and cools down only the unsupported emulator", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/emulator/resolve")) {
          const body = JSON.parse(String(init?.body)) as {
            items: Array<{ key: string; emulatorId: string }>;
          };
          if (body.items.some((item) => item.emulatorId === "retroarch")) {
            return Response.json(
              { error: "Unsupported emulatorId: retroarch" },
              { status: 400 },
            );
          }
          return Response.json({
            results: body.items.map((item) => ({
              key: item.key,
              confidence: "curated",
              game: {
                id: 500,
                igdbId: 1025,
                name: "Super Mario Sunshine",
                coverUrl: "",
                source: "igdb",
              },
            })),
          });
        }
        return Response.json({ results: [] });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    invokeMock.mockImplementation(async (command: string) => {
      if (command === "scan_processes") {
        return [
          {
            exeName: "retroarch.exe",
            exePath: String.raw`C:\RetroArch\retroarch.exe`,
            pid: 101,
            startedAtUnix: 1_700_000_000,
            emulatorId: "retroarch",
            commandLine: [],
            windowTitle: "RetroArch Snes9x 1.62.3",
            retroarch: {
              loadedCore: "snes9x_libretro.dll",
              modulesReadable: true,
              historyTop: {
                path: String.raw`D:\ROMs\Super Mario World (USA).sfc`,
                corePath: String.raw`C:\RetroArch\cores\snes9x_libretro.dll`,
              },
            },
          },
          {
            exeName: "Dolphin.exe",
            exePath: String.raw`C:\Dolphin\Dolphin.exe`,
            pid: 102,
            startedAtUnix: 1_700_000_000,
            emulatorId: "dolphin",
            commandLine: ["-e", String.raw`D:\ROMs\Super Mario Sunshine.rvz`],
            windowTitle: "Dolphin 2409 | Super Mario Sunshine",
          },
        ];
      }
      return undefined;
    });

    await scanProcessesNow();

    // Mixed batch got 400, split by emulatorId: Dolphin succeeded, RetroArch marked unknown.
    const state = useAppStore.getState();
    expect(
      state.emulatorMappings.get("dolphin:rom:super mario sunshine.rvz")
        ?.gameName,
    ).toBe("Super Mario Sunshine");
    const raObs = state.emulatorObservations.find(
      (obs) => obs.kind === "content" && obs.emulatorId === "retroarch",
    );
    expect(raObs).toMatchObject({
      kind: "content",
      emulatorId: "retroarch",
      state: "unknown",
    });

    // Second scan should NOT re-send RetroArch during its 30-minute cooldown.
    fetchMock.mockClear();
    useAppStore.setState({
      emulatorObservations: [],
    });
    await scanProcessesNow();
    const resolveCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/api/emulator/resolve"),
    );
    expect(resolveCalls).toHaveLength(0);

    // Changing apiEndpoint clears the per-emulator cooldown.
    useAppStore.setState({
      emulatorObservations: [],
      settings: {
        ...useAppStore.getState().settings,
        apiEndpoint: "https://api-v2.example.test",
      },
    });
    await scanProcessesNow();
    const callsAfterSwitch = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/api/emulator/resolve"),
    );
    expect(callsAfterSwitch).toHaveLength(1);
    expect(String(callsAfterSwitch[0][0])).toBe(
      "https://api-v2.example.test/api/emulator/resolve",
    );
  });

  it("falls back to /api/games/search on HTTP 400 from /api/emulator/games/search", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/emulator/games/search")) {
        return Response.json(
          { error: "Unsupported emulatorId" },
          { status: 400 },
        );
      }
      if (url.includes("/api/games/search")) {
        return Response.json({
          games: [
            {
              id: 777,
              igdbId: 1070,
              name: "Super Mario World",
              coverUrl: "https://images.igdb.com/cover.jpg",
              releaseYear: 1990,
              platforms: ["Super Nintendo Entertainment System", "Game Boy Advance"],
              source: "igdb",
            },
          ],
        });
      }
      return Response.json({ error: "unexpected" }, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const games = await searchEmulatorGames("retroarch", "Super Mario World");
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      id: 777,
      igdbId: 1070,
      source: "igdb",
      platforms: ["Super Nintendo Entertainment System", "Game Boy Advance"],
    });
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes(
          "/api/games/search?query=Super%20Mario%20World&mainGamesAndRemastersOnly=false",
        ),
      ),
    ).toBe(true);
  });

  it("renders game.platforms in EmulatorGamePicker and hides Add & Share for custom candidates", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root: Root = createRoot(container);
    const onSelect = vi.fn();
    const onSelectAndShare = vi.fn();

    const candidates: Game[] = [
      {
        id: 777,
        igdbId: 1070,
        name: "Aladdin",
        coverUrl: "",
        releaseYear: 1993,
        platforms: ["Super Nintendo Entertainment System"],
        source: "igdb",
      },
      {
        id: -1071,
        igdbId: 1071,
        name: "Local Only Prototype",
        coverUrl: "",
        releaseYear: 1994,
        platforms: ["Sega Mega Drive/Genesis"],
        source: "custom",
      },
    ];

    try {
      await act(() => {
        root.render(
          <EmulatorGamePicker
            emulatorId="retroarch"
            platformLabel="RetroArch"
            contentDisplay="Aladdin (USA).sfc"
            initialQuery="Aladdin"
            suggested={candidates}
            variant="dialog"
            busy={false}
            onSelect={onSelect}
            onSelectAndShare={onSelectAndShare}
            onSelectCustom={vi.fn()}
          />,
        );
      });

      const text = container.textContent ?? "";
      expect(text).toContain("1993 · Super Nintendo Entertainment System");
      expect(text).toContain("1994 · Sega Mega Drive/Genesis");

      // Only the positive-ID IGDB game gets "Add & Share"; the custom game gets plain select button.
      const shareButtons = [...container.querySelectorAll("button")].filter(
        (button) => button.textContent?.includes("Add & Share"),
      );
      expect(shareButtons).toHaveLength(1);
      expect(shareButtons[0].getAttribute("aria-label")).toContain("Aladdin");

      const customSelectButton = [
        ...container.querySelectorAll("button"),
      ].find((button) =>
        button.getAttribute("aria-label")?.includes("Local Only Prototype"),
      );
      expect(customSelectButton).toBeTruthy();
      expect(customSelectButton?.textContent).toContain("Select this game");
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  });
});
