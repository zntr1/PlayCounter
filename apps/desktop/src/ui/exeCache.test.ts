import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { createExeCache } from "./exeCache";
import { loadExeDetails, peekExeDetails } from "./exeDetails";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("executable reads", () => {
  it("shares pending reads case-insensitively and releases promises after settlement", async () => {
    vi.mocked(invoke).mockResolvedValue({ productName: "Test" });
    const first = loadExeDetails("C:/A.exe");
    expect(loadExeDetails("c:/a.EXE")).toBe(first);
    expect(peekExeDetails("C:/A.exe")).toBeNull();
    await first;
    expect(peekExeDetails("c:/a.exe")).toEqual({ productName: "Test" });
    const hit = loadExeDetails("C:/A.exe");
    expect(hit).not.toBe(first);
    await hit;
    expect(invoke).toHaveBeenCalledOnce();
    for (let i = 0; i < 2048; i++) await loadExeDetails(`C:/${i}.exe`);
    expect(peekExeDetails("C:/A.exe")).toBeNull();
    await loadExeDetails("C:/A.exe");
    expect(invoke).toHaveBeenCalledTimes(2050);
  });

  it("bounds native reads, retries overflow and caches null until eviction", async () => {
    const read = vi
      .fn(async (path: string) => path)
      .mockRejectedValueOnce(new Error("missing"));
    const cache = createExeCache(read, 2, 1024, (value) => value.length);
    const a = cache.load("a");
    const b = cache.load("b");
    const c = cache.load("c");
    expect(cache.load("A")).toBe(a);
    expect(await Promise.all([a, b, c])).toEqual([null, "b", null]);
    expect(await cache.load("a")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    expect(await cache.load("c")).toBe("c");
    expect(cache.peek("b")).toBeNull();
    expect(await cache.load("b")).toBe("b");
    expect(await cache.load("a")).toBe("a");
  });

  it("limits retained icon data, skipping oversize values without flushing hot hits", async () => {
    const read = vi.fn(async (key: string) =>
      key.repeat(key === "x" ? 100 : 9),
    );
    const cache = createExeCache(read, 512, 40, (value) => value.length);
    for (const key of ["a", "b", "a", "c", "x", "a"]) await cache.load(key);
    expect(read).toHaveBeenCalledTimes(4);
    expect(cache.peek("x")).toBeNull();
    expect(cache.peek("b")).toBeNull();
    expect(cache.peek("a")).toBe("a".repeat(9));
  });
});
