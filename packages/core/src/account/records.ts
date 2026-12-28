import { readPhoneArchive, mergePhoneGame } from "../sessionArchive";
import type { AccountHolds } from "@playcounter/shared";
import { isVisiting } from "./visitFlag";
import { createTransferData } from "../transferData";

/* What an account holds, as records (docs/accounts-plan.md, "What lives in
   the account"). The rule is the backup's: the account holds what a backup
   file holds (createTransferData), cut into pieces so only what changed has
   to travel: one record per session, per game's journal. Of the settings
   the account holds the language and the formats (ACCOUNT_SETTINGS).

   Both directions work on saved data, the JSON form `playcounter:v1` and
   backup files have. Nothing here touches the running app.

   A field the app saves must be named below, as the account's or as this
   PC's. records.test.ts fails for a field that is not. */

export type AccountRecordValue = {
  kind: string;
  key: string;
  content: unknown;
};

type Entry = Record<string, unknown>;

/**
 * An account that holds everything a player can choose: what it held before
 * there was a choice, and what a caller gets that names none.
 */
export const HOLDS_EVERYTHING: AccountHolds = {
  notes: true,
  softwareTime: true,
};

/** What a new account is set to until the player says otherwise: notes are
 *  what a player expects on every PC; which apps run when is not about games. */
export const NEW_ACCOUNT_HOLDS: AccountHolds = {
  notes: true,
  softwareTime: false,
};

/** The player's notes in an entry: fields of the entry, and the same fields
 *  of the entries of a list inside it (a game's playthroughs). */
type NoteParts = {
  fields: string[];
  inside?: { list: string; id: string; fields: string[] };
};

type EntryList = {
  kind: string;
  /** Null for an entry without a usable key: it is not sent. */
  key: (entry: Entry) => string | null;
  /** Where the entry has notes. They are in the account or stay on each PC,
   *  as the player chose (AccountHolds.notes). */
  notes?: NoteParts;
  /** Parts of an entry only this PC knows. Not sent; kept when the account's
   *  entry arrives. */
  local?: string[];
  /** The local parts of an entry this PC did not have. */
  whenNew?: (content: Entry) => Entry;
};

const text = (value: unknown) =>
  typeof value === "string" && value !== "" ? value : null;
const lowerText = (value: unknown) => text(value)?.toLowerCase() ?? null;
const numberText = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : null;
const joined = (separator: string, ...parts: (string | null)[]) =>
  parts.every((part) => part !== null) ? parts.join(separator) : null;

const EPOCH = "1970-01-01T00:00:00.000Z";

/** Saved lists: one record per entry. The keys are the ones the app already
 *  uses for these lists when it loads them (hydratePersistedState.ts). */
const ENTRY_LISTS: Record<string, EntryList> = {
  sessions: {
    kind: "session",
    key: (entry) => numberText(entry.id),
    notes: { fields: ["note"] },
  },
  personalShelves: { kind: "shelf", key: (entry) => text(entry.id) },
  // The player's own tier lists (ownTierList.ts, OWN_TIER_LIST_KIND).
  tierLists: { kind: "tier-list", key: (entry) => text(entry.id) },
  playcounterLibrary: {
    kind: "library",
    key: (entry) => joined("#", "igdb", numberText(entry.igdbId)),
  },
  libraryImports: {
    kind: "import",
    key: (entry) => joined(":", text(entry.provider), text(entry.externalId)),
  },
  gameMetadata: {
    kind: "game",
    key: (entry) => joined(":", text(entry.source), numberText(entry.id)),
  },
  exeCache: {
    kind: "file",
    key: (entry) => lowerText(entry.exeName),
    // When a file was last checked changes on every start: not worth a
    // sync. The time of an app that is not matched yet is counted by each PC
    // for itself (see PC_FIELDS, toolUsage).
    local: [
      "exePath",
      "folderRuntime",
      "runningSince",
      "fromBackup",
      "lastCheckedAt",
      "trackedSeconds",
      "countedElsewhere",
    ],
    whenNew: () => ({ lastCheckedAt: EPOCH }),
  },
  rejectedGameFiles: {
    kind: "rejected-file",
    key: (entry) =>
      joined(
        "|",
        lowerText(entry.exeName),
        joined(":", text(entry.source), numberText(entry.gameId)),
      ),
  },
  emulatorMappings: {
    kind: "emulator-game",
    key: (entry) => text(entry.contentKey),
    // Written on every scan while the game runs.
    local: ["lastSeenAt"],
    whenNew: (content) => ({ lastSeenAt: text(content.decidedAt) ?? EPOCH }),
  },
  knownEmulators: {
    kind: "emulator",
    key: (entry) => text(entry.emulatorId),
    local: ["lastSeenAt"],
    whenNew: (content) => ({ lastSeenAt: text(content.firstSeenAt) ?? EPOCH }),
  },
  emulatorObservations: {
    kind: "emulator-seen",
    key: (entry) => text(entry.key),
    local: [
      "runningSince",
      "trackedSeconds",
      "countedElsewhere",
      "openPlay",
      "earlierPlays",
    ],
  },
  awardedMilestones: { kind: "milestone", key: (entry) => text(entry.id) },
};

