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

import type { Session } from "@playcounter/shared";
import { packSavedText } from "@playcounter/core/packedSessions";
import { AUTOMATIC_BACKUP_STORAGE_KEY } from "../automaticBackups";
import { LIVE_STORAGE_KEY, STORAGE_KEY } from "../persistence";
import { DEFAULT_API_ENDPOINT } from "../store";
import {
  checkVisitAtStart,
  endVisit,
  PARKED_KEYS,
  parkForVisit,
  trustedVisitEndpoint,
} from "./visit";
import { isVisiting, visitDatabase } from "@playcounter/core/account/visitFlag";

/** What Rust holds: the owner's storage aside, the visit's mark, a kept
 *  sign-out. */
let parked: string | null;
let marked: boolean;
let kept: string | null;
let token: string | null;
/** Requests to the account server, by address and token. */
let signOuts: { url: string; token: string | null }[];
let serverAnswers: "ok" | "offline";
/** Rust cannot put the folders aside, or cannot bring them back. */
let parkFails: boolean;
let unparkFails: boolean;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  parked = null;
  marked = false;
  kept = null;
  token = null;
  signOuts = [];
  serverAnswers = "ok";
  parkFails = false;
  unparkFails = false;
  relaunchMock.mockReset();
  invokeMock.mockReset();
  invokeMock.mockImplementation(async (command: string, args?: Record<string, string>) => {
    switch (command) {
      case "visit_status":
        return { parked: parked !== null, marked };
      case "visit_park":
        if (parked !== null) throw new Error("A visit is already on this PC.");
        // Rust puts back what it moved: nothing is aside after this.
        if (parkFails) throw new Error("Access is denied.");
        parked = args!.state;
        marked = true;
        return null;
      case "visit_parked_state":
        return parked;
      case "visit_unpark":
        if (unparkFails) throw new Error("Access is denied.");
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
  localStorage.setItem("playcounter:computer-name", "HOST-PC");
}

/** The visit, as the guest's sign-in leaves it. */
async function visiting(apiEndpoint = "https://api.playcounter.app") {
  ownersPc();
  await parkForVisit();
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      sessions: ["guest's"],
      settings: { apiEndpoint },
    }),
  );
  localStorage.setItem("playcounter:account", JSON.stringify({ visit: true }));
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
      {
        url: "https://api.playcounter.app/api/account/sign-out",
        token: "guest-token",
      },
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
    expect(localStorage.getItem("playcounter:computer-name")).toBe("HOST-PC");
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
      endpoint: "https://api.playcounter.app",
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

  it("restores a guest whose visit marker went missing without opening the guest library", async () => {
    await visiting();
    localStorage.removeItem("playcounter:visit");
    expect(await checkVisitAtStart()).toBe("ended");
    expect(localStorage.getItem("playcounter:account")).toBeNull();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ sessions: ["owner's"] });
  });

  it("blocks an orphaned guest session even without a visit marker", async () => {
    await visiting();
    localStorage.removeItem("playcounter:visit");
    parked = null;
    marked = false;
    await expect(checkVisitAtStart()).rejects.toThrow("Missing parked visit");
    expect(invokeMock).not.toHaveBeenCalledWith("visit_unpark");
  });

  it("never resumes an interrupted restore on a same-process reload", async () => {
    await visiting();
    const saved = parked;
    parked = "{";
    await expect(endVisit()).rejects.toThrow();
    await expect(checkVisitAtStart()).rejects.toThrow();
    parked = saved;
    expect(await checkVisitAtStart()).toBe("ended");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ sessions: ["owner's"] });
  });

  it("tells the server about a visit that ended offline, and then forgets it", async () => {
    kept = JSON.stringify({
      token: "guest-token",
      endpoint: "https://api.playcounter.app",
    });
    expect(await checkVisitAtStart()).toBe("none");
    await vi.waitFor(() => expect(kept).toBeNull());
    expect(signOuts).toEqual([
      {
        url: "https://api.playcounter.app/api/account/sign-out",
        token: "guest-token",
      },
    ]);
  });

  it("keeps it for later while the server cannot be reached", async () => {
    kept = JSON.stringify({
      token: "guest-token",
      endpoint: "https://api.playcounter.app",
    });
    serverAnswers = "offline";
    expect(await checkVisitAtStart()).toBe("none");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(kept).not.toBeNull();
  });

  it("ignores an untrusted saved apiEndpoint and never sends the bearer token there", async () => {
    await visiting("https://attacker.example");

    await endVisit();

    expect(signOuts).toEqual([
      {
        url: `${DEFAULT_API_ENDPOINT.replace(/\/+$/, "")}/api/account/sign-out`,
        token: "guest-token",
      },
    ]);
  });

  it("forgets a kept sign-out whose endpoint is untrusted without sending the token", async () => {
    kept = JSON.stringify({
      token: "guest-token",
      endpoint: "https://attacker.example",
    });
    expect(await checkVisitAtStart()).toBe("none");
    await vi.waitFor(() => expect(kept).toBeNull());
    expect(signOuts).toEqual([]);
  });
});

