// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import { GamePage } from "./GamePage";
import { HistoryPage } from "./HistoryPage";
import { useWebLibrary } from "./library";

let container: HTMLDivElement;
let root: Root;

const pc = "DESKTOP-7F3K2";
const phone = "iPhone-AABBCCDDEEFF";
const played: Session = {
  id: 1,
  gameId: -7,
  source: "custom",
  gameName: "Threes",
  exeName: "threes.exe",
  pc,
  startedAt: "2026-12-10T12:00:00Z",
  endedAt: "2026-12-10T12:15:00Z",
  durationSeconds: 900,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useWebLibrary.setState({ loaded: true });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  useWebLibrary.setState(useWebLibrary.getInitialState(), true);
  vi.unstubAllGlobals();
});

it.each(["history", "game"])(
  "shows synced device names on the %s page",
  async (page) => {
    useAppStore.setState({
      recentSessions: [
        played,
        {
          ...played,
          id: 2,
          origin: "iphone",
          dayOnly: true,
          pc: phone,
          exeName: "",
        },
        { ...played, id: 3, origin: "iphone", pc: undefined, exeName: "" },
      ],
      pcNames: {
        [pc.toLowerCase()]: { name: "Living room" },
        [phone.toLowerCase()]: { name: "Pocket" },
      },
    });
    await act(() =>
      root.render(
        page === "history" ? <HistoryPage /> : <GamePage id="custom:-7" />,
      ),
    );
    const rows = () =>
      [...container.querySelectorAll("small")].map((el) => el.textContent);
    expect(rows()).toEqual(
      expect.arrayContaining([
        expect.stringContaining(" · Living room"),
        "Over the day · Pocket",
        expect.stringContaining(" · iPhone"),
      ]),
    );
    await act(() => useAppStore.setState({ pcNames: {} }));
    expect(rows()).toContain("Over the day · " + phone);
    expect(rows()).toContainEqual(expect.stringContaining(" · " + pc));
    expect(container.textContent).not.toContain("Pocket");
  },
);
