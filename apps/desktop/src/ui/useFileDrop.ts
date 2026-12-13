import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState } from "react";

/* Files dragged from Explorer onto the window. Tauri takes these drags before
   the page sees them, so no DOM drag event fires; its own events carry the
   full paths. Returns the paths being held over the window, null otherwise. */

// An open dialog covers the page the files would land on.
function pageCovered() {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

export function useFileDrop(
  enabled: boolean,
  onDrop: (paths: string[]) => void,
) {
  const [dragged, setDragged] = useState<string[] | null>(null);
  const latestOnDrop = useRef(onDrop);
  useEffect(() => {
    latestOnDrop.current = onDrop;
  });

  useEffect(() => {
    if (!enabled || !("__TAURI_INTERNALS__" in window)) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        if (disposed || payload.type === "over") return;
        if (payload.type === "enter" && !pageCovered()) {
          setDragged(payload.paths);
          return;
        }
        setDragged(null);
        if (payload.type === "drop" && !pageCovered())
          latestOnDrop.current(payload.paths);
      })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch((error) => console.warn("file drop listener failed", error));
    return () => {
      disposed = true;
      unlisten?.();
      setDragged(null);
    };
  }, [enabled]);

  return dragged;
}
