import type {
  AccountCard,
  AccountRecord,
  AccountRecordChange,
  AccountRecordsPushResponse,
  AccountRecordsResponse,
  AccountResponse,
} from "@playcounter/shared";
import { AccountApiError, type AccountApi } from "../api";

/* The account server's rules, small enough to read at a glance, for tests of
   the desktop's sync: a change is taken only on top of the version the
   server has; "everything after N" in pages; the newest PlayCounter that
   synced is the least the account needs. The real ones are tested in the
   backend (accounts.test.ts). */

const id = (value: { kind: string; key: string }) =>
  `${value.kind} ${value.key}`;
const numbers = (version: string) =>
  version.split("-")[0].split(".").map(Number);
const older = (left: string, right: string) => {
  const [a, b] = [numbers(left), numbers(right)];
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] < b[index];
  }
  return false;
};

export function fakeAccountServer(options: { pageRecords?: number } = {}) {
  const records = new Map<string, AccountRecord>();
  let version = 0;
  let minAppVersion: string | null = null;
  const server = {
    records,
    /** The numbers of the player's card, once a PC has sent them. */
    card: null as AccountCard | null,
    get version() {
      return version;
    },
    get minAppVersion() {
      return minAppVersion;
    },
    /** Every request a PC made, in order. */
    requests: [] as (
      | { pc: string; push: AccountRecordChange[] }
      | { pc: string; pull: number }
    )[],
    /** Set to make the next requests fail the way a real one can. */
    failing: null as null | "offline" | "signed-out" | "full",
    /** Lets this many more requests through, then starts `failing`. */
    failAfter: Infinity,
    /** Content of a record, for a look at what the account holds. */
    content(kind: string, key: string) {
      const record = records.get(id({ kind, key }));
      return record && !record.deleted ? record.content : undefined;
    },

    /** The server as one PC reaches it. */
    api(pc: string, appVersion = "1.8.0"): AccountApi {
      const reach = () => {
        if (server.failAfter > 0) {
          server.failAfter -= 1;
        } else if (server.failing === "offline") {
          throw new TypeError("Failed to fetch");
        } else if (server.failing === "signed-out") {
          throw new AccountApiError(401, "Sign in to use this.");
        }
      };
      const syncing = () => {
        reach();
        if (minAppVersion && older(appVersion, minAppVersion)) {
          throw new AccountApiError(426, "Update PlayCounter.", {
            code: "update-required",
            minAppVersion,
          });
        }
        if (!minAppVersion || older(minAppVersion, appVersion)) {
          minAppVersion = appVersion.split("-")[0];
        }
      };
      return {
        async account() {
          reach();
          const live = [...records.values()].filter(
            (record) => !record.deleted,
          );
          return {
            account: {
              id: "account-1",
              email: "phil@example.com",
              displayName: null,
              createdAt: "2026-11-22T10:00:00.000Z",
              card: server.card,
            },
            device: {
              id: pc,
              name: pc,
              installUuid: pc,
              createdAt: "2026-11-22T10:00:00.000Z",
              lastSeenAt: "2026-11-22T10:00:00.000Z",
            },
            devices: [],
            minAppVersion,
            records: { version, count: live.length, bytes: 0 },
          } satisfies AccountResponse;
        },
        async push(changes) {
          syncing();
          if (server.failing === "full" && server.failAfter <= 0) {
            throw new AccountApiError(413, "This account is full.", {
              code: "account-full",
            });
          }
          server.requests.push({ pc, push: changes });
          const results = changes.map((change) => {
            const { kind, key } = change;
            const stored = records.get(id(change));
            if ((stored?.version ?? 0) !== change.baseVersion) {
              return {
                kind,
                key,
                conflict: stored ?? { kind, key, version: 0, deleted: true },
              };
            }
            version += 1;
            records.set(
              id(change),
              "deleted" in change
                ? { kind, key, version, deleted: true }
                : {
                    kind,
                    key,
                    version,
                    deleted: false,
                    // As the wire does: a copy, absent fields dropped.
                    content: JSON.parse(JSON.stringify(change.content)),
                  },
            );
            return { kind, key, version };
          });
          return { results, version } satisfies AccountRecordsPushResponse;
        },
        async pull(after) {
          syncing();
          server.requests.push({ pc, pull: after });
          const newer = [...records.values()]
            .filter((record) => record.version > after)
            .sort((left, right) => left.version - right.version);
          const page = newer.slice(0, options.pageRecords ?? 500);
          return {
            records: page,
            version,
            hasMore: page.length < newer.length,
          } satisfies AccountRecordsResponse;
        },
      };
    },
  };
  return server;
}
