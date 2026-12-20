// @vitest-environment happy-dom
import type { Session } from "@playcounter/shared";
import { COUNTER_LIMIT } from "@playcounter/core/counters";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAppStore } from "../../../store";
import { EditSessionDialog } from "./SessionChangeDialogs";

let root: Root;
let container: HTMLDivElement;

// 20:00 to 21:00 local time, two days ago.
const startMs = (() => {
  const date = new Date();
  date.setDate(date.getDate() - 2);
  date.setHours(20, 0, 0, 0);
  return date.getTime();
})();
const session: Session = {
  id: 5,
  gameId: -1,
  source: "custom",
  gameName: "Hollow Knight",
  exeName: "hollow_knight.exe",
  startedAt: new Date(startMs).toISOString(),
  endedAt: new Date(startMs + 3_600_000).toISOString(),
  durationSeconds: 3600,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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

const onConfirm = vi.fn();

async function renderDialog(
  overlapFor: (times: {
    startMs: number;
    endMs: number;
  }) => Session | undefined = () => undefined,
  entry: Session = session,
  focusCounterId?: string,
) {
  onConfirm.mockClear();
  await act(() =>
    root.render(
      <EditSessionDialog
        session={entry}
        focusCounterId={focusCounterId}
        gameName="Hollow Knight"
        coverUrl=""
        showDurationDays={false}
        onCancel={() => {}}
        overlapFor={overlapFor}
        onConfirm={onConfirm}
      />,
    ),
  );
}

// Started hours, Started minutes, Ended hours, Ended minutes, Length h, m.
const drums = () => [
  ...document.querySelectorAll<HTMLInputElement>(
    'input[type="text"][inputmode="numeric"]',
  ),
];

const saveButton = () =>
  document.querySelector<HTMLButtonElement>(
    'button[form="edit-history-session-form"]',
  )!;
const countFields = () => [
  ...document.querySelectorAll<HTMLInputElement>(
    'fieldset input[type="number"]',
  ),
];
const addButton = () =>
  [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Add counter",
  );
const newNames = () => [
  ...document.querySelectorAll<HTMLInputElement>(
    'input[aria-label="New counter"]:not([type="number"])',
  ),
];
async function addCounter(name: string) {
  await act(() => addButton()!.click());
  const input = newNames().at(-1)!;
  expect(document.activeElement).toBe(input);
  await type(input, name);
  return input;
}

async function press(drum: HTMLInputElement, key: string) {
  await act(() =>
    drum.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })),
  );
}