/** Lists whose order is the player's and has to be the same on every PC.
 *  A list travels entry by entry, and arrives in the order the entries last
 *  changed, so its order is a record of its own: kind "order", under the
 *  kind of the entries, holding their keys in order. */
const ORDERED_LISTS = ["personalShelves"];
export const ORDER_KIND = "order";

/** `items` with the entries `order` names first, in its order. The others
 *  keep their place behind them. The same list when nothing moves. */
function inOrder(items: unknown[], order: unknown, list: EntryList) {
  if (!Array.isArray(order)) return items;
  const place = new Map<unknown, number>();
  order.forEach((key, index) => place.set(key, index));
  const placeOf = (item: unknown) =>
    (isEntry(item) ? place.get(list.key(item)) : undefined) ?? Infinity;
  const sorted = items
    .map((item, index) => ({ item, index, at: placeOf(item) }))
    .sort((left, right) => left.at - right.at || left.index - right.index)
    .map(({ item }) => item);
  return sorted.every((item, index) => item === items[index]) ? items : sorted;
}

type EntryMap = { kind: string; local?: string[]; notes?: NoteParts };

/** Saved objects: one record per entry, under the entry's own key. */
const ENTRY_MAPS: Record<string, EntryMap> = {
  gameJournals: {
    kind: "journal",
    notes: {
      fields: ["note"],
      inside: { list: "playthroughs", id: "id", fields: ["note"] },
    },
  },
  playtimeAdjustments: { kind: "adjustment" },
  customCoverArt: { kind: "cover" },
  customHeroArt: { kind: "banner" },
  // The player's own names for their PCs (pcNames.ts).
  pcNames: { kind: "pc-name" },
};

/** Saved fields that are one value each. */
const VALUE_FIELDS = [
  "milestonesInitializedAt",
  "autoDetectedGameKeys",
  "tours",
  // What the player picked for their profile (account/profile.ts).
  "profile",
];

/** Totals of sessions this PC folded away (sessionPersistence.ts). They are
 *  numbers without sessions, so they travel as one record per PC. */
export const FOLDED_FIELDS = [
  "archivedSeconds",
  "archivedGameSeconds",
  "archivedConsoleSeconds",
  "archivedPhoneGames",
  "archivedPlaythroughSeconds",
  "archivedCounts",
];

/** Rebuilt from the milestones when a PC gets the account's data. */
const DERIVED_FIELDS = ["awardedMilestoneIds"];

/** A backup carries these, an account does not: with an account every PC
 *  keeps its own install id, and the server counts per install. */
const PC_FIELDS = [
  // Software time. Each PC counts its own and sends it as its own records
  // (TOOL_TIME_KIND). Nothing of another PC's count comes into this field.
  "toolUsage",
  "installUuid",
  "contributionOwnerUuid",
  "feedbackReplyCursor",
  "seenContributionStatus",
  "contributionCounts",
  "emulatorContributionCounts",
  // What the player removed here and the account does not know yet
  // (removedSessions.ts), and what an imported file brought (addedTotals.ts).
  "sessionRule",
  "removedSessions",
  "addedTotals",
  // Which sections are folded: how PlayCounter looks on this PC.
  "collapsedSections",
  // Memory lane's "Not played" answers: on this PC only (Phil's call,
  // docs/nostalgia-discover-plan.md).
  "memoryLaneNotPlayed",
];

/**
 * Software time, as a PC sends its own count: one record per program and
 * month, under the PC's install id. One record per program for all PCs
 * would lose time: each PC would write its count over the other's. A month,
 * so a record stays small however long a program is used.
 *
 * Key: `<install id>:<month or "carried">:<file name>`. "carried" is the
 * time from before the program was matched, which has no days.
 */
export const TOOL_TIME_KIND = "tool-time";
const CARRIED = "carried";

export function parseToolTimeKey(key: string) {
  const first = key.indexOf(":");
  const second = key.indexOf(":", first + 1);
  if (first <= 0 || second < 0) return null;
  const part = key.slice(first + 1, second);
  const exeKey = key.slice(second + 1);
  if (!exeKey || !(part === CARRIED || /^\d{4}-\d{2}$/.test(part))) return null;
  return { pc: key.slice(0, first).toLowerCase(), part, exeKey };
}

/** A program's count cut into its records, worked out once per count: the
 *  app makes a new object whenever a count changes (toolUsage.ts). */
