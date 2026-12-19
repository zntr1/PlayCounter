// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { useAppStore } from "../store";
import { useAccount } from "../account/session";
import { usePlayerCard } from "../account/playerCardStore";
import { refreshLibrary, signOut, useWebLibrary } from "./library";
import { keepRecords, keptRecords } from "./recordCache";
import { signIn, webOwner, webServer } from "./webAccount";

vi.mock("./recordCache", () => ({
  keptRecords: vi.fn(async () => ({
    records: [],
    version: 0,
    holds: null,
    copyAt: null,
  })),
  keepRecords: vi.fn(),
  forgetRecords: vi.fn(async () => {}),
}));

async function login(id: string) {
  const createdAt = "2026-11-01T10:00:00Z";
  const profile = {
    account: {
      id,
      email: id + "@example.invalid",
      displayName: id,
      createdAt,
      since: createdAt,
      card: null,
      holds: null,
      title: null,
    },
    device: {
      id: "browser",
      name: "Browser",
      kind: "web" as const,
      installUuid: "test",
      createdAt,
      lastSeenAt: createdAt,
    },
  };
  vi.spyOn(webServer, "finishSignIn").mockResolvedValue({
    ...profile,
    token: "same-token-for-test",
    created: false,
  });
  vi.spyOn(webServer, "account").mockResolvedValue({
    ...profile,
    devices: [profile.device],
    minAppVersion: null,
    records: { version: 3, count: 1, bytes: 42 },
  });
  vi.spyOn(webServer, "contributions").mockRejectedValue(new Error("offline"));
  vi.spyOn(webServer, "signOut").mockResolvedValue(null);
  await signIn(profile.account.email, "123456");
}

afterEach(async () => {
  await signOut();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
});

it.each(["A", "B"])(
  "drops a late pull after sign-out and sign-in as %s",
  async (id) => {
    await login("A");
    const owner = webOwner();
    let resolvePull!: () => void;
    vi.spyOn(webServer, "pull").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePull = () =>
            resolve({ records: [], hasMore: false, version: 8, holds: null });
        }),
    );
    const refresh = refreshLibrary();
    await vi.waitFor(() => expect(resolvePull).toBeDefined());
    let finishLogout!: () => void;
    vi.mocked(webServer.signOut).mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLogout = () => resolve(null);
        }),
    );
    const ending = signOut();
    expect(webOwner()).toBeNull();
    await login(id);
    expect(webOwner()).not.toBe(owner);
    resolvePull();
    finishLogout();
    await Promise.all([ending, refresh]);
    expect(keepRecords).not.toHaveBeenCalled();
    expect(useAccount.getState().session?.accountId).toBe(id);
    expect(useWebLibrary.getState().loaded).toBe(false);
  },
);

it("keeps an unchanged library without reading all records a second time", async () => {
  await login("A");
  vi.mocked(keptRecords).mockResolvedValueOnce({
    version: 3,
    holds: null,
    copyAt: "2026-11-01T10:00:00Z",
    records: [],
  });
  const now = "2026-11-01T11:00:00Z";
  vi.mocked(keepRecords).mockResolvedValueOnce(now);
  vi.spyOn(webServer, "pull").mockResolvedValue({
    records: [],
    version: 3,
    hasMore: false,
    holds: null,
  });
  await refreshLibrary();
  expect(webServer.pull).toHaveBeenCalledWith(3);
  expect(keptRecords).toHaveBeenCalledTimes(1);
  expect(useWebLibrary.getState()).toMatchObject({
    loaded: true,
    offline: false,
    copyAt: now,
  });
});

it("loads an owned cache offline and clears it when another tab signs out", async () => {
  await login("A");
  vi.mocked(keptRecords).mockResolvedValueOnce({
    version: 3,
    holds: null,
    copyAt: new Date().toISOString(),
    records: [
      {
        kind: "session",
        key: "1",
        content: {
          gameName: "A's title",
          gameId: 1,
          source: "igdb",
          exeName: "A.exe",
          id: 1,
          startedAt: "2026-11-01T10:00:00Z",
          endedAt: "2026-11-01T10:01:00Z",
          durationSeconds: 60,
        },
      },
    ],
  });
  vi.mocked(webServer.account).mockRejectedValueOnce(new Error("offline"));
  await refreshLibrary();
  expect(keptRecords).toHaveBeenCalledWith(webOwner());
  expect(useWebLibrary.getState()).toMatchObject({
    loaded: true,
    offline: true,
  });
  expect(useAppStore.getState().recentSessions[0]?.gameName).toBe("A's title");
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage"));
  expect(useAppStore.getState().recentSessions).toEqual([]);
  expect(usePlayerCard.getState().card).toBeNull();
  expect(useAccount.getState().session).toBeNull();
});