async function type(drum: HTMLInputElement, value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(drum, value);
    drum.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("edits hidden and renamed counters even if the original times overlap", async () => {
  const store = useAppStore.getState();
  store.updateGameCounter(session, "deaths", { name: "Tries" });
  const wins = store.addGameCounter(session, "Wins")!;
  store.updateGameCounter(session, wins, { shown: false });
  const entry = { ...session, counts: { deaths: 7, [wins]: 2 } };
  await renderDialog(() => ({ ...session, id: 8 }), entry, wins);
  const [tries, victories] = countFields();
  expect(document.activeElement).toBe(victories);
  expect(tries.value).toBe("7");
  expect(victories.value).toBe("2");
  expect(saveButton().disabled).toBe(true);

  await act(() =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Take one back: Wins"]')!
      .click(),
  );
  expect(victories.value).toBe("1");
  await type(tries, "0");
  expect(entry.counts).toEqual({ deaths: 7, [wins]: 2 });
  await act(() => saveButton().click());
  expect(onConfirm).toHaveBeenCalledWith(null, { deaths: 0, [wins]: 1 }, []);
});

it("adds a missing count, ignores reverted edits and can save times with it", async () => {
  await renderDialog();
  const [deaths] = countFields();
  expect(deaths.value).toBe("0");
  await act(() =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Add one: Deaths"]')!
      .click(),
  );
  expect(deaths.value).toBe("1");
  expect(saveButton().disabled).toBe(false);
  await type(deaths, "0");
  expect(saveButton().disabled).toBe(true);
  await type(deaths, "42");
  await press(drums()[3], "ArrowUp");
  await act(() => saveButton().click());
  expect(onConfirm).toHaveBeenCalledWith(
    { startMs, endMs: startMs + 61 * 60_000 },
    { deaths: 42 },
    [],
  );
});

it("drafts the game's first counters and their visibility without writing before Save", async () => {
  useAppStore.getState().deleteGameCounter(session, "deaths");
  const before = useAppStore.getState().gameJournals;
  await renderDialog();
  expect(countFields()).toHaveLength(0);
  const first = await addCounter("    ");
  expect(saveButton().disabled).toBe(true);
  await type(first, "  Wins  ");
  await press(first, "Enter");
  expect(document.activeElement).toBe(countFields()[0]);
  expect(saveButton().disabled).toBe(false);
  await type(countFields()[0], "-3");
  expect(saveButton().disabled).toBe(true);
  await type(countFields()[0], "5");
  await addCounter("Boss retries");
  const switches = document.querySelectorAll<HTMLInputElement>(
    'fieldset input[type="checkbox"]',
  );
  expect(switches[0].checked).toBe(false);
  await act(() => switches[1].click());
  expect(useAppStore.getState().gameJournals).toBe(before);
  expect(onConfirm).not.toHaveBeenCalled();
  await act(() => saveButton().click());
  expect(onConfirm).toHaveBeenCalledWith(null, {}, [
    { name: "Wins", value: 5, shown: false },
    { name: "Boss retries", value: 0, shown: true },
  ]);
});

it("focuses an existing or pending counter instead of adding a duplicate", async () => {
  await renderDialog(undefined, { ...session, counts: { deaths: 8 } });
  const duplicate = await addCounter("  dEaThs ");
  expect(saveButton().disabled).toBe(true);
  await press(duplicate, "Enter");
  expect(document.activeElement).toBe(countFields()[0]);
  expect(countFields()[0].value).toBe("8");
  expect(newNames()).toHaveLength(0);
  await addCounter("Wins");
  await type(countFields()[0], "2");
  await addCounter("wins");
  expect(saveButton().disabled).toBe(true);
  await act(() =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Use existing counter")!
      .click(),
  );
  expect(newNames()).toHaveLength(1);
  expect(document.activeElement).toBe(countFields()[0]);
  expect(countFields()[0].value).toBe("2");
  await act(() =>
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Remove"]')!
      .click(),
  );
  expect(saveButton().disabled).toBe(true);
});

it("includes drafts in the per-game limit and rechecks incoming changes", async () => {
  const store = useAppStore.getState();
  for (let i = 0; i < COUNTER_LIMIT - 2; i++)
    store.addGameCounter(session, `Counter ${i}`);
  await renderDialog();
  await addCounter("Last");
  expect(addButton()).toBeUndefined();
  expect(saveButton().disabled).toBe(false);
  await act(() => {
    store.addGameCounter(session, "Synced");
  });
  expect(saveButton().disabled).toBe(true);
  await act(() =>
    document
      .querySelector<HTMLButtonElement>('button[aria-label="Remove"]')!
      .click(),
  );
  expect(countFields()).toHaveLength(COUNTER_LIMIT);
  expect(addButton()).toBeUndefined();
});

it("blocks invalid counts and invalid time edits independently", async () => {
  await renderDialog();
  const [deaths] = countFields();
  for (const text of ["-1", "3.5", "10000001", ""]) {
    await type(deaths, text);
    expect(deaths.getAttribute("aria-invalid")).toBe("true");
    expect(saveButton().disabled).toBe(true);
  }
  await type(deaths, "10000000");
  expect(saveButton().disabled).toBe(false);
  await type(drums()[0], "22");
  expect(saveButton().disabled).toBe(true);
});

it("drops a draft if its counter is deleted while the editor is open", async () => {
  await renderDialog();
  await type(countFields()[0], "3");
  await act(() => {
    useAppStore.getState().deleteGameCounter(session, "deaths");
  });
  expect(countFields()).toHaveLength(0);
  expect(saveButton().disabled).toBe(true);
});

it("fills in the length when the start moves", async () => {
  await renderDialog();
  await press(drums()[0]!, "ArrowDown");
  expect(drums().map((drum) => drum.value)).toEqual([
    "19",
    "00",
    "21",
    "00",
    "02",
    "00",
  ]);
});

it("does not step the start onto the end", async () => {
  await renderDialog();
  await press(drums()[0]!, "ArrowUp");
  expect(drums()[0]!.value).toBe("20");
  expect(document.body.textContent).not.toContain(
    "The end must be after the start.",
  );
  expect(document.body.textContent).toContain(
    "Stops here: a session needs at least one minute.",
  );
  // One minute before the end still works.
  for (let minute = 0; minute < 59; minute++)
    await press(drums()[1]!, "ArrowUp");
  expect(drums()[1]!.value).toBe("59");
  await press(drums()[1]!, "ArrowUp");
  expect(drums()[1]!.value).toBe("59");
});

it("does not step the length under a minute", async () => {
  await renderDialog();
  // 1h 00m: one hour less would leave nothing.
  await press(drums()[4]!, "ArrowDown");
  expect(drums()[4]!.value).toBe("01");
  // 0h 01m: one minute less would leave nothing.
  await type(drums()[4]!, "0");
  await type(drums()[5]!, "1");
  await press(drums()[5]!, "ArrowDown");
  expect(drums()[5]!.value).toBe("01");
  expect(document.body.textContent).toContain(
    "Stops here: a session needs at least one minute.",
  );
});

it("still lets typing cause a problem, and says why", async () => {
  await renderDialog();
  await type(drums()[0]!, "22");
  expect(document.body.textContent).toContain(
    "The end must be after the start.",
  );
  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Save",
  )!;
  expect(save.disabled).toBe(true);
});

