// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateSharePayload, OwnShare } from "@playcounter/shared";
import { AccountApiError } from "@playcounter/core/account/api";
import {
  addGames,
  newOwnList,
  ownListGame,
  placeGame,
  type OwnTierList,
} from "@playcounter/core/ownTierList";
import { setAccountSession } from "../../account/session";
import { useAppStore } from "../../store";
import { TierListView } from "./TierListView";

const { accountVersion, shareLinks, syncNow } = vi.hoisted(() => ({
  accountVersion: vi.fn(),
  syncNow: vi.fn(),
  shareLinks: { list: vi.fn(), create: vi.fn(), turnOff: vi.fn() },
}));
vi.mock("../../account/runtime", async (original) => ({
  ...(await original<typeof import("../../account/runtime")>()),
  accountHas: () => true,
  accountVersion,
  shareLinks,
  syncNow,
}));

// Written from docs/online-konten/umsetzungsplan.md, section 5: "Was der Link
// zeigt" and "API und Datenbank".

const TOKEN = "abcdefghijkmnpqrstuv";
const LIST: OwnTierList = placeGame(
  addGames(newOwnList("list-1", "Soulslikes", "2026-12-23T10:00:00.000Z"), [
    { game: ownListGame({ gameId: 2, igdbId: 2, name: "Sekiro" }) },
    { game: ownListGame({ gameId: 1, igdbId: 1, name: "Bloodborne" }) },
    { game: ownListGame({ gameId: 9, source: "community", name: "My mod" }) },
  ]),
  "igdb:2",
  "s",
);
const share = (changes: Partial<OwnShare> = {}): OwnShare => ({
  id: "share-1",
  token: TOKEN,
  kind: "tier-list",
  form: "result",
  title: "Soulslikes",
  listId: "list-1",
  createdAt: "2026-12-23T10:00:00.000Z",
  blocked: false,
  ...changes,
});

let container: HTMLDivElement;
let root: Root;
let shares: OwnShare[];
let open: boolean;
let copied: string[];

const signIn = () =>
  setAccountSession({
    accountId: "account-1",
    email: "player@example.org",
    displayName: null,
    since: "2026-08-25T09:36:36.527Z",
    deviceId: "device-1",
    deviceName: "PC",
  });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState({ activeView: "tierList", tierLists: [LIST] });
  // An earlier link: this account has agreed to the terms for sharing.
  shares = [share({ id: "earlier", listId: "list-9" })];
  open = true;
  copied = [];
  vi.stubGlobal("navigator", {
    ...navigator,
    userAgent: "test",
    clipboard: { writeText: async (text: string) => void copied.push(text) },
  });
  accountVersion.mockReset().mockReturnValue(7);
  syncNow.mockReset().mockResolvedValue(null);
  shareLinks.list
    .mockReset()
    .mockImplementation(async () => ({ shares, open }));
  shareLinks.create
    .mockReset()
    .mockImplementation(async (payload: CreateSharePayload) => {
      const made = share({ form: payload.form });
      shares = [made, ...shares];
      return made;
    });
  shareLinks.turnOff.mockReset().mockImplementation(async (id: string) => {
    shares = shares.filter((entry) => entry.id !== id);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  setAccountSession(null);
  container.remove();
  vi.unstubAllGlobals();
});

const find = (text: string) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      "button,[role=menuitem],[role=radio]",
    ),
  ].filter(
    (element) =>
      element.textContent?.includes(text) && !element.closest(".hidden"),
  );
const click = (text: string, last = false) =>
  act(async () => {
    const found = find(text);
    expect(found, text).not.toHaveLength(0);
    found[last ? found.length - 1 : 0].click();
  });
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]")!;
const text = () => dialog().textContent ?? "";
const alert = () => dialog().querySelector("[role=alert]")?.textContent;
const created = () =>
  shareLinks.create.mock.calls.map(
    ([payload]) => payload as CreateSharePayload,
  );

/** The page's title opens the menu with every list. */
const openLists = () =>
  act(async () => document.querySelector<HTMLElement>("h1 button")!.click());
