import {
  parseOnlineList,
  parseResult,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { readAddress } from "./listPage";

/* The Official Lists inside the desktop app: the same files the website is
   built from, so both show the same games in the same places. */

const files = import.meta.glob<{
  order: number;
  category: string;
  list: unknown;
}>("../../../../scripts/landing/tierlists/*.v*.json", {
  eager: true,
  import: "default",
});
const editions = Object.values(files)
  .sort((left, right) => left.order - right.order)
  .flatMap(({ list }) => parseOnlineList(list) ?? []);

/** Every list in its newest edition, in the website's order. */
export const officialLists = editions.filter((list) =>
  editions.every(
    ({ origin }) =>
      origin.id !== list.origin.id || origin.edition <= list.origin.edition,
  ),
);

/** The app's menu groups the lists, in this order. */
const CATEGORIES = ["series", "genres", "years"] as const;
export type OfficialCategory = (typeof CATEGORIES)[number];

export const officialCategories = CATEGORIES.map((id) => ({
  id,
  lists: officialLists.filter(({ origin }) =>
    Object.values(files).some((file) => {
      const other = parseOnlineList(file.list)?.origin;
      return (
        file.category === id &&
        other?.id === origin.id &&
        other.edition === origin.edition
      );
    }),
  ),
})).filter(({ lists }) => lists.length);

/** The list and the result in a link somebody sent. Null: it holds none. */
export function openListLink(
  text: string,
): { list: OnlineList; result: ListResult } | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const id = /^\/tierlists\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  const address = readAddress(url);
  const list =
    editions.find(
      ({ origin }) => origin.id === id && origin.edition === address.edition,
    ) ?? null;
  const result =
    list && address.result ? parseResult(address.result, list) : null;
  return list && result ? { list, result } : null;
}
