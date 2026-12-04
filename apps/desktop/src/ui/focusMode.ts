import { useEffect } from "react";
import { create } from "zustand";

/* Focus mode: a page that wants the window to itself (the Memory lane round).
   While it is on, the shell folds the sidebar to its rail and leaves out the
   page heading and banner. Never saved: the page turns it on while it is
   open. Opening the sidebar by hand keeps it open until focus mode ends, and
   does not touch the saved sidebar setting. */

type FocusMode = {
  active: boolean;
  /** The player opened the sidebar during focus mode. */
  sidebarOpen: boolean;
};

export const useFocusMode = create<FocusMode>(() => ({
  active: false,
  sidebarOpen: false,
}));

/** Focus mode for as long as the calling component is mounted. */
export function useFocusModeWhileMounted() {
  useEffect(() => {
    useFocusMode.setState({ active: true, sidebarOpen: false });
    return () => useFocusMode.setState({ active: false, sidebarOpen: false });
  }, []);
}