async function openList() {
  await act(async () => root.render(createElement(TierListView)));
  await openLists();
  await click("My lists");
  await click("Soulslikes");
}
async function openShare() {
  await openList();
  await click("Share");
}

describe("creating a link", () => {
  it("shows what others will see, and that anyone can pass it on", async () => {
    signIn();
    await openShare();
    expect(text()).toContain("What others see");
    expect(
      dialog().querySelector('[data-result-tier="s"]')!.textContent,
    ).toContain("Sekiro");
    // Every tier, also an empty one; not the game without a tier.
    expect(dialog().querySelectorAll("[data-result-tier]")).toHaveLength(6);
    expect(text()).not.toContain("Bloodborne");
    expect(text()).toContain("Anyone with the link can pass it on.");
    expect(shareLinks.create).not.toHaveBeenCalled();
  });

  it("sends the list's id and version and the chosen games, nothing else of it", async () => {
    signIn();
    await openShare();
    await click("Create link");
    expect(created()).toEqual([
      {
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        kind: "tier-list",
        form: "result",
        listId: "list-1",
        version: 7,
        games: [2],
        language: "en",
      },
    ]);
    expect(text()).toContain(`/l/${TOKEN}`);
    await click("Copy link");
    expect(copied).toEqual([expect.stringMatching(new RegExp(`/l/${TOKEN}$`))]);
  });

  it("adds the games without a tier only when they are chosen, and names what is left out", async () => {
    signIn();
    await openShare();
    await act(async () =>
      dialog().querySelector<HTMLInputElement>("input[type=checkbox]")!.click(),
    );
    expect(
      dialog().querySelector("[data-share-unranked]")!.textContent,
    ).toContain("Bloodborne");
    expect(text()).toContain("Left out (not in the game database): My mod");
    await click("Create link");
    expect(created()[0].games).toEqual([1, 2]);
  });

  it("shows no ranking for only the games", async () => {
    signIn();
    await openShare();
    await click("Only the games");
    expect(dialog().querySelector("[data-result-tier]")).toBeNull();
    expect(text()).toContain("Bloodborne");
    await click("Create link");
    expect(created()[0]).toMatchObject({ form: "template", games: [1, 2] });
  });

  it("offers only the games while nothing is ranked", async () => {
    useAppStore.setState({ tierLists: [{ ...LIST, places: {} }] });
    signIn();
    await openShare();
    expect(find("With my ranking")).toHaveLength(0);
    await click("Create link");
    expect(created()[0].form).toBe("template");
  });

  it("needs an account; a picture doesn't", async () => {
    await openShare();
    expect(text()).toContain("you need a PlayCounter account");
    expect(find("Create link")).toHaveLength(0);
    expect(find("Sign in").length).toBeGreaterThan(0);
    await click("Share a picture instead");
    expect(text()).toContain("Share your tier list");
    expect(shareLinks.list).not.toHaveBeenCalled();
  });

  it("syncs a list the account doesn't have yet, and makes no link without that", async () => {
    signIn();
    accountVersion.mockReturnValue(null);
    await openShare();
    await click("Create link");
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(alert()).toContain("isn't in your account yet");
    expect(created()).toEqual([]);
    syncNow.mockImplementation(async () => accountVersion.mockReturnValue(8));
    await click("Create link");
    expect(created()[0].version).toBe(8);
  });

  it("shares nothing the player hasn't looked at: a change from another PC renews the preview", async () => {
    signIn();
    accountVersion.mockReturnValue(null);
    await openShare();
    syncNow.mockImplementation(async () => {
      accountVersion.mockReturnValue(8);
      useAppStore.setState({
        tierLists: [placeGame(LIST, "igdb:1", "a")],
      });
    });
    await click("Create link");
    expect(created()).toEqual([]);
    expect(alert()).toContain("changed on another PC");
    expect(
      dialog().querySelector('[data-result-tier="a"]')!.textContent,
    ).toContain("Bloodborne");
    await click("Create link");
    expect(created()[0].games).toEqual([1, 2]);
  });

  it("asks again under the same number after a broken connection, under a new one for something else", async () => {
    signIn();
    await openShare();
    shareLinks.create.mockRejectedValueOnce(new TypeError("offline"));
    await click("Create link");
    expect(alert()).toContain("couldn't be reached");
    await click("Create link");
    await click("Create another link");
    await click("Share the current state");
    const [first, again, next] = created().map((entry) => entry.requestId);
    expect(again).toBe(first);
    expect(next).not.toBe(first);
  });

  it("leaves out what the catalog doesn't know, and asks to look again", async () => {
    signIn();
    await openShare();
    await click("Only the games");
    shareLinks.create.mockRejectedValueOnce(
      new AccountApiError(422, "", { code: "games-unknown", igdbIds: [1] }),
    );
    await click("Create link");
    expect(alert()).toContain("were left out");
    expect(text()).toContain("Left out (not in the game database): Bloodborne, My mod");
    await click("Create link");
    expect(created()[1].games).toEqual([2]);
  });

  it("says so when new links are switched off, or not allowed any more", async () => {
    signIn();
    open = false;
    await openShare();
    expect(alert()).toContain("at the moment");
    expect(
      find("Create link").every(
        (element) => (element as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(container);
    open = true;
    await openShare();
    shareLinks.create.mockRejectedValueOnce(
      new AccountApiError(403, "", { code: "publishing-blocked" }),
    );
    await click("Create link");
    expect(alert()).toContain("can't create links anymore");
  });
});

// Section 13 of the terms: a change only applies after a click on "Agree" in
// the app. Phil, 2026-12-23: before the first link, in this window.
describe("agreeing to the terms for sharing", () => {
  it("says before the first link what is new, and creates it only with the agreement", async () => {
    shares = [];
    signIn();
    await openShare();
    expect(text()).toContain("New in the terms of use");
    expect(text()).toContain("show it to everyone who has the link");
    expect(find("Terms of use")).toHaveLength(1);
    expect(find("Create link")).toHaveLength(0);
    expect(shareLinks.create).not.toHaveBeenCalled();
    await click("Agree and create link");
    expect(created()).toHaveLength(1);
    await click("Create another link");
    expect(text()).not.toContain("New in the terms of use");
    expect(find("Agree and create link")).toHaveLength(0);
  });

  it("doesn't ask again for another list", async () => {
    signIn();
    await openShare();
    expect(text()).not.toContain("New in the terms of use");
    expect(find("Create link").length).toBeGreaterThan(0);
  });

  it("asks when it can't be known whether there was a link", async () => {
    shareLinks.list.mockRejectedValue(new TypeError("offline"));
    signIn();
    await openShare();
    expect(text()).toContain("New in the terms of use");
    expect(find("Create link")).toHaveLength(0);
  });

  it("creates nothing while that is still loading", async () => {
    shareLinks.list.mockReturnValue(new Promise(() => {}));
    signIn();
    await openShare();
    await click("Create link");
    expect(shareLinks.create).not.toHaveBeenCalled();
  });

  it("doesn't ask somebody without an account", async () => {
    await openShare();
    expect(text()).not.toContain("New in the terms of use");
  });
});

describe("the links there are", () => {
  it("shows a list's own links with kind and date, and turns one off after a question", async () => {
    shares = [
      share(),
      share({ id: "share-2", form: "template" }),
      share({ id: "other", listId: "list-2", title: "Other list" }),
    ];
    signIn();
    await openShare();
    expect(dialog().querySelectorAll("[data-share]")).toHaveLength(2);
    const row = () => dialog().querySelector('[data-share="share-1"]')!;
    expect(row().textContent).toContain("With my ranking");
    expect(row().textContent).toMatch(/Created .*2026/);
    const press = (label: string) =>
      act(async () => {
        const buttons = [...row().querySelectorAll("button")].filter(
          (element) => element.textContent?.includes(label),
        );
        buttons[buttons.length - 1].click();
      });
    await press("Turn off");
    expect(shareLinks.turnOff).not.toHaveBeenCalled();
    expect(row().textContent).toContain("for good");
    await press("Turn off");
    expect(shareLinks.turnOff).toHaveBeenCalledWith("share-1");
    expect(dialog().querySelectorAll("[data-share]")).toHaveLength(1);
  });

  it("keeps a link that couldn't be turned off, and says so", async () => {
    shares = [share()];
    shareLinks.turnOff.mockRejectedValue(new TypeError("offline"));
    signIn();
    await openShare();
    await click("Turn off");
    await click("Turn off");
    expect(alert()).toContain("couldn't be turned off");
    expect(dialog().querySelectorAll("[data-share]")).toHaveLength(1);
  });

  it("has them all under My links, and offers no copy of a blocked one", async () => {
    shares = [
      share({ blocked: true }),
      share({ id: "other", listId: "list-2", title: "Other list" }),
    ];
    signIn();
    await act(async () => root.render(createElement(TierListView)));
    await openLists();
    await click("My links");
    expect(text()).toContain("Other list");
    const blocked = dialog().querySelector('[data-share="share-1"]')!;
    expect(blocked.textContent).toContain("Taken down by PlayCounter");
    expect(blocked.textContent).not.toContain("Copy link");
  });

  it("announces before deleting a list that its links stop working once that has synced", async () => {
    shares = [share(), share({ id: "share-2" })];
    signIn();
    await openList();
    const menu = document.querySelector<HTMLElement>(
      '[aria-label="More for this list"]',
    )!;
    await act(async () => menu.click());
    await click("Delete list");
    expect(text()).toContain("2 links to this list stop working as soon as");
  });

  it("announces it too when the server can't say how many there are", async () => {
    shareLinks.list.mockRejectedValue(new TypeError("offline"));
    signIn();
    await openList();
    const menu = document.querySelector<HTMLElement>(
      '[aria-label="More for this list"]',
    )!;
    await act(async () => menu.click());
    await click("Delete list");
    expect(text()).toContain("If you shared links to this list");
  });
});

describe("pasting a link", () => {
  const type = (label: string, value: string) =>
    act(async () => {
      const input = dialog().querySelector<HTMLInputElement>(
        `[aria-label="${label}"]`,
      )!;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const answer = (status: number, places?: number[][]) => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(String(url));
        return new Response(
          JSON.stringify({
            kind: "tier-list",
            list: {
              format: 1,
              origin: { source: "share", id: TOKEN, edition: 1 },
              title: "Max's list",
              tiers: [
                { id: "1", name: "GOAT", color: "#fda4af" },
                { id: "2", name: "Meh", color: "#fdba74" },
              ],
              games: [{ igdbId: 5, name: "Hades" }],
            },
            ...(places ? { places } : {}),
          }),
          { status },
        );
      }),
    );
    return asked;
  };
  const openPaste = async () => {
    await act(async () => root.render(createElement(TierListView)));
    await openLists();
    await click("Paste a link");
  };

  it("makes a new list of its games and tiers, without the places, also without an account", async () => {
    const asked = answer(200, [[0], []]);
    await openPaste();
    await type(
      "Link to the tier list",
      ` https://playcounter.app/l/${TOKEN}#r=1--00--1 `,
    );
    expect(asked.filter((url) => url.includes("/api/shares/"))).toEqual([
      expect.stringMatching(new RegExp(`/api/shares/${TOKEN}$`)),
    ]);
    expect(text()).toContain("1 game");
    await click("Create list");
    const made = useAppStore.getState().tierLists[1];
    expect(made.name).toBe("Max's list");
    expect(made.tiers.map((tier) => tier.name)).toEqual(["GOAT", "Meh"]);
    expect(made.games.map((game) => game.key)).toEqual(["igdb:5"]);
    expect(made.places).toEqual({});
    expect(container.textContent).toContain("0 of 1 ranked");
  });

  it("says when it is no such link, or opens nothing", async () => {
    const asked = answer(404);
    await openPaste();
    await type(
      "Link to the tier list",
      "https://playcounter.app/tierlists/zelda-games/",
    );
    expect(alert()).toContain("isn't a link to a shared tier list");
    expect(asked.filter((url) => url.includes("/api/shares/"))).toEqual([]);
    await type("Link to the tier list", `playcounter.app/l/${TOKEN}`);
    expect(alert()).toContain("doesn't work anymore");
    expect(
      find("Create list").every(
        (element) => (element as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
  });
});

it("does not show a late answer with the previous account's links", async () => {
  let complete!: () => void;
  shareLinks.list.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = () => resolve({ shares: [share()], open: true });
      }),
  );
  signIn();
  await openShare();
  await act(async () => setAccountSession(null));
  await act(async () => complete());
  expect(document.querySelector("[data-share]")).toBeNull();
});

it("does not send a ranking while the dialog shows only games", async () => {
  let finishSync!: () => void;
  const waiting = new Promise<void>((resolve) => {
    finishSync = resolve;
  });
  signIn();
  await openShare();
  accountVersion.mockReturnValueOnce(null).mockReturnValue(7);
  syncNow.mockImplementationOnce(() => waiting);
  await click("Create link");
  const choice = find("Only the games")[0];
  if (choice) await act(async () => choice.click());
  const template = choice?.getAttribute("aria-checked") === "true";
  await act(async () => finishSync());
  if (template) {
    expect(created().some((payload) => payload.form === "result")).toBe(false);
  } else {
    expect(created()[0]?.form).toBe("result");
  }
});

it("shows nothing of the last account once another one is signed in", async () => {
  signIn();
  await openShare();
  await click("Create link");
  expect(text()).toContain(`/l/${TOKEN}`);
  shares = [];
  await act(async () =>
    setAccountSession({
      accountId: "account-2",
      email: "other@example.org",
      displayName: null,
      since: "2026-08-25T09:36:36.527Z",
      deviceId: "device-2",
      deviceName: "PC",
    }),
  );
  expect(text()).not.toContain(TOKEN);
  expect(text()).not.toContain("Your link is ready");
  // This account was never asked.
  expect(text()).toContain("Agree and create link");
});

it("only the newest question about the links counts", async () => {
  signIn();
  const answers: ((shares: OwnShare[]) => void)[] = [];
  shareLinks.list.mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push((shares) => resolve({ shares, open: true }));
      }),
  );
  await openShare();
  await act(async () => setAccountSession(null));
  await act(async () => signIn());
  await act(async () => answers.at(-1)!([]));
  await act(async () => answers[0]([share()]));
  expect(document.querySelector("[data-share]")).toBeNull();
});

it("creates nothing once the window is closed or the account is gone", async () => {
  for (const leave of [
    () =>
      act(async () =>
        dialog().querySelector<HTMLElement>('[aria-label^="Close"]')!.click(),
      ),
    () => act(async () => setAccountSession(null)),
  ]) {
    let finishSync!: () => void;
    signIn();
    await openShare();
    accountVersion.mockReturnValueOnce(null).mockReturnValue(7);
    syncNow.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishSync = resolve)),
    );
    await click("Create link");
    await leave();
    await act(async () => finishSync());
    expect(shareLinks.create).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(container);
  }
});

it("says at the finished link what it shows", async () => {
  signIn();
  await openShare();
  await click("Only the games");
  await click("Create link");
  expect(text()).toContain("Your link is ready");
  expect(dialog().querySelector("[role=status]")!.textContent).toContain(
    "Only the games",
  );
});

it("warns before deleting a list while its links are still being loaded", async () => {
  shareLinks.list.mockImplementation(() => new Promise(() => {}));
  signIn();
  await openList();
  await act(async () =>
    document
      .querySelector<HTMLElement>('[aria-label="More for this list"]')!
      .click(),
  );
  await click("Delete list");
  expect(text()).toContain("If you shared links to this list");
});
