// @vitest-environment happy-dom
// The PC a session was played on: docs/session-pc-plan.md, rules 24 to 31.
import type { Session } from "@playcounter/shared";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../../store";
import { HistoryView } from "./HistoryView";

let root: Root;
let container: HTMLDivElement;

const DESKTOP = "DESKTOP-7F3K2";
const LAPTOP = "LAPTOP-9QK1M";

function played(id: number, game: string, extra: Partial<Session>): Session {
  const startedAt = new Date(Date.now() - id * 86_400_000).toISOString();
  return {
    id,
    gameId: -id,
    source: "custom",
    gameName: game,
    exeName: `${game}.exe`, // i18n-exempt: sample game file
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + 3_600_000).toISOString(),
    durationSeconds: 3600,
    ...extra,
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(sessions: Session[]) {
  useAppStore.setState({ activeView: "history", recentSessions: sessions });
  await act(() => root.render(<HistoryView />));
  const tab = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
    (element) => element.textContent?.startsWith("Sessions"),
  )!;
  await act(() => tab.click());
}

const label = (game: string) =>
  [...container.querySelectorAll<HTMLElement>("[data-history-session-row]")]
    .find((row) => row.getAttribute("aria-label")?.startsWith(game))!
    .querySelector<HTMLElement>("[data-session-pc]");
const labels = () =>
  [...container.querySelectorAll("[data-session-pc]")].map(
    (element) => element.textContent,
  );

const both = () => [
  played(1, "Hades", { pc: DESKTOP }),
  played(2, "Celeste", { pc: LAPTOP }),
];

it("shows the PC once the sessions name two of them", async () => {
  await show(both());
  expect(label("Hades")?.textContent).toBe(DESKTOP);
  expect(label("Celeste")?.textContent).toBe(LAPTOP);
  expect(label("Hades")?.title).toBe(`Played on ${DESKTOP}`);
});

it.each([
  ["one PC", { pc: DESKTOP }],
  ["one PC, written another way", { pc: DESKTOP.toLowerCase() }],
  ["one PC and a session that names none", {}],
])("shows none with %s", async (_, second) => {
  await show([
    played(1, "Hades", { pc: DESKTOP }),
    played(2, "Celeste", second),
  ]);
  expect(labels()).toEqual([]);
});

it("shows nothing on a session that names no PC, not 'Unknown'", async () => {
  await show([
    ...both(),
    played(3, "Terraria", {}),
    played(4, "Balatro", { origin: "manual" }),
    played(5, "Returnal", { origin: "playstation", console: "PS5" }),
  ]);
  expect(labels()).toHaveLength(2);
  for (const game of ["Terraria", "Balatro", "Returnal"])
    expect(label(game)).toBeNull();
});

it("shows the player's name for the PC, at once, with the computer's in the tooltip", async () => {
  await show(both());
  await act(() => useAppStore.getState().setPcName(DESKTOP, "Living room"));
  expect(label("Hades")?.textContent).toBe("Living room");
  expect(label("Hades")?.title).toBe(`Played on Living room (${DESKTOP})`);
  expect(label("Celeste")?.textContent).toBe(LAPTOP);
});

it("counts computers, not names: two called the same keep their labels", async () => {
  useAppStore.getState().setPcName(DESKTOP, "Living room");
  useAppStore.getState().setPcName(LAPTOP, "Living room");
  await show(both());
  expect(labels()).toEqual(["Living room", "Living room"]);
});

it("counts all sessions, also when a game's filter shows one PC's only", async () => {
  await show(both());
  await act(() =>
    container
      .querySelector<HTMLElement>("[data-history-session-row]")!
      .querySelector<HTMLElement>("[data-controller-launch]")!
      .click(),
  );
  expect(container.querySelectorAll("[data-history-session-row]").length).toBe(
    1,
  );
  expect(labels()).toHaveLength(1);
});

// Phil, 2026-12-13: a PC is renamed in the account's settings only.
it("is no button: a PC is not renamed here", async () => {
  await show(both());
  expect(label("Hades")!.closest("button")).toBeNull();
  expect(label("Hades")!.querySelector("button")).toBeNull();
  await act(() => label("Hades")!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("distinguishes two iPhones and resolves their account names", async () => {
  const first = "iPhone-AABBCCDDEEFF";
  const second = "iPhone-112233445566";
  await show([
    played(1, "Hades", { origin: "iphone", pc: first, dayOnly: true }),
    played(2, "Celeste", { origin: "iphone", pc: second }),
  ]);
  await act(() => useAppStore.getState().setPcName(first, "Travel"));
  expect(label("Hades")?.textContent).toBe("Travel");
  expect(label("Hades")?.title).toContain(first);
  expect(label("Celeste")?.textContent).toBe(second);
});
