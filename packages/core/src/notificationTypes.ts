import type { DesktopViewId } from "@playcounter/shared";

/* Notifications as they are saved. Their texts are made in notifications.ts. */

export type NotificationKind =
  | "feedback-reply"
  | "suggestion-verified"
  | "suggestion-rejected"
  | "milestone-total"
  | "milestone-month"
  | "milestone-game"
  | "milestone-streak"
  | "milestone-verified"
  | "milestone-emulator"
  | "discovered-review"
  | "screenshot-black";

export type NotificationAction = {
  view: DesktopViewId;
  label: string;
};

export type AppNotification = {
  id: string;
  kind: NotificationKind;
  /** Text in the language of the moment it was made. Shown as it is only when
   *  `params` can't make it again (older notifications). */
  title: string;
  body?: string;
  feedbackMessage?: string;
  coverUrl?: string;
  createdAt: string;
  readAt?: string;
  action?: NotificationAction;
  params?: NotificationParams;
};

/** The facts a notification's text is made from, so the text can follow the
 *  language. Saved data: read with type checks. */
export type NotificationParams = {
  game?: string;
  /** The suggested file, or the content an emulator detected. */
  file?: string;
  /** The reviewer's feedback. */
  note?: string;
  emulator?: string;
  /** Suggested as software, not as a game. */
  software?: boolean;
  /** Apps waiting for review in Discovered. */
  count?: number;
};
