// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmulatorObservation } from "@playcounter/core/emulators/types";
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
import { EmulatorPickerCard } from "../ui/views/emulators/EmulatorPickerCard";
import { EmulatorView } from "../ui/views/EmulatorsView";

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
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const retroArch = {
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
  };
  const dolphin = {
    exeName: "Dolphin.exe",
    exePath: String.raw`C:\Dolphin\Dolphin.exe`,
    pid: 102,
    startedAtUnix: 1_700_000_000,
    emulatorId: "dolphin",
    commandLine: ["-e", String.raw`D:\ROMs\Super Mario Sunshine.rvz`],
    windowTitle: "Dolphin 2409 | Super Mario Sunshine",
  };

  type Item = { key: string; emulatorId: string };

  /** Scans with these emulators open against a server that names what it
   *  rejects, as the real one does. */
  function setUp(
    processes: object[],
    reject: (item: Item) => string | null,
    opaque = false,
  ) {
    const requests: { url: string; emulators: string[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.endsWith("/api/emulator/resolve")) {
          return Response.json({ results: [] });
        }
        const { items } = JSON.parse(String(init?.body)) as { items: Item[] };
        requests.push({ url, emulators: items.map((it) => it.emulatorId) });
        const issues = items.flatMap((item, index) => {
          const field = reject(item);
          return field
            ? [{ path: `items.${index}.${field}`, message: "" }]
            : [];
        });
        if (issues.length > 0) {
          return Response.json(
            opaque ? "no" : { error: "Bad Request", issues },
            {
              status: 400,
            },
          );
        }
        return Response.json({
          results: items.map((item) => ({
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
      }),
    );
    invokeMock.mockImplementation(async (command: string) =>
      command === "scan_processes" ? processes : undefined,
    );
    return requests;
  }

  const observed = (emulatorId: string) =>
    useAppStore
      .getState()
      .emulatorObservations.find(
        (it) => it.kind === "content" && it.emulatorId === emulatorId,
      );
  const unknownRetroArch = ({ emulatorId }: Item) =>
    emulatorId === "retroarch" ? "emulatorId" : null;
  const setServer = (apiEndpoint: string) =>
    useAppStore.setState({
      settings: { ...useAppStore.getState().settings, apiEndpoint },
    });

  it("uses the current ROM extension without sending the path or relying on stale arguments", async () => {
    const items: Item[] = [];
    setUp(
      ["Aladdin", "Rayman"].map((game, i) => ({
        ...dolphin,
        exeName: "mGBA.exe",
        exePath: String.raw`C:\mGBA\mGBA.exe`,
        emulatorId: "mgba",
        pid: 200 + i,
        commandLine: [String.raw`D:\Private\Aladdin.gba`],
        windowTitle: `mGBA - ${game} (59.7275 fps) - 0.10.5`,
      })),
      (item) => {
        items.push(item);
        return null;
      },
    );
    await scanProcessesNow();
    expect(items).toContainEqual(
      expect.objectContaining({
        key: "mgba:rom:aladdin",
        platformHint: "gba",
      }),
    );
    expect(items.find((item) => item.key === "mgba:rom:rayman")).toEqual({
      key: "mgba:rom:rayman",
      emulatorId: "mgba",
      contentKind: "rom",
      contentValue: "rayman",
    });
    expect(JSON.stringify(items)).not.toContain("Private");
  });

  it("asks once for a zipped game, before and after its history entry", async () => {
    const path = String.raw`D:\ROMs\Bundle.zip`;
    const started = {
      ...retroArch,
      commandLine: ["-L", "snes9x_libretro.dll", path],
      retroarch: {
        ...retroArch.retroarch,
        launchZips: { [path]: ["Kirby.sfc", "README.md"] },
      },
    };
    const processes = [started];
    const requests = setUp(processes, () => null);
    await scanProcessesNow();
    processes[0] = {
      ...started,
      retroarch: {
        ...started.retroarch,
        historyTop: {
          ...retroArch.retroarch.historyTop,
          path,
          innerNames: ["Kirby.sfc", "README.md"],
        },
        historyMtimeUnix: retroArch.startedAtUnix + 5,
      },
    } as typeof started;
    await scanProcessesNow();
    await scanProcessesNow();
    expect(requests).toHaveLength(1);
    const { emulatorMappings, emulatorObservations, activeSessions } =
      useAppStore.getState();
    expect([...emulatorMappings.keys()]).toEqual(["retroarch:rom:snes|kirby"]);
    expect(emulatorObservations).toEqual([]);
    expect(activeSessions).toHaveLength(1);
  });

  it("looks up the other emulators when the server does not know one", async () => {
    const requests = setUp([retroArch, dolphin], unknownRetroArch);
    await scanProcessesNow();
    expect(requests.map((it) => it.emulators)).toEqual([
      ["dolphin", "retroarch"],
      ["dolphin"],
    ]);
    expect(
      useAppStore
        .getState()
        .emulatorMappings.get("dolphin:rom:super mario sunshine.rvz")?.gameName,
    ).toBe("Super Mario Sunshine");
    expect(observed("retroarch")).toMatchObject({ state: "unknown" });
  });

  it("asks an unknown emulator again after half an hour, not before", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_100_000 });
    const requests = setUp([retroArch], unknownRetroArch);
    await scanProcessesNow();
    for (const minutes of [6, 29]) {
      vi.setSystemTime(1_700_000_100_000 + minutes * 60_000);
      await scanProcessesNow();
      expect(observed("retroarch")).toMatchObject({ state: "unknown" });
    }
    expect(requests).toHaveLength(1);
    // The waiting did not count as an attempt.
    vi.setSystemTime(1_700_000_100_000 + 30 * 60_000 + 1);
    await scanProcessesNow();
    expect(requests).toHaveLength(2);
  });

  it("asks another server right away", async () => {
    const requests = setUp([retroArch], unknownRetroArch);
    await scanProcessesNow();
    setServer("https://api-v2.example.test");
    await scanProcessesNow();
    await scanProcessesNow();
    expect(requests.map((it) => it.url)).toEqual([
      "https://api.example.test/api/emulator/resolve",
      "https://api-v2.example.test/api/emulator/resolve",
    ]);
  });

  it("does not pause an emulator for one rejected game", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_100_000 });
    for (const opaque of [false, true]) {
      resetEmulatorLookupCooldownsForTests();
      useAppStore.setState({ emulatorObservations: [] });
      const requests = setUp([retroArch], () => "contentValue", opaque);
      await scanProcessesNow();
      expect(observed("retroarch")).toMatchObject({ state: "unknown" });
      vi.setSystemTime(Date.now() + 5 * 60_000);
      await scanProcessesNow();
      expect(requests).toHaveLength(2);
    }
  });

  it("drops an answer from a server the player has left", async () => {
    setUp([dolphin], () => null);
    const answer = fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      setServer("https://api-v2.example.test");
      return answer(...args);
    });
    await scanProcessesNow();
    expect(useAppStore.getState().emulatorMappings.size).toBe(0);
  });

  it("lets the player pick by hand while lookups are off", async () => {
    const requests = setUp([retroArch], () => null);
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        emulatorContentLookup: false,
      },
    });
    await scanProcessesNow();
    expect(observed("retroarch")).toMatchObject({ state: "unknown" });
    expect(requests).toEqual([]);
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
              platforms: [
                "Super Nintendo Entertainment System",
                "Game Boy Advance",
              ],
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

  it.each([200, 400])(
    "never presents a legacy server's unfiltered response (%d) as filtered",
    async (status) => {
      const mock = vi.fn(async () => Response.json({ games: [] }, { status }));
      vi.stubGlobal("fetch", mock);
      await expect(
        searchEmulatorGames("dolphin", "Mario", "wii"),
      ).rejects.toThrow("Platform filtering isn't available right now.");
      expect(mock).toHaveBeenCalledTimes(1);
    },
  );

  it("searches a long name without cutting a character in half", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        asked.push(new URL(String(input)).searchParams.get("query")!);
        return Response.json({ games: [] });
      }),
    );
    await searchEmulatorGames("retroarch", `${"a".repeat(119)}🎮`);
    await searchEmulatorGames("retroarch", `${"a".repeat(118)}🎮 more`);
    expect(asked).toEqual(["a".repeat(119), `${"a".repeat(118)}🎮`]);
  });

  it.each([
    ["dolphin", "Mario Kart Wii (USA) (En, de).rvz", "Mario Kart Wii"],
    ["melonds", "Mario Kart DS (Europe) [En,De].nds.zst", "Mario Kart DS"],
    [
      "pcsx2",
      "Final Fantasy X (Demo) (USA) (Disc 1).iso.gz",
      "Final Fantasy X (Demo)",
    ],
    ["azahar", "별의 커비（ＫＯＲ）", "별의 커비"],
    [
      "retroarch",
      "Chrono Trigger (USA) (Fan Translation).sfc",
      "Chrono Trigger (Fan Translation)",
    ],
    ["yuzu", "Title (HD) (En, Unknown)", "Title (HD)"],
    [
      "retroarch",
      "Pokemon - Gold Version (USA, Europe) (SGB Enhanced) (GB Compatible).gbc",
      "Pokemon - Gold Version",
    ],
  ])(
    "cleans only the initial %s picker query",
    async (emulatorId, display, expected) => {
      const container = document.createElement("div");
      const root = createRoot(container);
      const asked: string[] = [];
      vi.stubGlobal("fetch", async (url: RequestInfo | URL) => {
        asked.push(new URL(String(url)).searchParams.get("query")!);
        return Response.json({ games: [] });
      });
      try {
        await act(() =>
          root.render(
            <EmulatorGamePicker
              emulatorId={emulatorId}
              platformLabel="Console"
              contentDisplay={display}
              initialQuery={display}
              variant="dialog"
              busy={false}
              onSelect={vi.fn()}
              onSelectCustom={vi.fn()}
            />,
          ),
        );
        const input = container.querySelector("input")!;
        expect(input.value).toBe(expected);
        expect(container.textContent).toContain(display);
        expect(asked).toEqual([]);
        const manual = "My title (USA)";
        await act(() => {
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )!.set!.call(input, manual);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => {
          container
            .querySelector("form")!
            .dispatchEvent(
              new Event("submit", { bubbles: true, cancelable: true }),
            );
        });
        expect(asked).toEqual([manual]);
      } finally {
        await act(() => root.unmount());
      }
    },
  );

  it("starts on Wii, repeats a submitted search on GameCube and can broaden it", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const queries: Array<[string | null, string | null]> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const params = new URL(String(input)).searchParams;
      const platform = params.get("platform");
      queries.push([params.get("query"), platform]);
      return Response.json({ games: [], platform });
    });
    try {
      await act(() =>
        root.render(
          <EmulatorPickerCard
            observation={{
              kind: "content",
              key: "dolphin:title_id:rmce01",
              emulatorId: "dolphin",
              label: "Dolphin",
              hostExeName: "Dolphin.exe",
              contentKind: "title_id",
              contentValue: "rmce01",
              display: "Mario Kart Wii",
              trust: "recognized",
              shareable: true,
              state: "ambiguous",
              candidates: [
                {
                  id: 1,
                  igdbId: 1,
                  name: "First guess",
                  source: "igdb",
                  coverUrl: "",
                },
              ],
              detectedAt: new Date().toISOString(),
            }}
          />,
        ),
      );
      const dropdown = container.querySelector("select")!;
      expect(dropdown.value).toBe("wii");
      expect(container.textContent).toContain("First guess");
      expect(queries).toEqual([]);
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('button[type="submit"]')!
          .click(),
      );
      expect(container.textContent).not.toContain("First guess");
      await act(async () => {
        dropdown.value = "gamecube";
        dropdown.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await act(async () =>
        [...container.querySelectorAll("button")]
          .find((button) => button.textContent === "Search all platforms")!
          .click(),
      );
      expect(dropdown.value).toBe("");
      expect(queries).toEqual([
        ["Mario Kart Wii", "wii"],
        ["Mario Kart Wii", "gamecube"],
        ["Mario Kart Wii", null],
      ]);
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  });

  it("filters the RetroArch menu by shorthand without submitting the player's playlist label", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const mock = vi.fn(async () =>
      Response.json({ games: [], platform: "snes" }),
    );
    vi.stubGlobal("fetch", mock);
    try {
      await act(() =>
        root.render(
          <EmulatorGamePicker
            emulatorId="retroarch"
            platformLabel="Mega Drive"
            contentDisplay="Aladdin"
            initialQuery="My favourite"
            initialPlatform="md"
            variant="dialog"
            busy={false}
            onSelect={vi.fn()}
            onSelectCustom={vi.fn()}
          />,
        ),
      );
      const trigger = container.querySelector<HTMLButtonElement>(
        '[aria-haspopup="dialog"]',
      )!;
      await act(() => trigger.click());
      const input = document.querySelector<HTMLInputElement>(
        '[aria-label="Search platforms"]',
      )!;
      await act(() => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(input, "SNES");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(
        document.querySelectorAll("[data-context-menu-item]"),
      ).toHaveLength(1);
      await act(() => {
        input.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Enter",
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      expect(trigger.textContent).toContain("Super Nintendo");
      expect(mock).not.toHaveBeenCalled();
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('button[type="submit"]')!
          .click(),
      );
      expect(mock).toHaveBeenCalledWith(
        expect.stringContaining("platform=snes"),
        expect.anything(),
      );
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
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

      const customSelectButton = [...container.querySelectorAll("button")].find(
        (button) =>
          button.getAttribute("aria-label")?.includes("Local Only Prototype"),
      );
      expect(customSelectButton).toBeTruthy();
      expect(customSelectButton?.textContent).toContain("Select this game");
    } finally {
      await act(() => root.unmount());
      container.remove();
    }
  });

  async function renderCard(observation: EmulatorObservation) {
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(() =>
      root.render(<EmulatorPickerCard observation={observation} />),
    );
    const buttons = [...container.querySelectorAll("button")].map((button) =>
      (button.getAttribute("aria-label") ?? button.textContent ?? "").trim(),
    );
    const text = container.textContent ?? "";
    const placeholder = container.querySelector("input")?.placeholder;
    await act(() => root.unmount());
    return { text, buttons, placeholder };
  }

  it.each([
    [[40, 40], null, "Now tracking Kirby"],
    [[61, 59], "1m", "Kirby added to History"],
    [[90, 61], "2m", "Kirby added to History"],
  ])(
    "says what it saved of plays of %j seconds",
    async (plays, saved, title) => {
      const at = (seconds: number) =>
        new Date(1_700_000_000_000 + seconds * 1000).toISOString();
      const observation: EmulatorObservation = {
        kind: "content",
        key: "snes9x:rom:kirby",
        emulatorId: "snes9x",
        label: "Snes9x",
        hostExeName: "snes9x.exe",
        contentKind: "rom",
        contentValue: "kirby",
        display: "Kirby.sfc",
        trust: "recognized",
        shareable: false,
        state: "ambiguous",
        candidates: [
          { id: 5, igdbId: 5, name: "Kirby", coverUrl: "", source: "igdb" },
        ],
        detectedAt: at(0),
        endedAt: at(1000),
        trackedSeconds: plays[0] + plays[1],
        earlierPlays: plays.map((seconds, index) => ({
          startedAt: at(index * 500),
          endedAt: at(index * 500 + seconds),
          seconds,
        })),
      };
      useAppStore.setState({ emulatorObservations: [observation] });
      const container = document.createElement("div");
      const root = createRoot(container);
      await act(() =>
        root.render(<EmulatorPickerCard observation={observation} />),
      );
      expect(container.textContent?.includes("waiting to be saved")).toBe(
        saved !== null,
      );
      await act(async () =>
        [...container.querySelectorAll("button")]
          .find((button) =>
            button.getAttribute("aria-label")?.includes("as Kirby"),
          )!
          .click(),
      );
      const [toast] = useAppStore.getState().toasts;
      expect(toast.title).toBe(title);
      expect(toast.detail).toBe(
        saved
          ? `Saved ${saved} of playtime.`
          : "Kirby.sfc is now linked on this PC.",
      );
      await act(() => root.unmount());
    },
  );

  it("names a choice by its own year and console, never by the file's", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const root: Root = createRoot(container);
    const aladdin = {
      name: "Aladdin",
      coverUrl: "",
      source: "igdb",
    } as const;
    const suggested: Game[] = [
      {
        ...aladdin,
        id: 1,
        igdbId: 1,
        releaseYear: 1993,
        platforms: ["Super Nintendo", "Game Boy Advance"],
      },
      { ...aladdin, id: 2, igdbId: 2, releaseYear: 1993 },
      { ...aladdin, id: 3, igdbId: 3 },
    ];
    const names = (emulatorId: string, share: boolean) => {
      act(() =>
        root.render(
          <EmulatorGamePicker
            emulatorId={emulatorId}
            platformLabel="Mega Drive"
            contentDisplay="Aladdin.md"
            initialQuery="Aladdin"
            suggested={suggested}
            variant="dialog"
            busy={false}
            onSelect={vi.fn()}
            onSelectAndShare={share ? vi.fn() : undefined}
            onSelectCustom={vi.fn()}
          />,
        ),
      );
      return [...container.querySelectorAll("button")]
        .map((button) => button.getAttribute("aria-label") ?? "")
        .filter((label) => label.includes("Aladdin.md"));
    };
    try {
      expect(names("retroarch", false)).toEqual([
        "Track Aladdin.md as Aladdin (1993 · Super Nintendo, Game Boy Advance)",
        "Track Aladdin.md as Aladdin (1993)",
        "Track Aladdin.md as Aladdin",
      ]);
      expect(container.textContent).not.toContain("Mega Drive");
      expect(names("retroarch", true)[0]).toBe(
        "Add Aladdin.md as Aladdin (1993 · Super Nintendo, Game Boy Advance) and share the match",
      );
      // An emulator of one console is searched for that console only.
      expect(names("pcsx2", false)[2]).toBe(
        "Track Aladdin.md as Aladdin (Mega Drive)",
      );
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("shows the console, and keeps the plain choice without a way to share", async () => {
    const observation: EmulatorObservation = {
      kind: "content",
      key: "retroarch:rom:snes|aladdin (usa)",
      emulatorId: "retroarch",
      label: "RetroArch",
      hostExeName: "retroarch.exe",
      contentKind: "rom",
      contentValue: "snes|aladdin (usa)",
      display: "Aladdin (USA)",
      trust: "recognized",
      shareable: true,
      state: "ambiguous",
      candidates: [
        {
          id: 777,
          igdbId: 1070,
          name: "Aladdin",
          coverUrl: "",
          source: "igdb",
        },
      ],
      detectedAt: new Date().toISOString(),
    };
    useAppStore.setState({
      installUuid: "00000000-0000-4000-8000-000000000001",
    });
    const online = await renderCard(observation);
    expect(online.text).toContain("Super Nintendo");
    expect(online.buttons).toContain("Platform, Super Nintendo");
    expect(online.placeholder).toBe("Search games by title or IGDB ID");
    expect(online.buttons).toContain(
      "Add Aladdin (USA) as Aladdin and share the match",
    );

    useAppStore.setState({
      backendHealth: {
        status: "offline",
        checkedAt: new Date().toISOString(),
        detail: null,
      },
    });
    const offline = await renderCard(observation);
    expect(offline.buttons).toContain("Track Aladdin (USA) as Aladdin");
    expect(offline.text).not.toContain("Add & Share");
  });

  it("asks about a forgotten game on its page only once it runs again", async () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    const processes: object[] = [retroArch];
    setUp(processes, () => null);
    await scanProcessesNow();
    processes.length = 0;
    await scanProcessesNow();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(() => root.render(<EmulatorView emulatorId="retroarch" />));
    const asks = () => container.textContent?.includes("New game detected");
    const press = (name: string) =>
      act(async () =>
        [...document.querySelectorAll("button")]
          .find((button) =>
            (
              button.getAttribute("aria-label") ??
              button.textContent ??
              ""
            ).includes(name),
          )!
          .click(),
      );
    await press("Forget");
    await press("Forget game");
    await act(() => scanProcessesNow());
    expect(useAppStore.getState().emulatorMappings.size).toBe(0);
    expect(asks()).toBe(false);

    processes.push(retroArch);
    await act(() => scanProcessesNow());
    expect(useAppStore.getState().emulatorMappings.size).toBe(0);
    expect(asks()).toBe(true);
    expect(container.textContent).toContain("Best guesses from the database");
    await act(() => root.unmount());
    container.remove();
  });

  it("says where to turn the history on when no game is recognized", async () => {
    const notice = (emulatorId: string): EmulatorObservation => ({
      kind: "host-notice",
      key: `${emulatorId}:host:a.exe`,
      emulatorId,
      label: emulatorId,
      hostExeName: "a.exe",
      reason: "no-signal",
      detectedAt: new Date().toISOString(),
    });
    const hint = "Settings > Playlists > History";
    expect((await renderCard(notice("retroarch"))).text).toContain(hint);
    expect((await renderCard(notice("dolphin"))).text).not.toContain(hint);
  });
});
