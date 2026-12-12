// @vitest-environment happy-dom
import type { AccountDevice } from "@playcounter/shared";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RemovePcDialog } from "./AccountDialogs";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
}));

const device = (kind: AccountDevice["kind"]): AccountDevice => ({
  id: "1",
  name: "My device",
  installUuid: "0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0",
  kind,
  createdAt: "2026-12-01T10:00:00.000Z",
  lastSeenAt: "2026-12-12T10:00:00.000Z",
});

it.each([
  ["pc", "That PC is signed out"],
  ["ios", "That iPhone is signed out"],
] as const)("says what removing a %s does", async (kind, text) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () =>
    root.render(<RemovePcDialog device={device(kind)} onClose={() => {}} />),
  );
  expect(document.body.textContent).toContain(text);
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
