// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

// Who this PC is signed in as is read again whenever the window loads: at a
// start of PlayCounter, and after the account's library was loaded (the
// window loads again then).

const guest = {
  accountId: "account-1",
  email: "phil@example.com",
  displayName: "Phil",
  since: "2026-11-22T10:00:00.000Z",
  deviceId: "device-bang",
  deviceName: "PCBANG-23",
};

/** The window loads again: the module reads the saved sign-in anew. */
async function afterTheWindowLoadedAgain() {
  vi.resetModules();
  return (await import("./session")).useAccount.getState().session;
}

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe("the sign-in after the window loaded again", () => {
  // Found in the real app on 2026-12-01: a visit loads the account's library
  // and the window loads again. After that the app no longer knew it was on
  // a visit: no notice, no "Visit" tag, and Sign out offered to keep the
  // guest's library on the owner's PC (docs/visit-mode-plan.md).
  it("is still a visit when it was one", async () => {
    const { setAccountSession } = await import("./session");
    setAccountSession({ ...guest, visit: true });

    expect(await afterTheWindowLoadedAgain()).toMatchObject({
      email: "phil@example.com",
      deviceName: "PCBANG-23",
      visit: true,
    });
  });

  it("is no visit when it was none", async () => {
    const { setAccountSession } = await import("./session");
    setAccountSession(guest);

    const session = await afterTheWindowLoadedAgain();
    expect(session).toMatchObject({ email: "phil@example.com" });
    expect(session?.visit).toBeUndefined();
  });

  it("keeps what the account holds, the title and the notes still to take out", async () => {
    const { setAccountSession } = await import("./session");
    setAccountSession({
      ...guest,
      holds: { notes: false, softwareTime: true },
      title: "early",
      notesToTakeOut: true,
      picture: "https://images.example/hades.jpg",
    });

    expect(await afterTheWindowLoadedAgain()).toEqual({
      ...guest,
      holds: { notes: false, softwareTime: true },
      title: "early",
      notesToTakeOut: true,
      picture: "https://images.example/hades.jpg",
    });
  });
});
