import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestJson } from "../requestJson";
import { preloadImage } from "./consolePreload";
import { clearConsoleLogos, loadConsoleLogos } from "./consoleLogos";

vi.mock("../requestJson", () => ({ requestJson: vi.fn() }));
vi.mock("./consolePreload", () => ({ preloadImage: vi.fn() }));
vi.mock("../store", () => ({
  useAppStore: {
    getState: () => ({ settings: { apiEndpoint: "http://api.test" } }),
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  clearConsoleLogos();
});

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("console logo cache", () => {
  it("shares pending lookups and ignores old responses after reset", async () => {
    let finish!: (body: unknown) => void;
    vi.mocked(requestJson)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      )
      .mockResolvedValueOnce({ logos: [{ igdbId: 1, url: "current" }] });
    loadConsoleLogos([1]);
    loadConsoleLogos([1]);
    expect(requestJson).toHaveBeenCalledOnce();
    const signal = vi.mocked(requestJson).mock.calls[0][1]?.signal;
    clearConsoleLogos();
    expect(signal?.aborted).toBe(true);
    loadConsoleLogos([1]);
    await settle();
    finish({ logos: [{ igdbId: 1, url: "stale" }] });
    await settle();
    loadConsoleLogos([1]);
    expect(requestJson).toHaveBeenCalledTimes(2);
    expect(preloadImage).toHaveBeenCalledExactlyOnceWith("current");
  });

  it("bounds requests while scrolling one game at a time", async () => {
    vi.mocked(requestJson).mockResolvedValue({ logos: [] });
    for (let id = 1; id <= 500; id++) loadConsoleLogos([id]);
    expect(requestJson).toHaveBeenCalledTimes(32);
    await settle();
    loadConsoleLogos([500]);
    expect(requestJson).toHaveBeenCalledTimes(33);
    await settle();
  });

  it("caps pending lookups and evicts old misses after sustained browsing", async () => {
    vi.mocked(requestJson).mockResolvedValue({ logos: [] });
    for (let i = 0; i < 50; i++)
      loadConsoleLogos(Array.from({ length: 12 }, (_, j) => i * 12 + j + 1));
    expect(requestJson).toHaveBeenCalledTimes(32);
    await settle();
    vi.mocked(requestJson).mockClear();
    for (let i = 1; i <= 1025; i++) {
      vi.mocked(requestJson).mockResolvedValueOnce({
        logos: [{ igdbId: i, url: null }],
      });
      loadConsoleLogos([i]);
      await settle();
    }
    expect(requestJson).toHaveBeenCalledTimes(1025);
    loadConsoleLogos([1025, 1]);
    expect(vi.mocked(requestJson).mock.calls.at(-1)?.[0]).toBe(
      "http://api.test/api/games/logos?igdbIds=1",
    );
    await settle();
  });
});
