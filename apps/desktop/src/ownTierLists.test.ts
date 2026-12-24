import { beforeEach, describe, expect, it, vi } from "vitest";

const { storage } = vi.hoisted(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    key: () => null,
    length: 0,
  });
  return { storage };
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  convertFileSrc: (value: string) => value,
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));

import { addLibrary } from "@playcounter/core/account/addLibrary";
import { recordId } from "@playcounter/core/account/records";
import { createAccountSync } from "@playcounter/core/account/sync";
import {
  memorySyncState,
  type SyncStateStore,
} from "@playcounter/core/account/syncState";
import {
  addGames,
  newOwnList,
  ownListGame,
  placeGame,
  type OwnTierList,
} from "@playcounter/core/ownTierList";
import { createTransferData } from "@playcounter/core/transferData";
import { fakeAccountServer } from "./account/__fixtures__/fakeAccountServer";
import { validateBackupData } from "./backupValidation";
import { createPersistedPayload, persistAppState } from "./persistence";
import { persistableState, useAppStore } from "./store";
import { clearLocalLibrary, hydrate } from "./tracker";

// Written from docs/online-konten/umsetzungsplan.md, section 4: "Daten" and
// "Zwei PCs ändern dieselbe Liste".

type Save = Record<string, unknown>;
const DESKTOP = "11111111-1111-4111-8111-111111111111";
const LAPTOP = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-12-23T20:00:00.000Z";

const GAMES = [
  // A catalog game, an expansion, and one only this library knows.
  { igdbId: 960, gameId: 960, source: "igdb", name: "World of Warcraft" },
  { igdbId: 961, gameId: 961, source: "igdb", name: "Wrath of the Lich King" },
  { gameId: -7, source: "custom", name: "My own game" },
].map(ownListGame);
const [wow, wotlk, homemade] = GAMES;

function wowList(id = "wow"): OwnTierList {
  const list = addGames(
    {
      ...newOwnList(id, "WoW again?", NOW),
      tiers: [
        { id: "s", name: "At once", color: "#fda4af" },
        { id: "a", name: "Maybe", color: "#fdba74" },
        { id: "b", name: "Once is enough", color: "#fde68a" },
      ],
    },
    GAMES.map((game) => ({ game })),
  );
  return placeGame(list, wow.key, "s");
}
const listsOf = (saved: Save) => (saved.tierLists ?? []) as OwnTierList[];

describe("saved on this PC", () => {
  beforeEach(() => {
    storage.clear();
    useAppStore.setState(useAppStore.getInitialState(), true);
  });
  const lists = () => useAppStore.getState().tierLists;

  it("is there after a restart without an account, in a backup, and gone with the library", () => {
    useAppStore.getState().saveTierList(wowList());
    const saved = lists();
    persistAppState(persistableState());
    useAppStore.setState({ tierLists: [] });
    hydrate();
    expect(lists()).toEqual(saved);

    const backup = createTransferData({
      ...createPersistedPayload(persistableState()),
    });
    expect(backup.tierLists).toEqual(saved);
    expect(() =>
      validateBackupData(JSON.parse(JSON.stringify(backup)), "data"),
    ).not.toThrow();

    clearLocalLibrary();
    expect(lists()).toEqual([]);
  });

  it("takes a backup from before there were lists: it has none", () => {
    const { tierLists: _none, ...older } = createTransferData({
      ...createPersistedPayload(persistableState()),
    });
    expect(() =>
      validateBackupData(JSON.parse(JSON.stringify(older)), "data"),
    ).not.toThrow();
  });

  it("refuses a backup with a broken list or the same id twice", () => {
    const backup = JSON.parse(
      JSON.stringify(createPersistedPayload(persistableState())),
    );
    for (const tierLists of [
      [{ ...wowList(), games: "none" }],
      [wowList(), wowList()],
    ])
      expect(() =>
        validateBackupData({ ...backup, tierLists }, "data"),
      ).toThrow("tierLists");
  });

  it("is saved at once, and changing it changes no rating, shelf or library", async () => {
    const before = useAppStore.getState();
    before.saveTierList(wowList());
    await Promise.resolve();
    expect(storage.get("playcounter:v1")).toContain("WoW again?");
    before.saveTierList(placeGame(lists()[0], wotlk.key, "a"));
    before.deleteTierList("wow");
    const after = useAppStore.getState();
    expect(after.tierLists).toEqual([]);
    for (const field of [
      "gameJournals",
      "personalShelves",
      "playcounterLibrary",
      "gameMetadata",
      "playerProfile",
    ] as const)
      expect(after[field]).toEqual(before[field]);
  });
});

