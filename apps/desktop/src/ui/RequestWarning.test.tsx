// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rateLimitedFetch } from "../rateLimitedFetch";
import { RequestWarning } from "./RequestWarning";

let root: Root;
let container: HTMLDivElement;
let endpoint: string;
let sequence = 0;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  endpoint = `https://notice-${sequence++}.example`;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("explains the pause, counts down silently, and disappears without sending requests", async () => {
  await act(() =>
    root.render(
      createElement(RequestWarning, {
        apiEndpoint: endpoint,
        runtimeError: null,
      }),
    ),
  );
  expect(container.textContent).toBe("");
  expect(vi.getTimerCount()).toBe(0);
  fetchMock.mockResolvedValue(
    new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
  );
  await act(async () => {
    await rateLimitedFetch(`${endpoint}/api/match-processes`);
  });
  expect(container.textContent).toContain("PlayCounter is busy right now");
  expect(container.textContent).toContain(
    "Automatic lookups will retry on their own",
  );
  expect(container.textContent).toContain("you can try other actions again");
  expect(container.textContent).not.toContain("429");
  const timer = container.querySelector('[role="timer"]')!;
  expect(timer.textContent).toBe("20s");
  expect(timer.getAttribute("aria-live")).toBe("off");
  expect(container.querySelector('[role="status"]')?.contains(timer)).toBe(
    false,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
  expect(timer.textContent).toBe("19s");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(19_000);
  });
  expect(container.textContent).toBe("");
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("preserves other runtime warnings and follows the selected backend", async () => {
  fetchMock.mockResolvedValue(
    new Response(null, { status: 429, headers: { "Retry-After": "70" } }),
  );
  await rateLimitedFetch(endpoint);
  await act(() =>
    root.render(
      createElement(RequestWarning, {
        apiEndpoint: endpoint,
        runtimeError: "Process scanning stopped",
      }),
    ),
  );
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("1m 10s");
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Process scanning stopped",
  );
  await act(() =>
    root.render(
      createElement(RequestWarning, {
        apiEndpoint: `${endpoint}.other`,
        runtimeError: "Process scanning stopped",
      }),
    ),
  );
  expect(container.querySelector('[role="timer"]')).toBeNull();
  expect(container.textContent).toBe("Process scanning stopped");
  expect(vi.getTimerCount()).toBe(0);
});

it("updates an existing pause when a later in-flight response extends it", async () => {
  fetchMock
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
    )
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "40" } }),
    );
  await rateLimitedFetch(endpoint);
  await act(() =>
    root.render(
      createElement(RequestWarning, {
        apiEndpoint: endpoint,
        runtimeError: null,
      }),
    ),
  );
  await act(async () => {
    await rateLimitedFetch(`${endpoint}/health`, undefined, "endpoint");
  });
  expect(container.querySelectorAll('[role="timer"]')).toHaveLength(1);
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("40s");
  await act(() => root.unmount());
  expect(vi.getTimerCount()).toBe(0);
  root = createRoot(container);
});

const closeButton = () =>
  container.querySelector<HTMLButtonElement>('button[aria-label="Close"]');

it("closes the pause notice for the rest of this pause and shows the next pause again", async () => {
  fetchMock.mockResolvedValue(
    new Response(null, { status: 429, headers: { "Retry-After": "20" } }),
  );
  await rateLimitedFetch(endpoint);
  await act(() =>
    root.render(
      createElement(RequestWarning, { apiEndpoint: endpoint, runtimeError: null }),
    ),
  );
  expect(container.textContent).toContain("PlayCounter is busy right now");

  await act(() => closeButton()!.click());
  expect(container.textContent).toBe("");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5_000);
  });
  expect(container.textContent).toBe("");

  await act(async () => {
    await vi.advanceTimersByTimeAsync(15_000);
  });
  await act(async () => {
    await rateLimitedFetch(endpoint);
  });
  expect(container.textContent).toContain("PlayCounter is busy right now");
  expect(container.querySelector('[role="timer"]')?.textContent).toBe("20s");
});

it("closes an error until a different one comes or the same one comes back", async () => {
  const show = (runtimeError: string | null) =>
    act(() =>
      root.render(
        createElement(RequestWarning, { apiEndpoint: endpoint, runtimeError }),
      ),
    );
  await show("Process scan failed: access denied");
  await act(() => closeButton()!.click());
  expect(container.textContent).toBe("");

  // The scan fails again with the same message: still the same error.
  await show("Process scan failed: access denied");
  expect(container.textContent).toBe("");

  await show("Match API failed: Failed to fetch");
  expect(container.textContent).toBe("Match API failed: Failed to fetch");
  await act(() => closeButton()!.click());
  expect(container.textContent).toBe("");

  // The error went away; when it happens again it is a new error.
  await show(null);
  await show("Match API failed: Failed to fetch");
  expect(container.textContent).toBe("Match API failed: Failed to fetch");
});

it("never offers to close an error that is not closable", async () => {
  await act(() =>
    root.render(
      createElement(RequestWarning, {
        apiEndpoint: endpoint,
        runtimeError: "PlayCounter can't read its saved data.",
        runtimeErrorClosable: false,
      }),
    ),
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "PlayCounter can't read its saved data.",
  );
  expect(closeButton()).toBeNull();
});