const toolTimeParts = new WeakMap<object, Map<string, Entry>>();
function partsOfToolTime(usage: Entry) {
  let parts = toolTimeParts.get(usage);
  if (parts) return parts;
  parts = new Map();
  for (const [day, seconds] of Object.entries(
    isEntry(usage.days) ? usage.days : {},
  )) {
    const month = day.slice(0, 7);
    let part = parts.get(month);
    if (!part) parts.set(month, (part = { days: {} }));
    (part.days as Entry)[day] = seconds;
  }
  if (typeof usage.carriedSeconds === "number" && usage.carriedSeconds > 0) {
    parts.set(CARRIED, { carriedSeconds: usage.carriedSeconds });
  }
  toolTimeParts.set(usage, parts);
  return parts;
}

/**
 * `usage` (a PC's software time) with what the account has of this PC's own
 * count and the PC has not: a month it lost, the time from before a match.
 * What the PC holds stays as it is; it counts for itself. The same object
 * when nothing was lost.
 */
function withOwnToolTime(
  usage: unknown,
  records: ReadonlyMap<string, unknown> | undefined,
  installUuid: string | null,
) {
  if (!records || !installUuid) return usage;
  const held: Entry = isEntry(usage) ? usage : {};
  const next: Entry = { ...held };
  let restored = false;
  for (const [key, content] of records) {
    const parsed = parseToolTimeKey(key);
    if (!parsed || parsed.pc !== installUuid || !isEntry(content)) continue;
    const here = isEntry(next[parsed.exeKey])
      ? (next[parsed.exeKey] as Entry)
      : { days: {} };
    const days: Entry = isEntry(here.days) ? here.days : {};
    if (parsed.part === CARRIED) {
      if (here.carriedSeconds !== undefined) continue;
      if (typeof content.carriedSeconds !== "number") continue;
      next[parsed.exeKey] = { ...here, carriedSeconds: content.carriedSeconds };
    } else {
      if (Object.keys(days).some((day) => day.startsWith(parsed.part)))
        continue;
      if (!isEntry(content.days)) continue;
      next[parsed.exeKey] = { ...here, days: { ...days, ...content.days } };
    }
    restored = true;
  }
  return restored ? next : usage;
}

/**
 * A PC that was given a new install id (docs/account-merge-plan.md, B5) was
 * set up from the backup of the PC that keeps the former one. So part of
 * its software time is that PC's count, which the account holds under the
 * former id: sent again under the new id, it would count twice.
 *
 * `usage` without that part: a day the account holds under `formerInstall`
 * with the same time, and the time from before a match when it is the same.
 * A day with another time, or one the account lacks, this PC counted itself.
 * A program stays, with its path and art, also when none of its time is
 * this PC's. The same object when nothing was the other PC's.
 */
export function withoutCopiedToolTime(
  usage: unknown,
  records: Iterable<{ kind: string; key: string; content?: unknown }>,
  formerInstall: string,
) {
  if (!isEntry(usage)) return usage;
  const former = formerInstall.toLowerCase();
  let own: Entry | null = null;
  for (const { kind, key, content } of records) {
    if (kind !== TOOL_TIME_KIND || !isEntry(content)) continue;
    const parsed = parseToolTimeKey(key);
    if (!parsed || parsed.pc !== former) continue;
    const here = (own ?? usage)[parsed.exeKey];
    if (!isEntry(here)) continue;
    let mine = here;
    if (parsed.part === CARRIED) {
      if (
        typeof here.carriedSeconds === "number" &&
        here.carriedSeconds === content.carriedSeconds
      ) {
        const { carriedSeconds: _theirs, ...rest } = here;
        mine = rest;
      }
    } else if (isEntry(here.days) && isEntry(content.days)) {
      const theirs = content.days;
      const days = Object.entries(here.days).filter(
        ([day, seconds]) => theirs[day] !== seconds,
      );
      if (days.length < Object.keys(here.days).length) {
        mine = { ...here, days: Object.fromEntries(days) };
      }
    }
    if (mine === here) continue;
    own ??= { ...usage };
    own[parsed.exeKey] = mine;
  }
  return own ?? usage;
}

/** The settings the account holds: the language and how dates, times and
 *  playtimes are written. Every other setting belongs to the PC: how
 *  PlayCounter looks and behaves there, so each PC has its own view, theme,
 *  hotkeys and popups. A new setting stays on the PC unless it is named
 *  here. */
export const ACCOUNT_SETTINGS: ReadonlySet<string> = new Set([
  "language",
  "formatRegion",
  "clockFormat",
  "showDurationDays",
]);

const ACCOUNT_FIELDS = new Set([
  ...Object.keys(ENTRY_LISTS),
  ...Object.keys(ENTRY_MAPS),
  ...VALUE_FIELDS,
  ...FOLDED_FIELDS,
  ...DERIVED_FIELDS,
  "settings",
]);

