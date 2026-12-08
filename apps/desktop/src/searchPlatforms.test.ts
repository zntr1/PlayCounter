// @vitest-environment happy-dom
import {
  prioritizePcSearchResults,
  type CommunityMetadataCandidate,
} from "@playcounter/shared";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { formatSearchPlatforms, shortPlatformLabel } from "./searchPlatforms";
import { CommunitySuggestionForm } from "./ui/views/CommunitySuggestionForm";

describe("prioritizePcSearchResults", () => {
  it("moves the Windows PC entry above same-title handheld/mobile builds", () => {
    const results = [
      {
        igdbId: 243021,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        releaseYear: 2005,
        platforms: ["Legacy Mobile Device"],
      },
      {
        igdbId: 243020,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        releaseYear: 2005,
        platforms: ["N-Gage"],
      },
      {
        igdbId: 194234,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        releaseYear: 2005,
        platforms: ["Nintendo DS"],
      },
      {
        igdbId: 911,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        releaseYear: 2005,
        platforms: [
          "Xbox",
          "PC (Microsoft Windows)",
          "PlayStation 2",
          "Nintendo GameCube",
        ],
      },
      {
        igdbId: 100004,
        name: "Tom Clancy's Splinter Cell: Chaos Theory HD",
        releaseYear: 2011,
        platforms: ["PlayStation 3"],
      },
    ];

    expect(prioritizePcSearchResults(results).map((r) => r.igdbId)).toEqual([
      911, 243021, 243020, 194234, 100004,
    ]);
  });

  it("matches normalized titles across year differences and smart quotes", () => {
    const results = [
      {
        id: 1,
        name: "Tom Clancy’s  Splinter Cell: Chaos Theory",
        releaseYear: 2005,
        platforms: ["Nintendo DS"],
      },
      {
        id: 2,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        releaseYear: 2006,
        platforms: ["PC (Microsoft Windows)"],
      },
    ];

    expect(prioritizePcSearchResults(results).map((r) => r.id)).toEqual([2, 1]);
  });

  it("keeps interleaved unrelated games in their original slots", () => {
    const results = [
      { id: 1, name: "Chaos Theory", platforms: ["Nintendo DS"] },
      { id: 2, name: "Chaos Theory HD", platforms: ["PlayStation 3"] },
      { id: 3, name: "Chaos Theory", platforms: ["PC (Microsoft Windows)"] },
    ];

    expect(prioritizePcSearchResults(results).map((r) => r.id)).toEqual([
      3, 2, 1,
    ]);
  });

  it("preserves order when platforms are absent or multiple PC entries exist", () => {
    const withoutPlatforms = [
      { id: 1, name: "DOOM" },
      { id: 2, name: "DOOM" },
    ];
    expect(prioritizePcSearchResults(withoutPlatforms)).toEqual(
      withoutPlatforms,
    );

    const multiplePc = [
      { id: 10, name: "DOOM", platforms: ["PC (Microsoft Windows)"] },
      { id: 20, name: "DOOM", platforms: ["Game Boy Advance"] },
      { id: 30, name: "DOOM", platforms: ["PC (Microsoft Windows)", "PS4"] },
    ];
    expect(prioritizePcSearchResults(multiplePc).map((r) => r.id)).toEqual([
      10, 30, 20,
    ]);
  });
});

describe("formatSearchPlatforms", () => {
  it("puts PC first, shortens names, collapses overflow and keeps full tooltip", () => {
    const formatted = formatSearchPlatforms([
      "Xbox",
      "PC (Microsoft Windows)",
      "PlayStation 2",
      "Nintendo GameCube",
    ]);
    expect(formatted).toEqual({
      summary: "PC, Xbox, +2",
      tooltip: "PC (Microsoft Windows), Xbox, PlayStation 2, Nintendo GameCube",
      hasPc: true,
    });

    const wide = formatSearchPlatforms(
      ["Xbox", "PC (Microsoft Windows)", "PlayStation 2", "Nintendo GameCube"],
      3,
    );
    expect(wide?.summary).toBe("PC, Xbox, PS2, +1");
  });

  it("formats single handheld/mobile platforms cleanly", () => {
    expect(formatSearchPlatforms(["Nintendo DS"])).toEqual({
      summary: "DS",
      tooltip: "Nintendo DS",
      hasPc: false,
    });
    expect(formatSearchPlatforms(["Legacy Mobile Device"])).toEqual({
      summary: "Mobile",
      tooltip: "Legacy Mobile Device",
      hasPc: false,
    });
    expect(formatSearchPlatforms(["N-Gage"])).toEqual({
      summary: "N-Gage",
      tooltip: "N-Gage",
      hasPc: false,
    });
    expect(shortPlatformLabel("Unknown Console")).toBe("Unknown Console");
  });

  it("returns null when platforms are absent or empty", () => {
    expect(formatSearchPlatforms(undefined)).toBeNull();
    expect(formatSearchPlatforms([])).toBeNull();
    expect(formatSearchPlatforms(["  "])).toBeNull();
  });

  it("localizes generic platform terms and list separators by locale", () => {
    const de = formatSearchPlatforms(
      ["Legacy Mobile Device", "Web browser"],
      2,
      {
        locale: "de",
        translateTerm: (term) => (term === "Mobile" ? "Handy" : "Web"),
      },
    );
    expect(de).toEqual({
      summary: "Handy, Web",
      tooltip: "Legacy Mobile Device, Web browser",
      hasPc: false,
    });

    const zh = formatSearchPlatforms(
      [
        "Xbox",
        "PC (Microsoft Windows)",
        "PlayStation 2",
        "Legacy Mobile Device",
      ],
      2,
      {
        locale: "zh-CN",
        translateTerm: (term) => (term === "Mobile" ? "手机" : "网页"),
      },
    );
    expect(zh?.summary).toBe("PC、Xbox、+2");

    const zhMobile = formatSearchPlatforms(["Legacy Mobile Device"], 2, {
      locale: "zh-CN",
      translateTerm: (term) => (term === "Mobile" ? "手机" : "网页"),
    });
    expect(zhMobile?.summary).toBe("手机");
  });
});

describe("CommunitySuggestionForm platform labels", () => {
  it("shows shortened platforms with the full IGDB list in the tooltip", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const candidates: CommunityMetadataCandidate[] = [
      {
        igdbId: 911,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        coverUrl: "https://images.example/911.jpg",
        releaseYear: 2005,
        platforms: [
          "Xbox",
          "PC (Microsoft Windows)",
          "PlayStation 2",
          "Nintendo GameCube",
        ],
      },
      {
        igdbId: 194234,
        name: "Tom Clancy's Splinter Cell: Chaos Theory",
        coverUrl: "https://images.example/194234.jpg",
        releaseYear: 2005,
        platforms: ["Nintendo DS"],
      },
    ];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(() =>
      root.render(
        createElement(CommunitySuggestionForm, {
          candidates,
          exeName: "splintercell3.exe",
          message: "",
          search: "Splinter Cell Chaos Theory",
          selection: null,
          state: "idle",
          onApplyCandidate: vi.fn(),
          onCancel: vi.fn(),
          onSearch: vi.fn(),
          onSearchChange: vi.fn(),
          onSubmit: vi.fn(),
        }),
      ),
    );

    const pcLabel = document.body.querySelector(
      '[title="PC (Microsoft Windows), Xbox, PlayStation 2, Nintendo GameCube"]',
    );
    const dsLabel = document.body.querySelector('[title="Nintendo DS"]');
    expect(pcLabel?.textContent).toBe("PC, Xbox, +2");
    expect(dsLabel?.textContent).toBe("DS");

    await act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });
});
