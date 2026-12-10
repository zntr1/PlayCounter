// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import { NotificationBell } from "./NotificationBell";

/* The bell opens Notifications as a small dialog: the keyboard goes in,
   and Esc or X bring it back to the bell. */

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  useAppStore.setState(useAppStore.getInitialState(), true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<NotificationBell />));
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const bell = () =>
  container.querySelector<HTMLButtonElement>(
    '[aria-label="Open notifications"]',
  )!;
const panel = () => container.querySelector<HTMLElement>('[role="dialog"]');

it("says it opens a dialog, opens a labelled one and puts the focus in it", async () => {
  expect(bell().getAttribute("aria-haspopup")).toBe("dialog");
  expect(bell().getAttribute("aria-expanded")).toBe("false");
  bell().focus();
  await act(async () => bell().click());

  expect(bell().getAttribute("aria-expanded")).toBe("true");
  expect(bell().getAttribute("aria-controls")).toBe(panel()!.id);
  expect(
    document.getElementById(panel()!.getAttribute("aria-labelledby") ?? "")
      ?.textContent,
  ).toBe("Notifications");
  expect(panel()!.contains(document.activeElement)).toBe(true);
});

it("gives the focus back to the bell when Esc or X closes it", async () => {
  bell().focus();
  await act(async () => bell().click());
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(bell());

  await act(async () => bell().click());
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Close notifications"]')!
      .click(),
  );
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(bell());
});