// What createTransferData drops from a made-up save holding every field is
// what a backup leaves on the PC.
const backupLeavesOnPc = (field: string) =>
  !(field in createTransferData({ [field]: [] }));

/** Where a saved field lives; null for a field nobody has decided about. */
export function savedFieldHome(field: string): "account" | "pc" | null {
  if (ACCOUNT_FIELDS.has(field)) return "account";
  if (PC_FIELDS.includes(field) || backupLeavesOnPc(field)) return "pc";
  return null;
}

const isEntry = (value: unknown): value is Entry =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const entries = (value: unknown): Entry[] =>
  Array.isArray(value) ? value.filter(isEntry) : [];

/** An uploaded cover or banner is a file on this PC, shown through the asset
 *  protocol (http://asset.localhost on Windows, asset:// elsewhere). */
const isFileOnThisPc = (value: unknown) =>
  typeof value === "string" &&
  /^(https?:\/\/asset\.localhost\/|asset:)/i.test(value);

/** An ignored app: ignoring is this PC's decision. */
const isIgnored = (entry: Entry) => entry.state === "blacklisted";

/** On a visit only a game's file goes into the guest's account: the
 *  owner's programs are not the guest's business (docs/visit-mode-plan.md). */
const isKeptFromVisit = (entry: Entry) =>
  isVisiting() && !(entry.state === "matched" && entry.gameId !== undefined);

function without(entry: Entry, fields: string[] | undefined) {
  if (!fields?.length) return entry;
  const copy = { ...entry };
  for (const field of fields) delete copy[field];
  return copy;
}

/**
 * An entry of the account as a PC takes it: without the parts only a PC
 * knows. A PC never sends them, but whoever holds a sign-in of the account
 * can put anything into a record, so they are dropped on the way in too. A
 * path that came from the account would be asked for its icon and could
 * become a file to start.
 */
const fromAccount = (content: Entry, local: string[] | undefined) =>
  without(content, local);

/** What a PC never takes from the account: an app marked as ignored (that
 *  is each PC's own decision) and art that is a file (it is on the PC that
 *  made it, if anywhere). */
const notForThisPc = (field: string, content: unknown) =>
  (field === "exeCache" && isEntry(content) && isIgnored(content)) ||
  ((field === "customCoverArt" || field === "customHeroArt") &&
    isFileOnThisPc(content));

/** `entry` without the player's notes. The same entry when it has none. */
function withoutNotes(entry: Entry, notes: NoteParts | undefined): Entry {
  if (!notes) return entry;
  let stripped = without(entry, notes.fields);
  const inside = notes.inside;
  const list = inside && stripped[inside.list];
  if (inside && Array.isArray(list)) {
    stripped = {
      ...stripped,
      [inside.list]: list.map((item) =>
        isEntry(item) ? without(item, inside.fields) : item,
      ),
    };
  }
  return stripped;
}

const isNote = (value: unknown) =>
  value !== undefined && value !== null && value !== "";

/**
 * The content of a record of `kind` without the player's notes. Undefined
 * when it has none to take out. For a record a PC does not hold itself: the
 * ones it holds are sent without notes by a run.
 */
export function recordWithoutNotes(
  kind: string,
  content: unknown,
): Record<string, unknown> | undefined {
  const notes = (LIST_OF_KIND.get(kind)?.list ?? MAP_OF_KIND.get(kind)?.map)
    ?.notes;
  if (!notes || !isEntry(content)) return undefined;
  const inside = notes.inside;
  const list = inside && content[inside.list];
  const noted =
    notes.fields.some((field) => isNote(content[field])) ||
    (inside !== undefined &&
      Array.isArray(list) &&
      list.some(
        (item) =>
          isEntry(item) && inside.fields.some((field) => isNote(item[field])),
      ));
  return noted ? withoutNotes(content, notes) : undefined;
}

/** Whether saved data has any note of the player. */
export function hasNotes(saved: Record<string, unknown>) {
  for (const { kind, content } of recordsFromSaved(saved).values()) {
    if (recordWithoutNotes(kind, content)) return true;
  }
  return false;
}

/** `taken` with the notes this PC has in `here`: its own stay its own. */
function withOwnNotes(
  taken: Entry,
  here: Entry | undefined,
  notes: NoteParts,
): Entry {
  if (!here) return taken;
  const kept: Entry = { ...taken, ...only(here, notes.fields) };
  const inside = notes.inside;
  const list = inside && kept[inside.list];
  const own = inside && here[inside.list];
  if (inside && Array.isArray(list) && Array.isArray(own)) {
    kept[inside.list] = list.map((item) => {
      if (!isEntry(item)) return item;
      const mine = own.find(
        (candidate) =>
          isEntry(candidate) && candidate[inside.id] === item[inside.id],
      );
      return isEntry(mine) ? { ...item, ...only(mine, inside.fields) } : item;
    });
  }
  return kept;
}

