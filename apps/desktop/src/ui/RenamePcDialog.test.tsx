// @vitest-environment happy-dom
// docs/session-pc-plan.md, rule 15: one field, filled with the name shown now.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
  convertFileSrc: (value: string) => value,
}));

import { pcLabel } from "@playcounter/core/pcNames";
import { useAppStore } from "../store";
import { RenamePcDialog } from "./RenamePcDialog";

const PC = "DESKTOP-7F3K2";
const onClose = vi.fn();
let root: Root;
let container: HTMLElement;

const input = () => document.querySelector<HTMLInputElement>("input")!;
const click = (label: string) =>
  act(async () =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === label)!
      .click(),
  );
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
const open = () =>
  act(async () =>
    root.render(<RenamePcDialog computerName={PC} onClose={onClose} />),
  );
const label = () => pcLabel(PC, useAppStore.getState().pcNames);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onClose.mockReset();
  useAppStore.setState({ pcNames: {} });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("starts with the computer's name, and saves the one typed", async () => {
  await open();
  expect(document.body.textContent).toContain(`Rename ${PC}`);
  expect(input().value).toBe(PC);
  expect(input().maxLength).toBe(40);
  await type("Living room");
  await click("Save");
  expect(label()).toBe("Living room");
  expect(onClose).toHaveBeenCalledOnce();
});

it("starts with the chosen name, and goes back to the computer's when emptied", async () => {
  useAppStore.getState().setPcName(PC, "Living room");
  await open();
  expect(input().value).toBe("Living room");
  expect(document.body.textContent).toContain(
    `Leave it empty to use the computer's name, ${PC}.`,
  );
  await type("");
  await click("Save");
  expect(label()).toBe(PC);
});

it("changes nothing on Cancel", async () => {
  await open();
  await type("Living room");
  await click("Cancel");
  expect(label()).toBe(PC);
  expect(onClose).toHaveBeenCalledOnce();
});
