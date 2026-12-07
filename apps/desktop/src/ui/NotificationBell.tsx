import { Bell } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAppStore } from "../store";
import { NotificationsPanel } from "./NotificationsPanel";
import { IconButton } from "./primitives";
import { findTour } from "./tour/tourDefinitions";
import { getT } from "../i18n";

const t = getT("shell");

export function NotificationBell() {
  // The guide "Find replies to your feedback": its first step points at the
  // sidebar, every later one at a sample reply under the bell.
  const feedbackStep = useAppStore((s) =>
    s.activeTour?.tourId === "feedback-replies"
      ? (findTour("feedback-replies")?.steps[s.activeTour.stepIndex]?.id ??
        null)
      : null,
  );
  const demo = feedbackStep !== null;
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const shown = demo ? feedbackStep !== "send" : open;
  const unread = useAppStore(
    (state) =>
      state.notifications.filter((notification) => !notification.readAt).length,
  );
  const markAllRead = useAppStore((state) => state.markAllNotificationsRead);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !containerRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  function toggle() {
    const next = !open;
    if (next && !demo) markAllRead();
    setOpen(next);
  }

  return (
    <div data-tour="notifications-bell" ref={containerRef} className="relative">
      <IconButton
        ref={bellRef}
        aria-label={t("Open notifications")}
        title={t("Notifications")}
        icon={Bell}
        aria-haspopup="dialog"
        aria-expanded={shown}
        aria-controls={shown ? panelId : undefined}
        onClick={toggle}
      />
      {unread > 0 ? (
        <span className="pointer-events-none absolute right-0.5 top-0.5 grid min-h-4 min-w-4 place-items-center rounded-full bg-danger-solid px-1 text-[9px] font-bold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
      {shown ? (
        <NotificationsPanel
          id={panelId}
          demo={demo}
          // Esc and X: the keyboard goes back to the bell. A click outside
          // leaves the focus where it went.
          onClose={() => {
            if (demo) return;
            setOpen(false);
            bellRef.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </div>
  );
}
