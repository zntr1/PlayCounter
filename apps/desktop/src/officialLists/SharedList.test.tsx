// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseSharedList } from "@playcounter/core/onlineList";
import { listLink, loadShare, saveDraft } from "./listPage";
import { OfficialListPage } from "./OfficialListPage";
import { ReportList } from "./ReportList";

vi.mock("html-to-image", () => ({
  toBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
}));

// docs/online-konten/umsetzungsplan.md, section 5: "Was der Link zeigt" and
// "Meldungen und Sperren".

const TOKEN = "abcdefghijkmnpqrstuv";
const answer = (places?: number[][]) => ({
  kind: "tier-list",
  form: places ? "result" : "template",
  sharedAt: "2026-12-23T10:00:00.000Z",
  list: {
    format: 1,
    origin: { source: "share", id: TOKEN, edition: 1 },
    title: "Max's list",
    tiers: [
      { id: "1", name: "GOAT", color: "#fda4af" },
      { id: "2", name: "Meh", color: "#fdba74" },
    ],
    games: [
      { igdbId: 1, name: "Alpha" },
      { igdbId: 2, name: "Beta" },
    ],
  },
  ...(places ? { places } : {}),
});
const original = parseSharedList(answer([[0], [1]]))!;
const returned = { tiers: [[1, 0], []], skipped: [] };

let container: HTMLDivElement;
let root: Root;
let respond: () => Response | Promise<Response>;
let sent: { url: string; body: unknown }[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  sent = [];
  respond = () => Response.json({ confirmation: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({
        url,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return respond();
    }),
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const page = (props: Partial<Parameters<typeof OfficialListPage>[0]>) =>
  act(async () =>
    root.render(
      createElement(OfficialListPage, { list: original.list, ...props }),
    ),
  );
const button = (text: string) =>
  [...container.querySelectorAll("button")].find((element) =>
    element.textContent?.includes(text),
  );
const click = (element: HTMLElement | undefined | null) =>
  act(async () => element!.click());

describe("the page of a shared list", () => {
  it("sends a guest's own result back as the same link with places behind the #", () => {
    expect(listLink(original.list, returned)).toMatch(
      new RegExp(`/l/${TOKEN}#r=1--0100--2$`),
    );
    expect(listLink(original.list)).toMatch(new RegExp(`/l/${TOKEN}$`));
  });

  it("starts with the board when the link is a template", async () => {
    await page({});
    expect(button("Compare")).toBeUndefined();
    expect(container.textContent).toContain("0 of 2 ranked");
  });

  it("counts nothing: that is only for Official Lists", async () => {
    await page({});
    await act(async () => {
      container
        .querySelector('[data-game="0"]')!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
    });
    await click(container.querySelector<HTMLElement>('[data-tier-choice="1"]'));
    expect(container.textContent).toContain("1 of 2 ranked");
    expect(sent).toEqual([]);
  });

  it("compares a returned result with the original while the visitor has ranked nothing", async () => {
    await page({ shared: returned, original: original.result });
    await click(button("Compare"));
    expect(container.textContent).toContain("Original list");
    expect(container.querySelector('[data-difference="1"]')).not.toBeNull();
  });

  it("compares with the visitor's own list as soon as there is one", async () => {
    saveDraft(original.list, { tiers: [[1], []], skipped: [] });
    await page({ shared: returned, original: original.result });
    await click(button("Compare"));
    expect(container.textContent).not.toContain("Original list");
    expect(container.textContent).toContain("You agree on 1 of 1 game.");
  });

  it("asks the API itself, and tells a link that is off from a failure", async () => {
    respond = () => Response.json(answer([[0], [1]]));
    expect(await loadShare(TOKEN)).toEqual(original);
    respond = () => new Response(null, { status: 404 });
    expect(await loadShare(TOKEN)).toBe("gone");
    respond = () => new Response(null, { status: 503 });
    expect(await loadShare(TOKEN)).toBe("failed");
    respond = () => Promise.reject(new TypeError("offline"));
    expect(await loadShare(TOKEN)).toBe("failed");
  });
});

describe("reporting a shared list", () => {
  const field = (name: string) =>
    container.querySelector<HTMLInputElement>(`[name="${name}"]`);
  const fill = (name: string, value: string) =>
    act(async () => {
      const element = field(name)!;
      const setter = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(element),
        "value",
      )!.set!;
      setter.call(element, value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const pick = (reason: string) =>
    click(container.querySelector<HTMLElement>(`[value="${reason}"]`));
  const submit = () =>
    act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
  const open = async () => {
    await act(async () =>
      root.render(createElement(ReportList, { token: TOKEN })),
    );
    await click(button("Report this list"));
  };

  it("needs only a reason for a broken rule", async () => {
    await open();
    await pick("offensive");
    expect(field("details")!.required).toBe(false);
    expect(field("name")).toBeNull();
    expect(field("goodFaith")).toBeNull();
    await submit();
    expect(sent).toEqual([
      {
        url: expect.stringMatching(new RegExp(`/api/shares/${TOKEN}/reports$`)),
        body: { reason: "offensive", language: "en" },
      },
    ]);
    expect(container.textContent).toContain("Thank you");
    expect(container.querySelector("form")).toBeNull();
  });

  it("asks what section 8 of the terms requires for illegal content", async () => {
    await open();
    await pick("illegal");
    for (const name of ["details", "name", "email", "goodFaith"])
      expect(field(name)!.required).toBe(true);
    await fill("details", "It names me.");
    await fill("name", "Max");
    await fill("email", "max@example.org");
    await click(field("goodFaith"));
    await submit();
    expect(sent[0].body).toEqual({
      reason: "illegal",
      details: "It names me.",
      name: "Max",
      email: "max@example.org",
      goodFaith: true,
      language: "en",
    });
  });

  it("promises a confirmation only when one is sent", async () => {
    for (const confirmation of [true, false]) {
      respond = () => Response.json({ confirmation });
      await open();
      await pick("other");
      await fill("email", "max@example.org");
      await submit();
      expect(container.textContent).toContain(
        confirmation
          ? "You get a confirmation by email"
          : "There is no confirmation this time",
      );
      await act(async () => root.unmount());
      root = createRoot(container);
    }
  });

  it("lets somebody report child abuse without a name or an address", async () => {
    await open();
    await pick("child-abuse");
    expect(field("details")!.required).toBe(true);
    expect(field("goodFaith")!.required).toBe(true);
    expect(field("name")).toBeNull();
    expect(field("email")!.required).toBe(false);
  });

  it("keeps what was typed when it could not be sent, and says why", async () => {
    await open();
    await pick("other");
    await fill("details", "Something is off.");
    for (const [status, text] of [
      [500, "couldn't be sent"],
      [429, "tomorrow"],
      [404, "isn't online any more"],
    ] as const) {
      respond = () => new Response(null, { status });
      await submit();
      expect(container.querySelector("[role=alert]")!.textContent).toContain(
        text,
      );
      expect(field("details")!.value).toBe("Something is off.");
    }
  });
});