it("says why the end stops at the game's next session, until the next change", async () => {
  // The next session of the game starts at 21:13.
  const nextStartMs = startMs + 73 * 60_000;
  const next: Session = {
    ...session,
    id: 6,
    startedAt: new Date(nextStartMs).toISOString(),
    endedAt: new Date(nextStartMs + 3_600_000).toISOString(),
  };
  await renderDialog((times) =>
    times.startMs < nextStartMs + 3_600_000 && times.endMs > nextStartMs
      ? next
      : undefined,
  );
  // Ended minutes: 21:00 up to 21:13 is fine, 21:14 would overlap.
  for (let minute = 0; minute < 14; minute++)
    await press(drums()[3]!, "ArrowUp");
  expect(drums()[3]!.value).toBe("13");
  expect(document.body.textContent).toMatch(
    /Stops here: your next session of this game starts at .+\. Combine them instead\./,
  );

  await press(drums()[3]!, "ArrowDown");
  expect(drums()[3]!.value).toBe("12");
  expect(document.body.textContent).not.toContain("Stops here");
});

it("picks a box by clicking it, and the other one fills in", async () => {
  await renderDialog();
  const box = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="group"]')].find(
      (group) => group.textContent?.startsWith(label),
    )!;
  // Started and Ended are picked; clicking Length drops Ended.
  await act(() => box("Length").click());
  const save = [...document.querySelectorAll("button")].find(
    (button) => button.textContent === "Save",
  )!;
  expect(save.disabled).toBe(true);

  await press(drums()[0]!, "ArrowDown");
  expect(drums().map((drum) => drum.value)).toEqual([
    "19",
    "00",
    "20",
    "00",
    "01",
    "00",
  ]);
});

it("stops the length hours at 0 without a hint", async () => {
  await renderDialog();
  // 0h 40m: no hour left to take away, but nothing wrong either.
  await type(drums()[4]!, "0");
  await type(drums()[5]!, "40");
  await press(drums()[4]!, "ArrowDown");
  expect(drums()[5]!.value).toBe("40");
  expect(document.body.textContent).not.toContain("Stops here");
  expect(document.body.textContent).not.toContain(
    "A session needs at least one minute.",
  );
});
