// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { appLocale } from "../i18n";
import { useAppStore } from "../store";
import { App } from "./App";
import { useLibrarySources } from "./librarySources";

const page = vi.hoisted(() => ({ draws: 0 }));

vi.mock("../tracker");
vi.mock("../platform", () => ({ currentPlatform: () => "windows" }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.1.18" }));
vi.mock("@tauri-apps/plugin-autostart", () => ({
  isEnabled: async () => true,
  enable: async () => {},
  disable: async () => {},
}));
vi.mock("./tour/TourUI", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./tour/TourUI")>()),
  WelcomePrompt: () => null,
  TourOverlay: () => null,
}));
// The open page, counting how often the shell draws it.
vi.mock("./views/SettingsView", () => ({
  SettingsView: () => {
    page.draws += 1;
    return <div data-open-page="settings" />;
  },
}));

const FIRST_CHECK = "2026-12-06T14:31:05.000Z";
const NEXT_CHECK = "2026-12-06T14:32:05.000Z";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "elementFromPoint").mockReturnValue(null);
  localStorage.clear();
  page.draws = 0;
  useAppStore.setState(useAppStore.getInitialState(), true);
  useLibrarySources.setState(useLibrarySources.getInitialState(), true);
  useAppStore.setState({
    activeView: "settings",
    lastSeenReleaseNotesVersion: "1.1.18",
    backendHealth: { status: "online", checkedAt: FIRST_CHECK, detail: "ok" },
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Everything the shell starts by itself after its first draw is through. */
async function renderSettled() {
  await act(() => root.render(<App />));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString(appLocale());

/** The status row at the foot of the sidebar: its tooltip names the server. */
function statusTooltip() {
  const endpoint = useAppStore.getState().settings.apiEndpoint;
  return [...container.querySelectorAll("[title]")]
    .map((element) => element.getAttribute("title") ?? "")
    .find((title) => title.includes(endpoint));
}

it("shows the newest health check in the status row", async () => {
  await renderSettled();
  expect(statusTooltip()).toContain(clock(FIRST_CHECK));
  expect(container.textContent).toContain("Online");

  await act(() =>
    useAppStore.getState().setBackendHealth({
      status: "online",
      checkedAt: NEXT_CHECK,
      detail: "ok",
    }),
  );
  expect(statusTooltip()).toContain(clock(NEXT_CHECK));
  expect(statusTooltip()).not.toContain(clock(FIRST_CHECK));

  await act(() =>
    useAppStore.getState().setBackendHealth({
      status: "offline",
      checkedAt: NEXT_CHECK,
      detail: "Offline",
    }),
  );
  expect(container.textContent).toContain("Offline");
});

it("does not draw the open page again for a health check that only has a new time", async () => {
  await renderSettled();
  expect(container.querySelector('[data-open-page="settings"]')).not.toBeNull();
  const before = page.draws;

  await act(() =>
    useAppStore.getState().setBackendHealth({
      status: "online",
      checkedAt: NEXT_CHECK,
      detail: "ok",
    }),
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

  expect(statusTooltip()).toContain(clock(NEXT_CHECK));
  expect(page.draws).toBe(before);
});
