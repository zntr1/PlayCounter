import { CheckCheck, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  displayNotificationTitle,
  notificationsForDisplay,
} from "../notifications";
import { notificationText } from "../notificationText";
import { useAppStore } from "../store";
import { NotificationArt } from "./AchievementBadge";
import { Panel } from "./components";
import { Button, IconButton, useEscapeKey } from "./primitives";
import { formatNumericDateTime, getT } from "../i18n";

const t = getT("shell");
const dialogsT = getT("dialogs");

export function NotificationsPanel({
  id,
  onClose,
  demo = false,
}: {
  id?: string;
  onClose: () => void;
  demo?: boolean;
}) {
  const panelRef = useRef<HTMLElement>(null);
  // The keyboard goes in; the guide's sample panel leaves it on the guide.
  useEffect(() => {
    if (!demo) panelRef.current?.focus({ preventScroll: true });
  }, [demo]);
  const notifications = useAppStore((state) => state.notifications);
  const storedCounts = useAppStore((state) => state.contributionCounts);
  const emulatorCounts = useAppStore(
    (state) => state.emulatorContributionCounts,
  );
  const dismiss = useAppStore((state) => state.dismissNotification);
  const clear = useAppStore((state) => state.clearNotifications);
  const setActiveView = useAppStore((state) => state.setActiveView);
  const counts = demo
    ? { suggested: 0, verified: 0, pending: 0, rejected: 0 }
    : storedCounts;
  const displayedNotifications = demo
    ? [
        {
          id: "tour-feedback-reply",
          kind: "feedback-reply" as const,
          title: t("Reply to your feedback"),
          createdAt: new Date().toISOString(),
          feedbackMessage: t("Can I keep a separate note for a speedrun?"),
          // The menu item and the button carry the app's own names, so the
          // sample can't send anyone to an item that was renamed.
          body: t(
            "Yes. Right-click the game, choose {{journal}} and click {{addPlaythrough}}. Name it Speedrun: every playthrough has its own note and its own list of sessions.",
            {
              journal: dialogsT("Playthroughs"),
              addPlaythrough: dialogsT("New playthrough"),
            },
          ),
          readAt: undefined,
          action: undefined,
        },
      ]
    : notificationsForDisplay(notifications);
  useEscapeKey(onClose);

  return (
    <Panel
      ref={panelRef}
      id={id}
      role="dialog"
      aria-labelledby={id ? `${id}-title` : undefined}
      tabIndex={-1}
      dataTour={demo ? "demo-feedback-panel" : undefined}
      className="absolute right-0 top-10 z-40 flex max-h-[min(620px,calc(100vh-90px))] w-[390px] flex-col overflow-hidden rounded-xl outline-none"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <h2
            id={id ? `${id}-title` : undefined}
            className="font-semibold text-text"
          >
            {t("Notifications")}
          </h2>
          <p className="text-xs text-text-muted">
            {demo
              ? t("Sample reply · practice only")
              : t("Updates from PlayCounter")}
          </p>
        </div>
        <IconButton
          aria-label={t("Close notifications")}
          icon={X}
          onClick={onClose}
        />
      </div>

      <div className="border-b border-border bg-surface-hover/40 px-4 py-3">
        <div className="mb-2 flex items-baseline justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-text-faint">
          <span>{t("Your contributions")}</span>
          <span className="font-mono normal-case text-text-muted">
            {t("{{suggested}} sent", { suggested: counts.suggested })}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            [t("Approved"), counts.verified],
            [t("Waiting"), counts.pending],
            [t("Not approved"), counts.rejected],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-md border border-border bg-surface px-1 py-2"
            >
              <div className="font-mono text-base font-semibold text-text">
                {value}
              </div>
              <div className="text-[10px] text-text-faint">{label}</div>
            </div>
          ))}
        </div>
        {!demo && emulatorCounts.suggested > 0 ? (
          <>
            <div className="mb-2 mt-4 flex items-baseline justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-text-faint">
              <span>{t("Emulator matches")}</span>
              <span className="font-mono normal-case text-text-muted">
                {t("{{suggested}} sent", {
                  suggested: emulatorCounts.suggested,
                })}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                [t("Approved"), emulatorCounts.verified],
                [t("Waiting"), emulatorCounts.pending],
                [t("Not approved"), emulatorCounts.rejected],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-md border border-border bg-surface px-1 py-2"
                >
                  <div className="font-mono text-base font-semibold text-text">
                    {value}
                  </div>
                  <div className="text-[10px] text-text-faint">{label}</div>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {displayedNotifications.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-text-muted">
            <CheckCheck className="mx-auto mb-3 text-text-faint" size={24} />
            {t("You’re all caught up.")}
          </div>
        ) : (
          displayedNotifications.map((notification) => {
            const text = notificationText(notification);
            return (
              <article
                data-tour={demo ? "demo-feedback-notification" : undefined}
                key={notification.id}
                className="flex gap-3 border-b border-border/70 px-4 py-3 last:border-b-0"
              >
                <NotificationArt notification={notification} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-text">
                    {displayNotificationTitle({
                      ...notification,
                      title: text.title,
                    })}
                  </div>
                  {notification.kind === "feedback-reply" &&
                  notification.feedbackMessage ? (
                    <blockquote
                      data-tour={demo ? "demo-feedback-original" : undefined}
                      className="my-2 border-l-2 border-accent/40 pl-3"
                    >
                      <div className="mb-1 text-[11px] font-medium text-text-faint">
                        {t("Your feedback")}
                      </div>
                      <p className="whitespace-pre-wrap break-words text-xs leading-5 text-text-muted">
                        {notification.feedbackMessage}
                      </p>
                    </blockquote>
                  ) : null}
                  {text.body ? (
                    <p
                      data-tour={demo ? "demo-feedback-reply" : undefined}
                      className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-text-muted"
                    >
                      {text.body}
                    </p>
                  ) : null}
                  <time className="mt-1 block text-[11px] text-text-faint">
                    {formatNumericDateTime(notification.createdAt)}
                  </time>
                  {notification.action ? (
                    <button
                      type="button"
                      onClick={() => {
                        const action = notification.action;
                        if (!action) return;
                        if (action.view === "discovered") {
                          window.dispatchEvent(
                            new CustomEvent("playcounter:discovered-reset"),
                          );
                        }
                        setActiveView(action.view);
                        onClose();
                      }}
                      className="mt-1 text-xs font-medium text-accent-ink transition hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                    >
                      {text.actionLabel}
                      <span aria-hidden="true"> →</span>
                    </button>
                  ) : null}
                </div>
                <IconButton
                  aria-label={t("Dismiss notification")}
                  title={t("Dismiss")}
                  icon={X}
                  disabled={demo}
                  onClick={() => {
                    if (!demo) dismiss(notification.id);
                  }}
                  className="border-transparent"
                />
              </article>
            );
          })
        )}
      </div>

      {!demo && notifications.length > 0 ? (
        <div className="flex justify-end border-t border-border p-3">
          <Button variant="ghost" icon={Trash2} onClick={clear}>
            {t("Clear all")}
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
