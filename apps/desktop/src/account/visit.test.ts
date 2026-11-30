// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* docs/visit-mode-plan.md (Phil, 2026-11-30): a visit puts the owner's
   PlayCounter aside and brings it back when it ends: at sign-out, at the next
   start of PlayCounter, or when another device removed the visit. */

const { invokeMock, relaunchMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  relaunchMock: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
  isTauri: () => true,
}));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: relaunchMock }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "1.8.0" }));

import { AUTOMATIC_BACKUP_STORAGE_KEY } from "../automaticBackups";
import { LIVE_STORAGE_KEY, STORAGE_KEY } from "../persistence";
import {
  checkVisitAtStart,
  endVisit,
  PARKED_KEYS,
  parkForVisit,
} from "./visit";
import { isVisiting, visitDatabase } from "./visitFlag";

/** What Rust holds: the owner's storage aside, the visit's mark, a kept
 *  sign-out. */
let parked: string | null;
let marked: boolean;
let kept: string | null;
let token: string | null;
/** Requests to the account server, by address and token. */
let signOuts: { url: string; token: string | null }[];
let serverAnswers: "ok" | "offline";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  parked = null;
  marked = false;
  kept = null;
  token = null;
  signOuts = [];
  serverAnswers = "ok";
  relaunchMock.mockReset();
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string, args?: Record<string, string>) => {
    switch (command) {
      case "visit_status":
        return { parked: parked !== null, marked };
      case "visit_park":
        if (parked !== null) throw new Error("A visit is already on this PC.");
        parked = args!.state;
        marked = true;
        return null;
      case "visit_parked_state":
        return parked;
      case "visit_unpark":
        parked = null;
        marked = false;
        token = null;
        return null;
      case "account_token_load":
        return token;
      case "visit_keep_sign_out":
        kept = args!.kept;
        return null;
      case "visit_kept_sign_out":
        return kept;
      case "visit_forget_sign_out":
        kept = null;
        return null;
      default:
        return null;
    }
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (serverAnswers === "offline") throw new TypeError("Failed to fetch");
      const headers = (init?.headers ?? {}) as Record<string, string>;
      signOuts.push({
        url,
        token: headers.authorization?.replace("Bearer ", "") ?? null,
      });
      return new Response(null, { status: 204 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The owner's PlayCounter, as their storage holds it. */
function ownersPc() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: ["owner's"] }));
  localStorage.setItem(LIVE_STORAGE_KEY, "owner's live");
  localStorage.setItem("playcounter:account-ended", "owner's ended sign-in");
  localStorage.setItem("playcounter.watchFolders", "owner's folders");
  localStorage.setItem(AUTOMATIC_BACKUP_STORAGE_KEY, "the PC's backup settings");
}

/** The visit, as the guest's sign-in leaves it. */
async function visiting() {
  ownersPc();
  await parkForVisit();
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      sessions: ["guest's"],
      settings: { apiEndpoint: "https://api.example" },
    }),
  );
  localStorage.setItem("playcounter:account", "guest's session");
  token = "guest-token";
}

describe("starting a visit", () => {
  it("puts the owner's storage aside, and keeps the PC's own", async () => {
    ownersPc();
    await parkForVisit();

    const aside = JSON.parse(parked!) as Record<string, string>;
    expect(aside[STORAGE_KEY]).toBe(JSON.stringify({ sessions: ["owner's"] }));
    expect(aside[LIVE_STORAGE_KEY]).toBe("owner's live");
    expect(aside["playcounter:account-ended"]).toBe("owner's ended sign-in");
    expect(aside["playcounter.watchFolders"]).toBe("owner's folders");
    for (const key of PARKED_KEYS) expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(AUTOMATIC_BACKUP_STORAGE_KEY)).toBe(
      "the PC's backup settings",
    );
    expect(isVisiting()).toBe(true);
  });

  it("gives the visit databases of its own, so the owner's stay as they were", async () => {
    expect(visitDatabase("playcounter-account")).toBe("playcounter-account");
    ownersPc();
    await parkForVisit();
    expect(visitDatabase("playcounter-account")).toBe(
      "playcounter-account-visit",
    );
  });
});

describe("ending a visit", () => {
  it("at sign-out tells the server, erases the guest's, brings the owner's back and starts again", async () => {
    await visiting();

    await endVisit();

    expect(signOuts).toEqual([
      { url: "https://api.example/api/account/sign-out", token: "guest-token" },
    ]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      sessions: ["owner's"],
    });
    expect(localStorage.getItem("playcounter.watchFolders")).toBe(
      "owner's folders",
    );
    expect(localStorage.getItem("playcounter:account")).toBeNull();
    expect(localStorage.getItem(AUTOMATIC_BACKUP_STORAGE_KEY)).toBe(
      "the PC's backup settings",
    );
    expect(isVisiting()).toBe(false);
    expect(parked).toBeNull();
    expect(relaunchMock).toHaveBeenCalledOnce();
  });

  it("offline keeps the sign-in sealed only to tell the server later, and still erases everything", async () => {
    await visiting();
    serverAnswers = "offline";

    await endVisit();

    expect(JSON.parse(kept!)).toEqual({
      token: "guest-token",
      endpoint: "https://api.example",
    });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      sessions: ["owner's"],
    });
    expect(relaunchMock).toHaveBeenCalledOnce();
  });

  it("removed from another device does not ask the server again", async () => {
    await visiting();
    await endVisit({ serverTold: true });
    expect(signOuts).toEqual([]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      sessions: ["owner's"],
    });
  });
});

describe("the next start of PlayCounter", () => {
  it("ends a visit: the mark of the run that started it is gone", async () => {
    await visiting();
    // PlayCounter was closed and opened again.
    marked = false;

    expect(await checkVisitAtStart()).toBe("ended");
    expect(signOuts).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      sessions: ["owner's"],
    });
    expect(relaunchMock).toHaveBeenCalledOnce();
  });

  it("does not end it when only the window was loaded again", async () => {
    await visiting();
    expect(await checkVisitAtStart()).toBe("visiting");
    expect(signOuts).toEqual([]);
    expect(relaunchMock).not.toHaveBeenCalled();
  });

  it("tells the server about a visit that ended offline, and then forgets it", async () => {
    kept = JSON.stringify({ token: "guest-token", endpoint: "https://api.example" });
    expect(await checkVisitAtStart()).toBe("none");
    await vi.waitFor(() => expect(kept).toBeNull());
    expect(signOuts).toEqual([
      { url: "https://api.example/api/account/sign-out", token: "guest-token" },
    ]);
  });

  it("keeps it for later while the server cannot be reached", async () => {
    kept = JSON.stringify({ token: "guest-token", endpoint: "https://api.example" });
    serverAnswers = "offline";
    expect(await checkVisitAtStart()).toBe("none");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(kept).not.toBeNull();
  });
});