/**
 * What a PC sends of an entry: without the parts only it knows, and without
 * the notes when the account does not hold them.
 */
function sentEntry(
  entry: Entry,
  parts: { local?: string[]; notes?: NoteParts },
  holds: AccountHolds,
) {
  const sent = without(entry, parts.local);
  return holds.notes ? sent : withoutNotes(sent, parts.notes);
}

/**
 * An entry of the account as this PC takes it (fromAccount), with the parts
 * only this PC knows from `here`. When the account does not hold notes, a
 * note in the record is dropped and this PC's own notes stay.
 */
function takenEntry(
  content: Entry,
  here: Entry | undefined,
  parts: { local?: string[]; notes?: NoteParts },
  holds: AccountHolds,
) {
  let taken = fromAccount(content, parts.local);
  if (!holds.notes && parts.notes) {
    taken = withOwnNotes(withoutNotes(taken, parts.notes), here, parts.notes);
  }
  return here ? { ...taken, ...only(here, parts.local) } : taken;
}

function only(entry: Entry, fields: string[] | undefined) {
  const picked: Entry = {};
  for (const field of fields ?? []) {
    if (entry[field] !== undefined) picked[field] = entry[field];
  }
  return picked;
}

export function recordId(kind: string, key: string) {
  return `${kind} ${key}`;
}

/** The kind and key an entry of a saved list has as a record; null for a
 *  field that is no such list, or an entry without a usable key. */
export function savedListRecord(field: string, entry: unknown) {
  const list = ENTRY_LISTS[field];
  if (!list || !isEntry(entry)) return null;
  const key = list.key(entry);
  return key === null ? null : { kind: list.kind, key };
}

/** The kind the entries of a saved object have as records (a game's
 *  journal, a correction); undefined for any other field. */
export function savedMapKind(field: string): string | undefined {
  return ENTRY_MAPS[field]?.kind;
}

/** What walking over saved data reports. */
export type SavedRecordVisitor = {
  /**
   * A record of the account. `source` is the saved entry it was made from,
   * the same object as long as the entry does not change, so a caller can
   * remember what it worked out for it; absent for plain values. `content`
   * builds what is sent.
   */
  record(
    kind: string,
    key: string,
    content: () => unknown,
    source: object | undefined,
  ): void;
  /** A record this PC has but keeps to itself: an app ignored here, a cover
   *  that is a file here. The account's record of that key is left alone. */
  heldBack?(kind: string, key: string): void;
};

/** Walks over a PC's saved data, record by record. */
export function eachSavedRecord(
  saved: Record<string, unknown>,
  visitor: SavedRecordVisitor,
  holds: AccountHolds = HOLDS_EVERYTHING,
) {
  for (const [field, list] of Object.entries(ENTRY_LISTS)) {
    for (const entry of entries(saved[field])) {
      const key = list.key(entry);
      if (key === null) continue;
      if (
        field === "exeCache" &&
        (isIgnored(entry) || isKeptFromVisit(entry))
      ) {
        visitor.heldBack?.(list.kind, key);
      } else {
        visitor.record(
          list.kind,
          key,
          () => sentEntry(entry, list, holds),
          entry,
        );
      }
    }
  }
  for (const field of ORDERED_LISTS) {
    const list = ENTRY_LISTS[field];
    const value = saved[field];
    const keys = entries(value)
      .map(list.key)
      .filter((key) => key !== null);
    // The list itself is the source: it is a new one whenever it changes.
    if (keys.length > 0) {
      visitor.record(ORDER_KIND, list.kind, () => keys, value as object);
    }
  }
  for (const [field, map] of Object.entries(ENTRY_MAPS)) {
    const values = saved[field];
    if (!isEntry(values)) continue;
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      if (isFileOnThisPc(value)) {
        visitor.heldBack?.(map.kind, key);
      } else if (isEntry(value)) {
        visitor.record(
          map.kind,
          key,
          () => sentEntry(value, map, holds),
          value,
        );
      } else {
        visitor.record(map.kind, key, () => value, undefined);
      }
    }
  }
  const settings = saved.settings;
  if (isEntry(settings)) {
    for (const [key, value] of Object.entries(settings)) {
      if (value === undefined || !ACCOUNT_SETTINGS.has(key)) continue;
      visitor.record("setting", key, () => value, undefined);
    }
  }
  for (const field of VALUE_FIELDS) {
    const value = saved[field];
    if (value !== undefined) {
      visitor.record("value", field, () => value, undefined);
    }
  }

  const installUuid = lowerText(saved.installUuid);
  if (holds.softwareTime && installUuid && isEntry(saved.toolUsage)) {
    for (const [exeKey, usage] of Object.entries(saved.toolUsage)) {
      if (!isEntry(usage)) continue;
      for (const [part, content] of partsOfToolTime(usage)) {
        visitor.record(
          TOOL_TIME_KIND,
          `${installUuid}:${part}:${exeKey.toLowerCase()}`,
          () => content,
          content,
        );
      }
    }
  }
  if (installUuid && hasFoldedTotals(saved)) {
    visitor.record(
      "folded",
      installUuid,
      () =>
        Object.fromEntries(
          FOLDED_FIELDS.filter((field) => saved[field] !== undefined).map(
            (field) => [field, saved[field]],
          ),
        ),
      undefined,
    );
  }
}

