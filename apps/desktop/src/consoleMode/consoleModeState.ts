import { useSyncExternalStore } from "react";
import { setFullscreen } from "../fullscreen";

/* Whether console mode covers the app (docs/console-mode-plan.md). It always
   runs in fullscreen; leaving puts the window back the way it found it. Not
   saved: the app always starts in its normal view. */

let open = false;
let wasFullscreen = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function consoleModeOpen() {
  return open;
}

export async function openConsoleMode() {
  if (open) return;
  open = true;
  emit();
  wasFullscreen = await setFullscreen(true);
}

export async function closeConsoleMode() {
  if (!open) return;
  open = false;
  emit();
  if (!wasFullscreen) await setFullscreen(false);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useConsoleModeOpen() {
  return useSyncExternalStore(subscribe, consoleModeOpen, consoleModeOpen);
}
