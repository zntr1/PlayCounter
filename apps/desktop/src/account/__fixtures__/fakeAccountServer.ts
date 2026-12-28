import type {
  AccountCard,
  AccountHolds,
  AccountRecord,
  AccountRecordChange,
  AccountRecordsPushResponse,
  AccountRecordsResponse,
  AccountResponse,
} from "@playcounter/shared";
import {
  AccountApiError,
  type AccountApi,
} from "@playcounter/core/account/api";
import { recordWithoutNotes } from "@playcounter/core/account/records";

/* The account server's rules, small enough to read at a glance, for tests of
   the desktop's sync: a change is taken only on top of the version the
   server has; "everything after N" in pages; the newest PlayCounter that
   synced is the least the account needs; software time an account does
   not hold is deleted and not kept; one record over 100,000 bytes or with a
   NUL character refuses the whole request. The real ones are tested in the
   backend (accounts.test.ts). */

const SOFTWARE_TIME = "tool-time";
/** As the backend's routes: an escaped NUL in the JSON text of a record. */
const ESCAPED_NUL = /(?<!\\)(?:\\\\)*\\u0000/;
const MAX_RECORD_BYTES = 100_000;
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
    /** What the player chose that the account holds; null: not chosen. */
    holds: null as AccountHolds | null,
    /** The player's choice arrives. As the real server: what the account no
     *  longer holds goes at once, record by record: notes out of their
     *  records, software time with its records. */
    setHolds(holds: AccountHolds) {
      server.holds = holds;
      if (!holds.notes) {
        for (const record of [...records.values()].sort(
          (left, right) => left.version - right.version,
        )) {
          if (record.deleted) continue;
          const { kind, key } = record;
          const content = recordWithoutNotes(kind, record.content);
          if (!content) continue;
          version += 1;
          records.set(id({ kind, key }), {
            kind,
            key,
            version,
            deleted: false,
            content,
          });
        }
      }
      if (holds.softwareTime) return;
      const counts = [...records.values()]
        .filter((record) => record.kind === SOFTWARE_TIME && !record.deleted)
        .sort((left, right) => left.version - right.version);
      for (const { kind, key } of counts) {
        version += 1;
        records.set(id({ kind, key }), { kind, key, version, deleted: true });
      }
    },
    get version() {
      return version;
    },
    /** Everything the server holds now, as a backup of its database has it. */
    backup() {
      return { records: new Map(records), version };
    },
    /** The database is restored from a backup: every account is back at
     *  that state, and versions are given out from there again. */
    restore(backup: { records: Map<string, AccountRecord>; version: number }) {
      records.clear();
      for (const [key, record] of backup.records) records.set(key, record);
      version = backup.version;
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
              since: "2026-08-25T09:36:36.527Z",
              card: server.card,
              holds: server.holds,
              title: null,
            },
            device: {
              id: pc,
              name: pc,
              installUuid: pc,
              kind: "pc",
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
          // One record the server cannot store refuses the whole request.
          for (const change of changes) {
            if ("deleted" in change) continue;
            const json = JSON.stringify(change.content);
            if (ESCAPED_NUL.test(json)) {
              throw new AccountApiError(
                400,
                "Content must not hold a NUL character.",
              );
            }
            if (new TextEncoder().encode(json).length > MAX_RECORD_BYTES) {
              throw new AccountApiError(
                413,
                "A record holds at most 100000 bytes.",
                { code: "record-too-large" },
              );
            }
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
            // Software time the account does not hold is not kept.
            const refused =
              kind === SOFTWARE_TIME && server.holds?.softwareTime === false;
            records.set(
              id(change),
              "deleted" in change || refused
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
          return {
            results,
            version,
            holds: server.holds,
          } satisfies AccountRecordsPushResponse;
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
            holds: server.holds,
          } satisfies AccountRecordsResponse;
        },
      };
    },
  };
  return server;
}