/** A PC with the app running, signed in to the account of `server`. */
function pc(server: ReturnType<typeof fakeAccountServer>, name: string) {
  const store = memorySyncState();
  const machine = {
    saved: {} as Save,
    /** Something breaks right after the app took what was new. */
    crashAfterLoad: false,
    sync: null as unknown as ReturnType<typeof createAccountSync>,
    async restart() {
      machine.sync = make();
      await machine.sync.load();
    },
    syncNow: () =>
      machine.sync.run(machine.saved, {
        pull: true,
        app: {
          saved: () => machine.saved,
          load: (next: Save) => {
            machine.saved = next;
          },
        },
      }),
    change(edit: (list: OwnTierList) => OwnTierList, id = "wow") {
      machine.saved = {
        ...machine.saved,
        tierLists: listsOf(machine.saved).map((list) =>
          list.id === id
            ? { ...edit(list), updatedAt: new Date().toISOString() }
            : list,
        ),
      };
    },
    remove(id: string) {
      machine.saved = {
        ...machine.saved,
        tierLists: listsOf(machine.saved).filter((list) => list.id !== id),
      };
    },
  };
  let taken: Save | null = null;
  const watched: SyncStateStore = {
    ...store,
    save: async (...values) => {
      if (machine.crashAfterLoad && machine.saved !== taken)
        throw new Error("the app was closed");
      return store.save(...values);
    },
  };
  const make = () =>
    createAccountSync({ api: server.api(name), store: watched });
  machine.sync = make();
  return Object.assign(machine, {
    /** From now on the sync's own notes can't be written once the app took
     *  something. */
    crash() {
      taken = machine.saved;
      machine.crashAfterLoad = true;
    },
  });
}

async function twoPcs() {
  const server = fakeAccountServer();
  const desktop = pc(server, "DESKTOP");
  const laptop = pc(server, "LAPTOP");
  desktop.saved = { installUuid: DESKTOP, tierLists: [wowList()] };
  await desktop.sync.join(desktop.saved);
  const taken = await laptop.sync.join({ installUuid: LAPTOP });
  if (taken.kind !== "take") throw new Error(taken.kind);
  laptop.saved = taken.saved;
  // The app loads what it took and syncs, before the player changes it.
  await laptop.syncNow();
  return { server, desktop, laptop };
}
type Pc = ReturnType<typeof pc>;
const settle = async (...pcs: Pc[]) => {
  for (let round = 0; round < 3; round += 1)
    for (const machine of pcs) await machine.syncNow();
};
const inTier = (list: OwnTierList | undefined, tier: string) =>
  list?.places[tier] ?? [];

describe("in the account", () => {
  it("shows the same list on both PCs: catalog game, own title, expansion, three tiers", async () => {
    const { laptop } = await twoPcs();
    expect(listsOf(laptop.saved)).toEqual([wowList()]);
  });

  it("brings a change and a delete to the other PC", async () => {
    const { server, desktop, laptop } = await twoPcs();
    laptop.change((list) => placeGame(list, homemade.key, "b"));
    await settle(laptop, desktop);
    expect(inTier(listsOf(desktop.saved)[0], "b")).toEqual([homemade.key]);

    desktop.remove("wow");
    await settle(desktop, laptop);
    expect(listsOf(laptop.saved)).toEqual([]);
    expect(server.content("tier-list", "wow")).toBeUndefined();
  });

  it("knows whether the account has the list as it is here", async () => {
    const { desktop } = await twoPcs();
    const here = () => listsOf(desktop.saved)[0];
    const inAccount = () =>
      desktop.sync.isInAccount("tier-list", "wow", here());
    await desktop.syncNow();
    expect(inAccount()).toBe(true);
    desktop.change((list) => ({ ...list, name: "Later" }));
    expect(inAccount()).toBe(false);
    await desktop.syncNow();
    expect(inAccount()).toBe(true);
  });

  it("asks before an account's library replaces a PC that has nothing but a list", async () => {
    const { server } = await twoPcs();
    const third = pc(server, "THIRD");
    const steps: string[] = [];
    await third.sync.join(
      { installUuid: LAPTOP, tierLists: [wowList("other")] },
      {
        add: true,
        confirm: async (step) => {
          steps.push(step.kind);
          return false;
        },
      },
    );
    expect(steps).toEqual(["add"]);
  });
});

