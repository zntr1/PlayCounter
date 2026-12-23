import {
  encodeResult,
  parseOnlineList,
  parseResult,
  rankedCount,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";

/* What an Official List page keeps and where: the result behind the "#" of a
   link, the draft in this browser, and the two counts for the API. Nothing
   of a result goes to a server. */

const pathOf = (list: OnlineList) => `/tierlists/${list.origin.id}/`;

/** Where the lists are on the web: the page itself, and from the app the
 *  website (in development its preview, `pnpm landing:preview`). */
const site = () =>
  window.location.pathname.startsWith("/tierlists/")
    ? window.location.origin
    : import.meta.env.DEV
      ? "http://127.0.0.1:4180"
      : "https://playcounter.app";

/** The link to a list, with a result or without. */
export function listLink(list: OnlineList, result?: ListResult) {
  const page = `${site()}${pathOf(list)}`;
  return result
    ? `${page}?v=${list.origin.edition}#r=${encodeResult(result)}`
    : page;
}

/** The list's address for a picture, to type in. */
export const listAddress = (list: OnlineList) =>
  `${new URL(site()).host}${pathOf(list)}`.replace(/\/$/, "");

/** What the address asks for: an edition and somebody's result. */
export function readAddress(location: Pick<Location, "search" | "hash">) {
  const edition = Number(new URLSearchParams(location.search).get("v"));
  return {
    edition: Number.isSafeInteger(edition) && edition > 0 ? edition : null,
    result: location.hash.startsWith("#r=") ? location.hash.slice(3) : null,
  };
}

/** The edition a link names, from its file. Null: there is none. */
export async function loadEdition(
  current: OnlineList,
  edition: number,
): Promise<OnlineList | null> {
  if (edition === current.origin.edition) return current;
  try {
    const response = await fetch(`${pathOf(current)}v${edition}.json`);
    const list = response.ok ? parseOnlineList(await response.json()) : null;
    return list?.origin.id === current.origin.id &&
      list.origin.edition === edition
      ? list
      : null;
  } catch {
    return null;
  }
}

/* The draft ─────────────────────────────────────────────────────────────── */

const draftKey = ({ origin }: OnlineList) =>
  `playcounter-list:${origin.id}:${origin.edition}`;

export function readDraft(list: OnlineList): ListResult | null {
  try {
    const text = window.localStorage.getItem(draftKey(list));
    return text ? parseResult(text, list, true) : null;
  } catch {
    return null;
  }
}

/** Keeps the draft, an empty one not at all. False: this browser keeps
 *  nothing. */
export function saveDraft(list: OnlineList, result: ListResult): boolean {
  try {
    if (rankedCount(result) || result.skipped.length)
      window.localStorage.setItem(draftKey(list), encodeResult(result));
    else window.localStorage.removeItem(draftKey(list));
    return true;
  } catch {
    return false;
  }
}

/* The two counts ────────────────────────────────────────────────────────── */

export type ListEvent = "started" | "shared";

/** Tells the API that a list was started or shared: which list and edition,
 *  nothing else. A failure is nobody's problem. */
export function reportListEvent(list: OnlineList, event: ListEvent) {
  const api =
    import.meta.env.VITE_PLAYCOUNTER_API_URL ||
    (import.meta.env.DEV
      ? "http://localhost:3003"
      : "https://api.playcounter.app");
  void fetch(`${api}/api/lists/count`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      list: list.origin.id,
      edition: list.origin.edition,
      event,
    }),
    // The page may be left right after.
    keepalive: true,
    credentials: "omit",
  }).catch(() => undefined);
}
