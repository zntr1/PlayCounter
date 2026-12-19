import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountApiError } from "@playcounter/core/account/api";
import { accountServer } from "./http";

// How the app talks to the account routes of the API (backend,
// accountRoutes.ts): the token and the PlayCounter version on every sync
// request, and the server's refusals as errors the sync can tell apart.

type Call = { url: string; init: RequestInit };

function answering(answer: (call: Call) => { status: number; body?: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const call = { url: String(input), init };
      calls.push(call);
      const { status, body } = answer(call);
      return new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    }),
  );
  return calls;
}

const server = (token: string | null = "token-of-this-pc") =>
  accountServer({
    endpoint: () => "https://api.example.test/",
    token: () => token,
    appVersion: () => "1.8.0",
  });
const header = (call: Call, name: string) =>
  new Headers(call.init.headers).get(name);

afterEach(() => vi.unstubAllGlobals());

describe("signing in", () => {
  it("asks for a code for an email address in the app's language, without a token", async () => {
    const calls = answering(() => ({ status: 204 }));
    await server(null).startSignIn("phil@example.com", "de");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      "https://api.example.test/api/account/sign-in/start",
    );
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      email: "phil@example.com",
      language: "de",
    });
    expect(header(calls[0], "authorization")).toBeNull();
  });

  it("signs in with the code and says which PC this is", async () => {
    const signIn = {
      token: "new-token",
      account: {
        id: "a1",
        email: "phil@example.com",
        displayName: null,
        createdAt: "2026-11-22T10:00:00.000Z",
      },
      device: {
        id: "d1",
        name: "DESKTOP",
        installUuid: "11111111-1111-4111-8111-111111111111",
        createdAt: "2026-11-22T10:00:00.000Z",
        lastSeenAt: "2026-11-22T10:00:00.000Z",
      },
      created: true,
    };
    const calls = answering(() => ({ status: 200, body: signIn }));
    const result = await server(null).finishSignIn({
      email: "phil@example.com",
      code: "123456",
      installUuid: "11111111-1111-4111-8111-111111111111",
      deviceName: "DESKTOP",
    });
    expect(result).toEqual(signIn);
    expect(calls[0].url).toBe(
      "https://api.example.test/api/account/sign-in/finish",
    );
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      email: "phil@example.com",
      code: "123456",
      installUuid: "11111111-1111-4111-8111-111111111111",
      deviceName: "DESKTOP",
    });
  });

  it("tells a wrong code from a server that offers no sign-in", async () => {
    answering(() => ({
      status: 401,
      body: {
        message: "This code is wrong or no longer valid.",
        code: "wrong-code",
      },
    }));
    await expect(
      server(null).finishSignIn({
        email: "phil@example.com",
        code: "000000",
        installUuid: "11111111-1111-4111-8111-111111111111",
        deviceName: "DESKTOP",
      }),
    ).rejects.toMatchObject({ status: 401, code: "wrong-code" });

    answering(() => ({
      status: 503,
      body: { message: "Sign-in is not set up.", code: "sign-in-unavailable" },
    }));
    await expect(
      server(null).startSignIn("phil@example.com", "en"),
    ).rejects.toMatchObject({ status: 503, code: "sign-in-unavailable" });
  });
});

describe("syncing", () => {
  it("sends the token and the PlayCounter version with the changes", async () => {
    const calls = answering(() => ({
      status: 200,
      body: {
        results: [{ kind: "setting", key: "theme", version: 1 }],
        version: 1,
      },
    }));
    const changes = [
      { kind: "setting", key: "theme", baseVersion: 0, content: "dark" },
    ];
    expect(await server().push(changes)).toEqual({
      results: [{ kind: "setting", key: "theme", version: 1 }],
      version: 1,
    });
    expect(calls[0].url).toBe("https://api.example.test/api/account/records");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ changes });
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
    expect(header(calls[0], "x-playcounter-version")).toBe("1.8.0");
  });

  it("asks for everything after a version, with the token and the version", async () => {
    const calls = answering(() => ({
      status: 200,
      body: { records: [], version: 12, hasMore: false },
    }));
    expect(await server().pull(12)).toEqual({
      records: [],
      version: 12,
      hasMore: false,
    });
    expect(calls[0].url).toBe(
      "https://api.example.test/api/account/records?after=12",
    );
    expect(calls[0].init.method ?? "GET").toBe("GET");
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
    expect(header(calls[0], "x-playcounter-version")).toBe("1.8.0");
  });

  it("reports 'update PlayCounter' with the version the account needs", async () => {
    answering(() => ({
      status: 426,
      body: {
        message: "Update PlayCounter to keep syncing with this account.",
        code: "update-required",
        minAppVersion: "2.0.0",
      },
    }));
    const error = await server()
      .pull(0)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AccountApiError);
    expect(error).toMatchObject({
      status: 426,
      code: "update-required",
      minAppVersion: "2.0.0",
    });
  });

  it("reports a sign-in the server no longer knows, and a full account", async () => {
    answering(() => ({
      status: 401,
      body: { message: "Sign in to use this." },
    }));
    await expect(server().account()).rejects.toMatchObject({ status: 401 });

    answering(() => ({
      status: 413,
      body: { message: "This account is full.", code: "account-full" },
    }));
    await expect(server().push([])).rejects.toMatchObject({
      status: 413,
      code: "account-full",
    });
  });

  it("does not take an unreachable server for an answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const error = await server()
      .pull(0)
      .catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(AccountApiError);
  });

  it("never sends a request that needs a token without one", async () => {
    const calls = answering(() => ({ status: 200, body: {} }));
    await expect(server(null).pull(0)).rejects.toMatchObject({ status: 401 });
    await expect(server(null).push([])).rejects.toMatchObject({ status: 401 });
    await expect(server(null).account()).rejects.toMatchObject({ status: 401 });
    expect(calls).toEqual([]);
  });
});

