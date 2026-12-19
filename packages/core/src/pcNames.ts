/* The player's own names for their PCs (docs/session-pc-plan.md). A session
   and the account's list of PCs hold the computer's name; a name the player
   gave is kept once, here, and shown in its place. */

/** By the computer's name in lower case. An object per PC, not a plain text:
 *  the sync takes a text that starts with "asset:" for a picture of this PC
 *  and keeps it back (account/records.ts). */
export type PcNames = Record<string, { name: string }>;

export const PC_NAME_LIMIT = 40;
const COMPUTER_NAME_LIMIT = 64;

/** iOS stores the installation UUID in a device-only Keychain item. Use
 * the same short identifier in history and the account's device list. */
export function iphoneComputerName(installUuid: string): string {
  return `iPhone-${installUuid.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}

const CONTROL = /[\u0000-\u001f\u007f]/;

const isName = (value: unknown, limit: number): value is string =>
  typeof value === "string" &&
  value.trim() !== "" &&
  value.length <= limit &&
  !CONTROL.test(value);

/** A computer's name as a session may carry it. */
export const isComputerName = (value: unknown): value is string =>
  isName(value, COMPUTER_NAME_LIMIT);

const keyOf = (computerName: string) => computerName.trim().toLowerCase();

/** Whether both were played on the same known computer. */
export const isSamePc = (one?: string, other?: string) =>
  !!one && !!other && keyOf(one) === keyOf(other);

/** What a PC is called: the name the player gave it, else the computer's. */
export function pcLabel(computerName: string, names: PcNames): string {
  const key = keyOf(computerName);
  return Object.hasOwn(names, key) ? names[key].name : computerName;
}

/** Whether these sessions were played on more than one computer. Computers
 *  count, not the names the player gave them. */
export function playedOnSeveralPcs(
  sessions: readonly { pc?: string }[],
): boolean {
  let first: string | undefined;
  for (const { pc } of sessions) {
    if (!pc) continue;
    const key = keyOf(pc);
    first ??= key;
    if (key !== first) return true;
  }
  return false;
}

/** `names` with this PC called `name`. Empty, or the computer's own name:
 *  it goes by the computer's again. */
export function withPcName(
  names: PcNames,
  computerName: string,
  name: string,
): PcNames {
  const key = keyOf(computerName);
  const { [key]: _former, ...others } = names;
  const given = name
    .replace(new RegExp(`${CONTROL.source}+`, "g"), " ")
    .trim()
    .slice(0, PC_NAME_LIMIT)
    .trim();
  return given === "" || given.toLowerCase() === key
    ? others
    : { ...others, [key]: { name: given } };
}

/** The names of saved data, without what is none. */
export function sanitizePcNames(value: unknown): PcNames {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const names: PcNames = {};
  for (const [key, entry] of Object.entries(value)) {
    const name = (entry as { name?: unknown } | null)?.name;
    if (isComputerName(key) && isName(name, PC_NAME_LIMIT)) {
      names[key] = { name };
    }
  }
  return names;
}