/** The account's records for a PC's saved data. */
export function recordsFromSaved(
  saved: Record<string, unknown>,
  holds: AccountHolds = HOLDS_EVERYTHING,
): Map<string, AccountRecordValue> {
  const records = new Map<string, AccountRecordValue>();
  eachSavedRecord(
    saved,
    {
      record(kind, key, content) {
        records.set(recordId(kind, key), { kind, key, content: content() });
      },
    },
    holds,
  );
  return records;
}

/** Whether this version knows a record of this kind and key. A PC never
 *  deletes a record it does not know: a newer PlayCounter wrote it. */
export function isKnownRecord(kind: string, key: string) {
  if (kind === "value") return VALUE_FIELDS.includes(key);
  if (kind === "setting") return ACCOUNT_SETTINGS.has(key);
  if (kind === ORDER_KIND) return orderedField(key) !== undefined;
  return KNOWN_KINDS.has(kind);
}

/** The list an order record is for, by the kind of its entries. */
const orderedField = (kind: string) =>
  ORDERED_LISTS.find((field) => ENTRY_LISTS[field].kind === kind);

const KNOWN_KINDS = new Set([
  ...Object.values(ENTRY_LISTS).map((list) => list.kind),
  ...Object.values(ENTRY_MAPS).map((map) => map.kind),
  "folded",
  TOOL_TIME_KIND,
]);

export function hasFoldedTotals(data: Record<string, unknown>) {
  return FOLDED_FIELDS.some((field) => {
    const value = data[field];
    return isEntry(value) ? Object.keys(value).length > 0 : Boolean(value);
  });
}

/** Adds numbers, and objects of numbers to any depth, into `total`. */
export function addInto(total: Entry, more: Entry) {
  for (const [key, value] of Object.entries(more)) {
    if (key === "archivedPhoneGames") {
      // Only duration adds up. A catalog id, title or cover belongs to one game.
      const games = readPhoneArchive(total[key]);
      for (const [id, row] of Object.entries(readPhoneArchive(value)))
        games[id] = mergePhoneGame(games[id], row);
      total[key] = games;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      const before = total[key];
      total[key] = (typeof before === "number" ? before : 0) + value;
    } else if (isEntry(value)) {
      const before = total[key];
      const inner = isEntry(before) ? before : {};
      total[key] = inner;
      addInto(inner, value);
    }
  }
}

/**
 * Saved data for a PC that takes the account's data: everything the account
 * holds, plus what only this PC knows, taken from `local` (its current saved
 * data). What `local` holds of the account's kinds is replaced.
 *
 * `foundHere`: whether a file was already found on this PC (a watched
 * folder). Another PC's Discovered apps stay hidden until they are.
 */