describe("the player's name and the account's PCs", () => {
  it("sets the name on the card and takes it away", async () => {
    const calls = answering(() => ({
      status: 200,
      body: {
        id: "a1",
        email: "phil@example.com",
        displayName: "Phil",
        createdAt: "2026-11-22T10:00:00.000Z",
      },
    }));
    expect((await server().rename("Phil")).displayName).toBe("Phil");
    await server().rename(null);
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ["PATCH", "https://api.example.test/api/account"],
      ["PATCH", "https://api.example.test/api/account"],
    ]);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      displayName: "Phil",
    });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({
      displayName: null,
    });
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
  });

  it("sends the numbers of the player's card", async () => {
    const card = { games: 251, playtimeSeconds: 4_622_400, sessions: 3_912 };
    const calls = answering(() => ({
      status: 200,
      body: {
        id: "a1",
        email: "phil@example.com",
        displayName: null,
        createdAt: "2026-11-22T10:00:00.000Z",
        card,
      },
    }));
    expect((await server().updateCard(card)).card).toEqual(card);
    expect([calls[0].init.method, calls[0].url]).toEqual([
      "PATCH",
      "https://api.example.test/api/account",
    ]);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ card });
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
  });

  it("removes a PC by its id", async () => {
    const calls = answering(() => ({ status: 204 }));
    await server().removeDevice("d2");
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ["DELETE", "https://api.example.test/api/account/devices/d2"],
    ]);
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
  });

  it("signs out all other PCs, with this PC's token", async () => {
    const calls = answering(() => ({ status: 204 }));
    await server().signOutOthers();
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ["POST", "https://api.example.test/api/account/sign-out-others"],
    ]);
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
  });
});

describe("signing out and deleting the account", () => {
  it("tells the server to sign out and runs the 2-step code delete with the token", async () => {
    const calls = answering(() => ({ status: 204 }));
    await server().signOut();
    await server().startAccountDelete("de");
    await server().deleteAccount("481526");
    expect(calls.map((call) => [call.init.method, call.url])).toEqual([
      ["POST", "https://api.example.test/api/account/sign-out"],
      ["POST", "https://api.example.test/api/account/delete/start"],
      ["POST", "https://api.example.test/api/account/delete/finish"],
    ]);
    expect(header(calls[0], "authorization")).toBe("Bearer token-of-this-pc");
    expect(header(calls[1], "authorization")).toBe("Bearer token-of-this-pc");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ language: "de" });
    expect(header(calls[2], "authorization")).toBe("Bearer token-of-this-pc");
    expect(JSON.parse(String(calls[2].init.body))).toEqual({ code: "481526" });
  });

  it("surfaces wrong-code and cooldown errors from account deletion routes", async () => {
    answering(() => ({
      status: 429,
      body: { message: "Code sent recently.", code: "code-sent-recently" },
    }));
    await expect(server().startAccountDelete("en")).rejects.toMatchObject({
      status: 429,
      code: "code-sent-recently",
    });

    answering(() => ({
      status: 400,
      body: {
        message: "This code is wrong or no longer valid.",
        code: "wrong-code",
      },
    }));
    await expect(server().deleteAccount("000000")).rejects.toMatchObject({
      status: 400,
      code: "wrong-code",
    });
  });
});