describe("trustedVisitEndpoint", () => {
  it("accepts only the compiled default, production, and local loopback in local builds", () => {
    expect(
      trustedVisitEndpoint("https://api.playcounter.app/", {
        defaultEndpoint: "https://api.playcounter.app",
        stage: "prod",
      }),
    ).toBe("https://api.playcounter.app");

    expect(
      trustedVisitEndpoint("https://app-playcounter-api-test.azurewebsites.net", {
        defaultEndpoint: "https://app-playcounter-api-test.azurewebsites.net",
        stage: "test",
      }),
    ).toBe("https://app-playcounter-api-test.azurewebsites.net");

    expect(
      trustedVisitEndpoint("http://127.0.0.1:3003/", {
        defaultEndpoint: "http://localhost:3003",
        stage: "local",
      }),
    ).toBe("http://127.0.0.1:3003");

    for (const bad of [
      "https://attacker.example",
      "http://api.playcounter.app",
      "https://api.playcounter.app.evil.test",
      "https://user@api.playcounter.app",
      "https://api.playcounter.app/evil",
      "https://api.playcounter.app?x=1",
      "https://api.playcounter.app#frag",
      "https://api.playcounter.app:444",
      "http://localhost:3003",
      "https://app-playcounter-api-test.azurewebsites.net",
      "javascript:alert(1)",
      "",
      null,
    ]) {
      expect(
        trustedVisitEndpoint(bad, {
          defaultEndpoint: "https://api.playcounter.app",
          stage: "prod",
        }),
      ).toBeNull();
    }
  });
});