export function savedFromRecords(
  records: Iterable<AccountRecordValue>,
  local: Record<string, unknown>,
  options: {
    foundHere?: (exeName: string) => boolean;
    /** What the account holds; everything when not named. */
    holds?: AccountHolds;
  } = {},
): Record<string, unknown> {
  const holds = options.holds ?? HOLDS_EVERYTHING;
  const byKind = new Map<string, Map<string, unknown>>();
  for (const record of records) {
    let ofKind = byKind.get(record.kind);
    if (!ofKind) byKind.set(record.kind, (ofKind = new Map()));
    ofKind.set(record.key, record.content);
  }

  // Start with what is this PC's alone.
  const saved: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(local)) {
    if (savedFieldHome(field) === "pc") saved[field] = value;
  }

  for (const [field, list] of Object.entries(ENTRY_LISTS)) {
    const inAccount = new Map(byKind.get(list.kind));
    for (const [key, content] of inAccount) {
      if (notForThisPc(field, content)) inAccount.delete(key);
    }
    const result: Entry[] = [];
    // This PC's order first, so a list that only got its own entries back
    // is the list it was.
    for (const entry of entries(local[field])) {
      const key = list.key(entry);
      if (field === "exeCache" && isIgnored(entry)) {
        result.push(entry);
        if (key !== null) inAccount.delete(key);
        continue;
      }
      const content = key === null ? undefined : inAccount.get(key);
      if (key === null || !isEntry(content)) continue;
      inAccount.delete(key);
      result.push(takenEntry(content, entry, list, holds));
    }
    for (const content of inAccount.values()) {
      if (!isEntry(content)) continue;
      const entry = {
        ...takenEntry(content, undefined, list, holds),
        ...list.whenNew?.(content),
      };
      if (
        field === "exeCache" &&
        entry.state === "unmatched" &&
        !options.foundHere?.(String(entry.exeName).toLowerCase())
      ) {
        entry.fromBackup = true;
      }
      result.push(entry);
    }
    if (result.length > 0 || local[field] !== undefined) {
      saved[field] = ORDERED_LISTS.includes(field)
        ? inOrder(result, byKind.get(ORDER_KIND)?.get(list.kind), list)
        : result;
    }
  }

  for (const [field, map] of Object.entries(ENTRY_MAPS)) {
    const result: Entry = {};
    const here = isEntry(local[field]) ? (local[field] as Entry) : {};
    for (const [key, content] of byKind.get(map.kind) ?? []) {
      if (notForThisPc(field, content)) continue;
      const own = here[key];
      result[key] = isEntry(content)
        ? takenEntry(content, isEntry(own) ? own : undefined, map, holds)
        : content;
    }
    for (const [key, value] of Object.entries(here)) {
      if (isFileOnThisPc(value)) result[key] = value;
    }
    if (Object.keys(result).length > 0 || local[field] !== undefined) {
      saved[field] = result;
    }
  }

  // The PC's settings stay its own. Of the account's it takes the ones the
  // account holds; while the account has none, the PC's stays and is sent.
  const settings: Entry = isEntry(local.settings) ? { ...local.settings } : {};
  for (const [key, content] of byKind.get("setting") ?? []) {
    if (ACCOUNT_SETTINGS.has(key)) settings[key] = content;
  }
  if (Object.keys(settings).length > 0) saved.settings = settings;

  for (const field of VALUE_FIELDS) {
    const content = byKind.get("value")?.get(field);
    if (content !== undefined) saved[field] = content;
  }

  // Only an account that holds software time has this PC's earlier count.
  const toolUsage = holds.softwareTime
    ? withOwnToolTime(
        saved.toolUsage,
        byKind.get(TOOL_TIME_KIND),
        lowerText(local.installUuid),
      )
    : saved.toolUsage;
  if (toolUsage !== undefined) saved.toolUsage = toolUsage;

  const folded: Entry = {};
  for (const content of byKind.get("folded")?.values() ?? []) {
    if (isEntry(content)) addInto(folded, only(content, FOLDED_FIELDS));
  }
  Object.assign(saved, folded);

  if (Array.isArray(saved.awardedMilestones)) {
    saved.awardedMilestoneIds = milestoneIds(saved.awardedMilestones);
  }
  return saved;
}

/** The ids the saved milestones are known by (DERIVED_FIELDS). */
function milestoneIds(milestones: unknown) {
  return [
    ...new Set(
      entries(milestones).flatMap((milestone) => [
        milestone.id,
        ...(Array.isArray(milestone.aliasIds) ? milestone.aliasIds : []),
      ]),
    ),
  ].filter((id) => typeof id === "string");
}

/** A record as another PC left it: with its content, or deleted. */
export type SavedChange =
  | AccountRecordValue
  | { kind: string; key: string; deleted: true };

const LIST_OF_KIND = new Map(
  Object.entries(ENTRY_LISTS).map(([field, list]) => [
    list.kind,
    { field, list },
  ]),
);
const MAP_OF_KIND = new Map(
  Object.entries(ENTRY_MAPS).map(([field, map]) => [map.kind, { field, map }]),
);

/** The kinds whose records can carry notes of the player. */
export const NOTED_KINDS: readonly string[] = [
  ...[...LIST_OF_KIND].flatMap(([kind, { list }]) =>
    list.notes ? [kind] : [],
  ),
  ...[...MAP_OF_KIND].flatMap(([kind, { map }]) => (map.notes ? [kind] : [])),
];

/**
 * `saved` with single records of the account put in, for a PC that hears of
 * another PC's changes while it runs. Only the entries named change; every
 * other entry stays the object it was, and so does what only this PC knows
 * (as in savedFromRecords). The same saved data comes back when nothing in
 * it changes.
 *
 * Totals another PC folded (kind "folded") are added to this PC's: the
 * caller gives each such record once (incoming.ts).
 */
