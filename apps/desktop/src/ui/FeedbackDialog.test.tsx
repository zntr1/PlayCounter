// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock, getVersionMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  getVersionMock: vi.fn(async () => "1.8.2"),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: getVersionMock,
}));

import { startFeedbackReplies } from "../feedbackReplies";
import { useAppStore } from "../store";
import { FeedbackDialog } from "./FeedbackDialog";

const installUuid = "22222222-2222-4222-8222-222222222222";
const apiEndpoint = "https://api.playcounter.test";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  invokeMock.mockReset();
  getVersionMock.mockReset();
  getVersionMock.mockResolvedValue("1.8.2");
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({
    installUuid,
    backendHealth: {
      status: "online",
      checkedAt: new Date().toISOString(),
      detail: null,
    },
    settings: { ...useAppStore.getState().settings, apiEndpoint },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function submitFeedback(message: string) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 42 }),
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const onClose = vi.fn();

  await act(async () => {
    root.render(<FeedbackDialog onClose={onClose} />);
  });

  const textarea = document.querySelector("textarea")!;
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )!.set!;
  await act(async () => {
    setValue.call(textarea, message);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });

  const form = document.querySelector("#feedback-form")!;
  await act(async () => {
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });

  return { fetchMock, onClose };
}

describe("FeedbackDialog", () => {
  it("attaches -standalone to appVersion for direct installs", async () => {
    invokeMock.mockResolvedValue("direct");
    const { fetchMock, onClose } = await submitFeedback("Found a bug");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.appVersion).toBe("1.8.2-standalone");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("has the app ask for the answer once the feedback was sent", async () => {
    invokeMock.mockResolvedValue("direct");
    const nothingWaits = vi.fn(async () =>
      Response.json({ items: [], hasMore: false, waiting: false }),
    );
    vi.stubGlobal("fetch", nothingWaits);
    const stop = startFeedbackReplies();
    try {
      await vi.waitFor(() => expect(nothingWaits).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      const { fetchMock } = await submitFeedback("How do I do this?");
      expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        `${apiEndpoint}/api/feedback`,
        `${apiEndpoint}/api/feedback/replies`,
      ]);
    } finally {
      stop();
    }
  });

  it("attaches -steam to appVersion for Steam installs", async () => {
    invokeMock.mockResolvedValue("steam");
    const { fetchMock, onClose } = await submitFeedback("Steam issue");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.appVersion).toBe("1.8.2-steam");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
