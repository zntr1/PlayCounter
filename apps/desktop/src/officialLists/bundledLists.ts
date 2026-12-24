import {
  parseOnlineList,
  parseResult,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { readAddress } from "./listPage";

/* The Official Lists inside the desktop app: the same files the website is
   built from, so both show the same games in the same places. */

const files = import.meta.glob<{ order: number; list: unknown }>(
  "../../../../scripts/landing/tierlists/*.v*.json",
  { eager: true, import: "default" },
);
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
