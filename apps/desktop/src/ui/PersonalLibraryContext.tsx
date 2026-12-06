import { createContext, useContext } from "react";
import { useStore, type StoreApi } from "zustand";
import type { PersonalLibraryState } from "../personalLibraryStore";
import {
  selectLibraryExeCache,
  useAppStore,
  type LibraryExeCache,
} from "../store";

export const PersonalLibraryContext =
  createContext<StoreApi<PersonalLibraryState> | null>(null);

export function usePersonalLibraryApi() {
  return useContext(PersonalLibraryContext) ?? useAppStore;
}

export function usePersonalLibraryState<T>(
  selector: (state: PersonalLibraryState) => T,
) {
  return useStore(usePersonalLibraryApi(), selector);
}

const practiceExeCache = (state: PersonalLibraryState): LibraryExeCache =>
  state.exeCache;

/** How a library's program list is read by the pages that show games (see
 *  selectLibraryExeCache). A guide's practice library counts no Discovered
 *  time: its list as it is. */
export function libraryExeCacheSelector(
  api: ReturnType<typeof usePersonalLibraryApi>,
): (state: PersonalLibraryState) => LibraryExeCache {
  return api === useAppStore ? selectLibraryExeCache : practiceExeCache;
}

/** The program list, read that way. */
export function useLibraryExeCache() {
  const api = usePersonalLibraryApi();
  return useStore(api, libraryExeCacheSelector(api));
}

export function useLibraryPractice() {
  return useContext(PersonalLibraryContext) !== null;
}
