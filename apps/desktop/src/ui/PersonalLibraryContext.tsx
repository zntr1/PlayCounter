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

/** The program list as the pages that show games read it (see
 *  selectLibraryExeCache). A guide's practice library counts no Discovered
 *  time: its list as it is. */
export function useLibraryExeCache() {
  const api = usePersonalLibraryApi();
  return useStore(
    api,
    api === useAppStore ? selectLibraryExeCache : practiceExeCache,
  );
}

export function useLibraryPractice() {
  return useContext(PersonalLibraryContext) !== null;
}