// docs/account-merge-plan.md, B4: "a failed step never costs the owner
// anything".
describe("a step of a visit fails", () => {
  const ownersSessions = () =>
    (JSON.parse(localStorage.getItem(STORAGE_KEY)!) as { sessions: string[] })
      .sessions;
  /** The owner plays on after their PlayCounter came back. */
  const ownerPlays = () =>
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ sessions: ["owner's", "played after the visit"] }),
    );

  it("a visit that cannot start leaves the owner's storage as it is", async () => {
    ownersPc();
    parkFails = true;

    await expect(parkForVisit()).rejects.toThrow();

    expect(ownersSessions()).toEqual(["owner's"]);
    expect(localStorage.getItem("playcounter.watchFolders")).toBe(
      "owner's folders",
    );
    expect(isVisiting()).toBe(false);
    expect(parked).toBeNull();
  });

  /** The owner has a long history: their library is saved packed. */
  function ownersLongHistory() {
    ownersPc();
    const text = packSavedText({
      sessions: [{ id: 1, note: "owner's" }] as unknown as Session[],
      settings: {},
    });
    localStorage.setItem(STORAGE_KEY, text);
    return text;
  }

  it("brings a packed library back as it was, at the sign-out", async () => {
    const text = ownersLongHistory();
    await parkForVisit();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: ["guest's"] }));
    await endVisit();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(text);
  });

  it("brings a packed library back when a restart interrupts the visit", async () => {
    const text = ownersLongHistory();
    await parkForVisit();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessions: ["guest's"] }));
    marked = false;
    expect(await checkVisitAtStart()).toBe("ended");
    expect(localStorage.getItem(STORAGE_KEY)).toBe(text);
  });

  it("refuses to start with a damaged packed library", async () => {
    const text = ownersLongHistory().slice(0, -3);
    localStorage.setItem(STORAGE_KEY, text);
    await expect(parkForVisit()).rejects.toThrow();
    expect(parked).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(text);
  });

  it("refuses to start with an unreadable owner save", async () => {
    ownersPc();
    localStorage.setItem(STORAGE_KEY, "{");
    await expect(parkForVisit()).rejects.toThrow();
    expect(parked).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("{");
    expect(isVisiting()).toBe(false);
  });

  it("puts the owner's storage back once: an end that could not finish at sign-out does not undo what the owner plays after it", async () => {
    await visiting();
    unparkFails = true;

    // The folders could not be brought back: the storage is, and
    // PlayCounter starts again all the same.
    await expect(endVisit()).rejects.toThrow();
    expect(ownersSessions()).toEqual(["owner's"]);
    expect(isVisiting()).toBe(false);
    expect(relaunchMock).toHaveBeenCalledOnce();
    expect(parked).not.toBeNull();

    // A previous version still let the owner play after a failed retry.
    // Preserve those edits even though a new failure blocks startup.
    marked = false;
    relaunchMock.mockReset();
    await expect(checkVisitAtStart()).rejects.toThrow();
    expect(relaunchMock).not.toHaveBeenCalled();
    ownerPlays();

    // The start after that brings the folders back, and leaves the storage.
    unparkFails = false;
    expect(await checkVisitAtStart()).toBe("ended");
    expect(ownersSessions()).toEqual(["owner's", "played after the visit"]);
    expect(parked).toBeNull();
  });

  it("clears nothing when the owner's storage is in place and a copy still waits aside", async () => {
    // A start of a visit that stopped halfway and could not be undone: the
    // storage never became a visit's.
    ownersPc();
    parked = JSON.stringify({
      [STORAGE_KEY]: JSON.stringify({ sessions: ["an older copy"] }),
    });
    ownerPlays();

    expect(await checkVisitAtStart()).toBe("ended");

    expect(ownersSessions()).toEqual(["owner's", "played after the visit"]);
    expect(localStorage.getItem("playcounter.watchFolders")).toBe(
      "owner's folders",
    );
    expect(parked).toBeNull();
  });

  it("clears nothing without a copy to put back", async () => {
    await visiting();
    marked = false;
    // The copy is gone; Rust has nothing to hand over.
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "visit_status") return { parked: true, marked: false };
      return null;
    });

    await expect(checkVisitAtStart()).rejects.toThrow();
    await expect(checkVisitAtStart()).rejects.toThrow();
    expect(isVisiting()).toBe(true);
    expect(invokeMock).not.toHaveBeenCalledWith("visit_unpark");
    expect(ownersSessions()).toEqual(["guest's"]);
  });
});

it.each(["{", "null", "[]", '{"playcounter:v1":"{"}', '{"playcounter:v1":35}'])(
  "preserves the marker and retries a damaged owner snapshot %s",
  async (damaged) => {
    await visiting();
    const saved = parked;
    marked = false;
    parked = damaged;
    await expect(checkVisitAtStart()).rejects.toThrow();
    expect(isVisiting()).toBe(true);
    expect(parked).toBe(damaged);
    parked = saved;
    expect(await checkVisitAtStart()).toBe("ended");
    expect(await checkVisitAtStart()).toBe("none");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ sessions: ["owner's"] });
  },
);

it("fails closed when the status cannot be read or the parked directory is missing", async () => {
  await visiting();
  invokeMock.mockRejectedValueOnce(new Error("read error"));
  await expect(checkVisitAtStart()).rejects.toThrow();
  parked = null;
  marked = false;
  await expect(checkVisitAtStart()).rejects.toThrow();
  expect(isVisiting()).toBe(true);
  expect(relaunchMock).not.toHaveBeenCalled();
});

it("keeps the owner's Official List draft private and restores it after a visit", async () => {
  const { officialLists } = await import("../officialLists/bundledLists");
  const { saveDraft, readDraft } = await import("../officialLists/listPage");
  const { emptyResult, moveGame } =
    await import("@playcounter/core/onlineList");
  const list = officialLists[0];
  const owner = moveGame(emptyResult(list), 0, 0);
  expect(saveDraft(list, owner)).toBe(true);
  await visiting();
  expect.soft(readDraft(list)).toBeNull();
  saveDraft(list, moveGame(emptyResult(list), 0, 1));
  await endVisit();
  expect(readDraft(list)).toEqual(owner);
});

it("does the same with what the owner picked last in the quick add box", async () => {
  const key = "playcounter:quick-add-choice";
  localStorage.setItem(key, "owner's choice");
  await visiting();
  expect(localStorage.getItem(key)).toBeNull();
  await endVisit();
  expect(localStorage.getItem(key)).toBe("owner's choice");
});