export function applyRecordsToSaved(
  saved: Record<string, unknown>,
  changes: Iterable<SavedChange>,
  options: {
    foundHere?: (exeName: string) => boolean;
    /** What the account holds; everything when not named. */
    holds?: AccountHolds;
  } = {},
): Record<string, unknown> {
  const holds = options.holds ?? HOLDS_EVERYTHING;
  const next: Record<string, unknown> = { ...saved };
  let changed = false;

  /** A list being changed: its entries, and where each key is. */
  type OpenList = { items: unknown[]; at: Map<string, number> };
  const lists = new Map<string, OpenList>();
  /** Lists to put into the order another PC gave them. */
  const orders = new Map<string, unknown[]>();
  const openList = (field: string, list: EntryList) => {
    let open = lists.get(field);
    if (!open) {
      const items = Array.isArray(saved[field]) ? [...saved[field]] : [];
      const at = new Map<string, number>();
      items.forEach((entry, index) => {
        const key = isEntry(entry) ? list.key(entry) : null;
        if (key !== null) at.set(key, index);
      });
      lists.set(field, (open = { items, at }));
    }
    return open;
  };
  const REMOVED = Symbol("removed");

  const objects = new Map<string, Entry>();
  const openObject = (field: string) => {
    let open = objects.get(field);
    if (!open) {
      const value = saved[field];
      objects.set(field, (open = isEntry(value) ? { ...value } : {}));
    }
    return open;
  };

  for (const change of changes) {
    const { kind, key } = change;
    const content = "deleted" in change ? undefined : change.content;

    if (kind === ORDER_KIND) {
      // Done last: entries that arrive with it are in the list by then.
      const field = orderedField(key);
      if (field && Array.isArray(content)) orders.set(field, content);
      continue;
    }

    const inList = LIST_OF_KIND.get(kind);
    if (inList) {
      const { field, list } = inList;
      const open = openList(field, list);
      const index = open.at.get(key);
      const here =
        index === undefined ? undefined : (open.items[index] as Entry);
      if (here && field === "exeCache" && isIgnored(here)) continue;
      if (notForThisPc(field, content)) continue;
      if (content === undefined) {
        if (index === undefined) continue;
        // Linking the last waiting Game.exe on another PC removes its file
        // record. The local copies still have time waiting for their own links.
        if (
          field === "exeCache" &&
          here?.state === "unmatched" &&
          Array.isArray(here.folderRuntime) &&
          here.folderRuntime.length
        ) continue;
        open.items[index] = REMOVED;
        open.at.delete(key);
      } else if (!isEntry(content)) {
        continue;
      } else if (index !== undefined && here) {
        open.items[index] = takenEntry(content, here, list, holds);
      } else {
        const entry = {
          ...takenEntry(content, undefined, list, holds),
          ...list.whenNew?.(content),
        };
        if (
          field === "exeCache" &&
          entry.state === "unmatched" &&
          !options.foundHere?.(String(entry.exeName).toLowerCase())
        ) {
          entry.fromBackup = true;
        }
        open.at.set(key, open.items.push(entry) - 1);
      }
      changed = true;
      continue;
    }

    const inMap = MAP_OF_KIND.get(kind);
    if (inMap) {
      const { field, map } = inMap;
      const open = openObject(field);
      const here = open[key];
      if (isFileOnThisPc(here)) continue;
      if (notForThisPc(field, content)) continue;
      if (content === undefined) {
        if (!(key in open)) continue;
        delete open[key];
      } else if (isEntry(content)) {
        open[key] = takenEntry(
          content,
          isEntry(here) ? here : undefined,
          map,
          holds,
        );
      } else {
        open[key] = content;
      }
      changed = true;
      continue;
    }

    if (kind === "setting") {
      if (!ACCOUNT_SETTINGS.has(key)) continue;
      const open = openObject("settings");
      if (content === undefined) {
        if (!(key in open)) continue;
        delete open[key];
      } else {
        open[key] = content;
      }
      changed = true;
      continue;
    }

    if (kind === "value" && VALUE_FIELDS.includes(key)) {
      if (content === undefined) {
        if (!(key in next)) continue;
        delete next[key];
      } else {
        next[key] = content;
      }
      changed = true;
      continue;
    }

    if (kind === "folded" && isEntry(content)) {
      // On top of this PC's totals, into new objects: the saved ones stay.
      const totals: Entry = {};
      addInto(totals, only(next, FOLDED_FIELDS));
      addInto(totals, only(content, FOLDED_FIELDS));
      Object.assign(next, totals);
      changed = true;
    }
  }

  const finished = new Map<string, unknown[]>();
  for (const [field, open] of lists) {
    finished.set(
      field,
      open.items.filter((entry) => entry !== REMOVED),
    );
  }
  for (const [field, order] of orders) {
    const list = ENTRY_LISTS[field];
    const items =
      finished.get(field) ??
      (Array.isArray(saved[field]) ? (saved[field] as unknown[]) : []);
    const sorted = inOrder(items, order, list);
    if (sorted === items) continue;
    finished.set(field, sorted);
    changed = true;
  }
  if (!changed) return saved;
  for (const [field, items] of finished) next[field] = items;
  for (const [field, open] of objects) next[field] = open;
  if (lists.has("awardedMilestones")) {
    next.awardedMilestoneIds = milestoneIds(next.awardedMilestones);
  }
  return next;
}