describe("two PCs change the same list", () => {
  /** The desktop's change is in the account first. */
  async function bothChanged() {
    const pcs = await twoPcs();
    pcs.desktop.change((list) => placeGame(list, wotlk.key, "a"));
    pcs.laptop.change((list) => placeGame(list, wotlk.key, "s", 0));
    await pcs.desktop.syncNow();
    return pcs;
  }
  const original = (saved: Save) =>
    listsOf(saved).find((list) => list.id === "wow");
  const copies = (saved: Save) =>
    listsOf(saved).filter((list) => list.copyOf === "wow");

  it("keeps the account's version under the id and the other as a marked copy, on both PCs", async () => {
    const { desktop, laptop } = await bothChanged();
    await settle(laptop, desktop);
    for (const { saved } of [desktop, laptop]) {
      expect(listsOf(saved)).toHaveLength(2);
      expect(inTier(original(saved), "s")).toEqual([wow.key]);
      expect(inTier(original(saved), "a")).toEqual([wotlk.key]);
      expect(inTier(copies(saved)[0], "s")).toEqual([wotlk.key, wow.key]);
      expect(inTier(copies(saved)[0], "a")).toEqual([]);
    }
  });

  it("makes no second copy when the sync broke off right after the app took it", async () => {
    const { desktop, laptop } = await bothChanged();
    laptop.crash();
    await laptop.syncNow().catch(() => undefined);
    // It was saved here before the account's version counted as known.
    expect(copies(laptop.saved)).toHaveLength(1);

    laptop.crashAfterLoad = false;
    await laptop.restart();
    await settle(laptop, desktop);
    expect(copies(laptop.saved)).toHaveLength(1);
    expect(listsOf(desktop.saved)).toHaveLength(2);
  });

  it("makes no copy when both made the same change", async () => {
    const { desktop, laptop } = await twoPcs();
    for (const machine of [desktop, laptop])
      machine.change((list) => placeGame(list, wotlk.key, "a"));
    await settle(desktop, laptop);
    expect(listsOf(laptop.saved)).toHaveLength(1);
    expect(listsOf(desktop.saved)).toHaveLength(1);
  });

  it.each(["deletes first", "deletes last"])(
    "keeps the changed list when the other PC %s",
    async (order) => {
      const { desktop, laptop } = await twoPcs();
      desktop.remove("wow");
      laptop.change((list) => placeGame(list, wotlk.key, "a"));
      const pcs =
        order === "deletes first" ? [desktop, laptop] : [laptop, desktop];
      await settle(...pcs);
      for (const { saved } of pcs) {
        expect(listsOf(saved)).toHaveLength(1);
        expect(inTier(original(saved), "a")).toEqual([wotlk.key]);
      }
    },
  );
});

describe("a library that is added", () => {
  const added = (there: OwnTierList[], more: OwnTierList[], options = {}) =>
    listsOf(
      addLibrary({ tierLists: there }, { tierLists: more }, options).saved,
    );
  const changed = () => placeGame(wowList(), wotlk.key, "a");

  it("holds the same list once", () => {
    expect(added([wowList()], [wowList()])).toEqual([wowList()]);
  });

  it("brings a list the other one doesn't have", () => {
    expect(added([wowList()], [wowList("b")]).map((list) => list.id)).toEqual([
      "wow",
      "b",
    ]);
  });

  it("keeps another version as a copy, once however often it is added", () => {
    const once = added([wowList()], [changed()]);
    expect(once[0]).toEqual(wowList());
    expect(once[1]).toMatchObject({ copyOf: "wow", places: changed().places });
    expect(added(once, [changed()])).toEqual(once);
  });

  it("does not bring back a list that was deleted in the account", () => {
    expect(
      added([], [wowList()], {
        deleted: new Set([recordId("tier-list", "wow")]),
      }),
    ).toEqual([]);
  });
});

