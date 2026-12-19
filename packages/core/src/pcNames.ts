/* The player's own names for their PCs and iPhones. A name is kept once
   so a rename also applies to sessions already in the library. */

/** By the computer's name in lower case. An object per PC, not a plain text:
 *  the sync takes a text that starts with "asset:" for a picture of this PC
 *  and keeps it back (account/records.ts). */
export type PcNames = Record<string, { name: string }>;

export const PC_NAME_LIMIT = 40;
const COMPUTER_NAME_LIMIT = 64;

/** Matches AccountDevice.phoneID in the iPhone app. Only the pc-name
 *  lookup key is lowercase. Sessions retain the original device ID. */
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

/** A new PC can have a history made entirely on another computer. Only
 *  hide default PC labels when all known computers are this one. */
export function hasOtherPc(
  sessions: readonly { pc?: string; origin?: string }[],
  thisPc?: string,
): boolean {
  return sessions.some(
    ({ pc, origin }) => !!pc && origin !== "iphone" && !isSamePc(pc, thisPc),
  );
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
