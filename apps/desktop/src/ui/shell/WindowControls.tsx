import { Copy, Maximize, Minimize, Minus, Square, Tv, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toggleFullscreen, useFullscreen } from "../../fullscreen";
import { getT } from "../../i18n";
import { openConsoleMode } from "../../consoleMode/consoleModeState";

const t = getT("shell");

/* The window has no native frame (tauri.conf.json: decorations false), so
   these buttons stand in for it, plus one for fullscreen. In fullscreen the
   maximize button goes: maximizing would bring back the taskbar gap. They only exist inside Tauri: in the
   browser dev server and in tests there is no window to control, and the row
   renders nothing rather than three dead buttons. Close goes through the
   normal close request, which the Rust side turns into hide-to-tray. */

type TauriWindow = {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  onResized(handler: () => void): Promise<() => void>;
};

function insideTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function currentWindow(): Promise<TauriWindow> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

export function WindowControls() {
  const [available] = useState(insideTauri);
  const [maximized, setMaximized] = useState(false);
  const fullscreen = useFullscreen();

  useEffect(() => {
    if (!available) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void currentWindow()
      .then(async (win) => {
        const sync = () =>
          win
            .isMaximized()
            .then((value) => {
              if (!disposed) setMaximized(value);
            })
            .catch(() => undefined);
        await sync();
        unlisten = await win.onResized(() => void sync());
        if (disposed) unlisten();
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [available]);

  if (!available) return null;

  const run = (action: (win: TauriWindow) => Promise<void>) => () =>
    void currentWindow()
      .then(action)
      .catch((error) => console.warn("window control failed", error));

  return (
    <div className="window-controls flex h-full shrink-0 items-stretch">
      <button
        type="button"
        aria-label={t("Console mode")}
        title={t("Console mode")}
        onClick={() =>
          void openConsoleMode().catch((error) =>
            console.warn("console mode failed", error),
          )
        }
        className="window-control"
      >
        <Tv size={16} strokeWidth={2} />
      </button>
      <button
        type="button"
        aria-label={fullscreen ? t("Exit fullscreen") : t("Enter fullscreen")}
        title={fullscreen ? t("Exit fullscreen (F11)") : t("Fullscreen (F11)")}
        onClick={() =>
          void toggleFullscreen().catch((error) =>
            console.warn("window control failed", error),
          )
        }
        className="window-control"
      >
        {fullscreen ? (
          <Minimize size={16} strokeWidth={2} />
        ) : (
          <Maximize size={16} strokeWidth={2} />
        )}
      </button>
      <button
        type="button"
        aria-label={t("Minimize window")}
        title={t("Minimize")}
        onClick={run((win) => win.minimize())}
        className="window-control"
      >
        <Minus size={18} strokeWidth={2} />
      </button>
      {fullscreen ? null : (
        <button
          type="button"
          aria-label={maximized ? t("Restore window") : t("Maximize window")}
          title={maximized ? t("Restore") : t("Maximize")}
          onClick={run((win) => win.toggleMaximize())}
          className="window-control"
        >
          {maximized ? (
            <Copy size={15} strokeWidth={2} className="-scale-x-100" />
          ) : (
            <Square size={14} strokeWidth={2} />
          )}
        </button>
      )}
      <button
        type="button"
        aria-label={t("Close window")}
        title={t("Close")}
        onClick={run((win) => win.close())}
        className="window-control window-control-close"
      >
        <X size={19} strokeWidth={2} />
      </button>
    </div>
  );
}