it("keeps a repeated conflicting order even when the previous copy was edited", async () => {
  const { desktop, laptop } = await twoPcs();
  const firstInS = (list: OwnTierList) => placeGame(list, wotlk.key, "s", 0);
  desktop.change((list) => placeGame(list, wotlk.key, "a"));
  laptop.change(firstInS);
  await settle(desktop, laptop);

  const copy = listsOf(laptop.saved).find((list) => list.copyOf === "wow")!;
  laptop.change((list) => placeGame(list, wotlk.key, "b"), copy.id);
  await settle(laptop, desktop);

  desktop.change((list) => placeGame(list, wotlk.key, null));
  laptop.change(firstInS);
  await settle(desktop, laptop);
  for (const machine of [laptop, desktop]) {
    const all = listsOf(machine.saved);
    expect(
      inTier(
        all.find((list) => list.id === "wow"),
        "s",
      ),
    ).toEqual([wow.key]);
    expect(
      inTier(
        all.find((list) => list.id === copy.id),
        "b",
      ),
    ).toEqual([wotlk.key]);
    expect(all.some((list) => inTier(list, "s")[0] === wotlk.key)).toBe(true);
  }
});

it("keeps the order when it is the other PC that edited or deleted the previous copy", async () => {
  for (const onCopy of ["edits", "deletes"]) {
    const { desktop, laptop } = await twoPcs();
    const firstInS = (list: OwnTierList) => placeGame(list, wotlk.key, "s", 0);
    desktop.change((list) => placeGame(list, wotlk.key, "a"));
    laptop.change(firstInS);
    await settle(desktop, laptop);
    const copy = listsOf(laptop.saved).find((list) => list.copyOf === "wow")!;

    // The laptop still has the copy as it was made when it syncs.
    if (onCopy === "edits")
      desktop.change((list) => placeGame(list, wotlk.key, "b"), copy.id);
    else desktop.remove(copy.id);
    desktop.change((list) => placeGame(list, wotlk.key, null));
    laptop.change(firstInS);
    await settle(desktop, laptop);
    for (const machine of [laptop, desktop])
      expect(
        listsOf(machine.saved).some(
          (list) => inTier(list, "s")[0] === wotlk.key,
        ),
        onCopy,
      ).toBe(true);
  }
});

it("makes one copy of a repeated conflict, also when the sync breaks off", async () => {
  const { desktop, laptop } = await twoPcs();
  const firstInS = (list: OwnTierList) => placeGame(list, wotlk.key, "s", 0);
  desktop.change((list) => placeGame(list, wotlk.key, "a"));
  laptop.change(firstInS);
  await settle(desktop, laptop);
  const copy = listsOf(laptop.saved).find((list) => list.copyOf === "wow")!;
  laptop.change((list) => placeGame(list, wotlk.key, "b"), copy.id);
  await settle(laptop, desktop);

  desktop.change((list) => placeGame(list, wotlk.key, null));
  await desktop.syncNow();
  laptop.change(firstInS);
  laptop.crash();
  await laptop.syncNow().catch(() => undefined);
  laptop.crashAfterLoad = false;
  await laptop.restart();
  await settle(laptop, desktop);
  // The original, the edited copy and the new one.
  expect(listsOf(laptop.saved)).toHaveLength(3);
  expect(listsOf(desktop.saved)).toHaveLength(3);
});

it("adds another version once more when its copy was edited, and only once", () => {
  const add = (there: OwnTierList[], more: OwnTierList) =>
    listsOf(addLibrary({ tierLists: there }, { tierLists: [more] }).saved);
  const other = placeGame(wowList(), wotlk.key, "a");
  const [first, copy] = add([wowList()], other);
  const edited = placeGame(copy, wotlk.key, "b");
  const again = add([first, edited], other);
  expect(again).toHaveLength(3);
  expect(again[2]).toMatchObject({ copyOf: "wow", places: other.places });
  expect(add(again, other)).toEqual(again);
  // "Keep both" alone is no edit.
  const { copyOf: _copyOf, ...kept } = copy;
  expect(add([first, kept], other)).toHaveLength(2);
});
