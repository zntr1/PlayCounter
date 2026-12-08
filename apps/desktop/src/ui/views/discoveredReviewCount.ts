import { useSyncExternalStore } from "react";
import {
  countNeedsReview,
  type DiscoveryReviewInput,
} from "../../discoveredReview";
import {
  useAppStore,
  useProcessScan,
  type AppState,
  type ProcessSnapshot,
} from "../../store";

function subscribeNeedsReview(listener: () => void) {
  const unsubApp = useAppStore.subscribe(listener);
  const unsubScan = useProcessScan.subscribe(listener);
  return () => {
    unsubApp();
    unsubScan();
  };
}

function getNeedsReviewCount() {
  return selectNeedsReviewCount(
    useAppStore.getState(),
    useProcessScan.getState().processes,
  );
}

export function useNeedsReviewCount() {
  return useSyncExternalStore(
    subscribeNeedsReview,
    getNeedsReviewCount,
    getNeedsReviewCount,
  );
}

// App shows this count in the sidebar. Subscribing to the process list there
// re-rendered the whole app on every scan, because each scan stores a new
// list; a number re-renders only when it changes.
let reviewInput: DiscoveryReviewInput | undefined;
let reviewCount = 0;

function selectNeedsReviewCount(
  state: AppState,
  processes: ProcessSnapshot[],
) {
  if (
    !reviewInput ||
    reviewInput.processes !== processes ||
    reviewInput.exeCache !== state.exeCache ||
    reviewInput.ignoredProcesses !== state.ignoredProcesses ||
    reviewInput.userIgnoredProcesses !== state.userIgnoredProcesses ||
    reviewInput.blacklist !== state.blacklist ||
    reviewInput.ambiguousMatches !== state.ambiguousMatches
  ) {
    reviewInput = {
      processes,
      exeCache: state.exeCache,
      ignoredProcesses: state.ignoredProcesses,
      userIgnoredProcesses: state.userIgnoredProcesses,
      blacklist: state.blacklist,
      ambiguousMatches: state.ambiguousMatches,
    };
    reviewCount = countNeedsReview(reviewInput);
  }
  return reviewCount;
}
