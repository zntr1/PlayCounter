// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore, useRuntimeLog } from "../../store";
import { DevToolsView } from "./DevToolsView";

vi.mock("../../tracker");
vi.mock("../../platform", () => ({ currentPlatform: () => "windows" }));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useRuntimeLog.setState({ entries: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("lists the runtime log's lines, newest first, as they are written", async () => {
  await act(() => root.render(<DevToolsView />));
  expect(container.textContent).toContain("No runtime events recorded.");

  await act(() => {
    useAppStore
      .getState()
      .addRuntimeLogEntry("process scan found 212 programs");
    useAppStore.getState().addRuntimeLogEntry("session started Hades");
  });

  const text = container.textContent ?? "";
  expect(text).not.toContain("No runtime events recorded.");
  expect(text.indexOf("session started Hades")).toBeGreaterThan(-1);
  expect(text.indexOf("session started Hades")).toBeLessThan(
    text.indexOf("process scan found 212 programs"),
  );
});
