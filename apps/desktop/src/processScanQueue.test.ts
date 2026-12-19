import { afterEach, expect, it, vi } from "vitest";
import { ProcessScanQueue } from "./processScanQueue";

afterEach(() => vi.useRealTimers());

it("skips busy polling ticks without keeping startup or explicit waiters pending", async () => {
  vi.useFakeTimers();
  const run = vi.fn(async (_reason: string) => {
    await new Promise((resolve) => setTimeout(resolve, 8_000));
  });
  const scans = new ProcessScanQueue(run);
  const started = vi.fn();
  const updated = vi.fn();
  void scans.request("startup").then(started);
  const timer = setInterval(() => {
    void scans.request("polling");
  }, 5_000);
  await vi.advanceTimersByTimeAsync(8_000);
  expect(started).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(2_000);
  void scans.request("manual").then(updated);
  void scans.request("after game changed");
  await vi.advanceTimersByTimeAsync(9_000);
  expect(run).toHaveBeenCalledTimes(3);
  void scans.request("after file linked");
  await vi.advanceTimersByTimeAsync(7_000);
  expect(updated).toHaveBeenCalledOnce();
  expect(run).toHaveBeenCalledTimes(4);
  clearInterval(timer);
  await vi.runAllTimersAsync();
});

it("gives account updates a turn before the next requested scan", async () => {
  vi.useFakeTimers();
  const sequence: string[] = [];
  const scans = new ProcessScanQueue(async (reason) => {
    sequence.push(reason);
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  void scans.request("manual");
  void scans.request("after edit");
  void scans.whenIdle().then(() => sequence.push("load"));
  await vi.runAllTimersAsync();
  expect(sequence).toEqual(["manual", "load", "after edit"]);
});
