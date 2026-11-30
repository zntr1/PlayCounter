import type { AccountWish, WishPayload } from "@playcounter/shared";
import { create } from "zustand";
import { requestWithTimeout } from "../requestJson";
import { useAppStore } from "../store";

/* "I want this" on what is coming to the account (docs/account-coming-plan.md).
   One vote per install, so it works without an account too. This PC
   remembers what it wanted; that belongs to the PC, so a visit keeps it
   (visit.ts, PC_KEYS). */

export const WISHES_STORAGE_KEY = "playcounter:wishes";

function readWanted(): AccountWish[] {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(WISHES_STORAGE_KEY) ?? "[]",
    );
    return Array.isArray(saved)
      ? saved.filter((wish): wish is AccountWish => typeof wish === "string")
      : [];
  } catch {
    return [];
  }
}

export const useWishes = create<{ wanted: AccountWish[] }>(() => ({
  wanted: readWanted(),
}));

/** Test hook: read the PC's wishes again, as a new start does. */
export function resetWishesForTests() {
  useWishes.setState({ wanted: readWanted() });
}

/**
 * Tells the server that this PC wants `wish`, or no longer does. The PC
 * remembers it only once the server has it; throws when it could not be
 * sent, and then nothing changed.
 */
export async function setWish(wish: AccountWish, wanted: boolean) {
  const { installUuid, settings } = useAppStore.getState();
  // i18n-exempt: never shown; the button says that the wish was not sent
  if (!installUuid) throw new Error("No install id yet.");
  const payload: WishPayload = { wish, installUuid, wanted };
  await requestWithTimeout(
    `${settings.apiEndpoint.replace(/\/+$/, "")}/api/wishes`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    (response) => {
      // i18n-exempt: never shown; the button says that the wish was not sent
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    },
  );
  const others = useWishes.getState().wanted.filter((item) => item !== wish);
  const next = wanted ? [...others, wish] : others;
  try {
    localStorage.setItem(WISHES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Remembered until PlayCounter closes.
  }
  useWishes.setState({ wanted: next });
}
