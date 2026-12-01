import type {
  Contribution,
  ContributionCounts,
  ContributionStatus,
  EmulatorContribution,
  FeedbackReply,
} from "@playcounter/shared";
import { isEmulatorId } from "./emulators/registry";
import { contentKey } from "./emulators/signals";
import type { EmulatorMapping } from "./emulators/types";
import type { ViewId } from "./store";
import { getT } from "./i18n";

const t = getT("shell");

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
  view: ViewId;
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

export type FeedbackReplyCursor = {
  endpoint: string;
  installUuid: string;
  afterId: string;
  /** Answers created up to this moment are no news: a legacy backup's
   *  cutoff, or the moment this PC first asked its account. Retained until
   *  the reply backlog is synchronized. */
  suppressThrough?: string;
  /** The account that was asked, which answers for every PC of the player
   *  (docs/account-merge-plan.md, Part C). Absent: asked with this PC's
   *  install id only. */
  accountId?: string;
};

export function isFeedbackReplyId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^(0|[1-9][0-9]{0,18})$/.test(value) &&
    BigInt(value) <= 9223372036854775807n
  );
}

export function normalizeFeedbackReplyCursor(
  value: unknown,
): FeedbackReplyCursor | null {
  if (!value || typeof value !== "object") return null;
  const cursor = value as Partial<FeedbackReplyCursor>;
  if (
    typeof cursor.endpoint !== "string" ||
    !cursor.endpoint ||
    typeof cursor.installUuid !== "string" ||
    !cursor.installUuid ||
    !isFeedbackReplyId(cursor.afterId) ||
    (cursor.suppressThrough !== undefined &&
      (typeof cursor.suppressThrough !== "string" ||
        !Number.isFinite(Date.parse(cursor.suppressThrough)))) ||
    (cursor.accountId !== undefined &&
      (typeof cursor.accountId !== "string" || !cursor.accountId))
  )
    return null;
  return {
    endpoint: cursor.endpoint.replace(/\/+$/, ""),
    installUuid: cursor.installUuid,
    afterId: cursor.afterId,
    ...(cursor.suppressThrough !== undefined
      ? { suppressThrough: cursor.suppressThrough }
      : {}),
    ...(cursor.accountId !== undefined ? { accountId: cursor.accountId } : {}),
  };
}

export const EMPTY_CONTRIBUTION_COUNTS: ContributionCounts = {
  suggested: 0,
  verified: 0,
  pending: 0,
  rejected: 0,
};

export function notificationEmoji(kind: NotificationKind) {
  switch (kind) {
    case "feedback-reply":
      return "💬";
    case "suggestion-verified":
      return "✅";
    case "suggestion-rejected":
      return "➖";
    case "milestone-total":
      return "🏆";
    case "milestone-month":
      return "📅";
    case "milestone-game":
      return "🎮";
    case "milestone-streak":
      return "🔥";
    case "milestone-verified":
      return "✅";
    case "milestone-emulator":
      return "🕹️";
    case "discovered-review":
      return "🧹";
    case "screenshot-black":
      return "📷";
    default:
      return assertNever(kind);
  }
}

/** What the bell says about a screenshot that came out black. */
export function screenshotBlackText(game: string) {
  return {
    title: t("Your screenshot of {{game}} came out black", { game }),
    body: t(
      "Windows hides games in exclusive fullscreen from other apps. Switch the game to borderless or windowed, then try again.",
    ),
  };
}

export function screenshotBlackNotification(
  game: string,
  createdAt: string,
): AppNotification {
  return {
    id: `screenshot-black:${createdAt}`,
    kind: "screenshot-black",
    ...screenshotBlackText(game),
    createdAt,
    params: { game },
  };
}

export function feedbackReplyNotification(
  reply: FeedbackReply,
): AppNotification {
  return {
    id: `feedback-reply:${reply.id}`,
    kind: "feedback-reply",
    title: t("Reply from PlayCounter"),
    feedbackMessage: reply.feedbackMessage,
    body: reply.message,
    createdAt: reply.createdAt,
  };
}

export function displayNotificationTitle(
  notification: Pick<AppNotification, "id" | "kind" | "title">,
) {
  if (notification.kind === "feedback-reply")
    return t("Reply from PlayCounter");
  if (notification.kind === "suggestion-verified") {
    const title = notification.title.replace(
      / was verified$/i,
      " suggestion approved",
    );
    return title.startsWith("👍") ? title : `👍 ${title}`;
  }

  if (notification.kind === "suggestion-rejected") {
    const title = notification.title
      .replace(/^📝\s*/, "")
      .replace(/ suggestion was reviewed$/i, " suggestion not approved");
    return title.startsWith("➖") ? title : `➖ ${title}`;
  }

  if (notification.kind !== "milestone-month") return notification.title;

  const year = /^milestone:month:(\d{4})-\d{2}:/.exec(notification.id)?.[1];
  if (!year || new RegExp(`\\b${year}\\b`).test(notification.title)) {
    return notification.title;
  }

  return `${notification.title} ${year}`;
}

export function notificationsForDisplay(
  notifications: readonly AppNotification[],
): AppNotification[] {
  const groupOrder = new Map<string, number>();
  const rows = notifications.map((notification, index) => {
    const scope = milestoneScope(notification);
    const timestamp = Date.parse(notification.createdAt);
    const groupKey = scope
      ? `${notification.createdAt}:${scope}`
      : `${notification.createdAt}:notification:${index}`;
    if (!groupOrder.has(groupKey)) groupOrder.set(groupKey, groupOrder.size);

    return {
      notification,
      index,
      timestamp: Number.isFinite(timestamp) ? timestamp : 0,
      groupKey,
      threshold: scope ? notificationThreshold(notification.id) : null,
    };
  });

  return rows
    .sort((left, right) => {
      if (left.timestamp !== right.timestamp) {
        return right.timestamp - left.timestamp;
      }

      const groupDifference =
        (groupOrder.get(left.groupKey) ?? left.index) -
        (groupOrder.get(right.groupKey) ?? right.index);
      if (groupDifference !== 0) return groupDifference;

      if (left.threshold !== null && right.threshold !== null) {
        return right.threshold - left.threshold;
      }
      return left.index - right.index;
    })
    .map(({ notification }) => notification);
}

function milestoneScope(notification: AppNotification) {
  if (!notification.kind.startsWith("milestone-")) return null;
  const separator = notification.id.lastIndexOf(":");
  return separator > 0 ? notification.id.slice(0, separator) : null;
}

function notificationThreshold(id: string) {
  const threshold = Number(id.slice(id.lastIndexOf(":") + 1));
  return Number.isFinite(threshold) ? threshold : null;
}

function assertNever(value: never): never {
  // i18n-exempt: impossible case, never shown.
  throw new Error(`Unhandled notification kind: ${String(value)}`);
}

export function contributionKey(
  contribution: Pick<Contribution, "platform" | "kind" | "value" | "gameId">,
) {
  return `${contribution.platform}:${contribution.kind}:${contribution.value.toLowerCase()}:${contribution.gameId}`;
}

type SuggestionKind = "suggestion-verified" | "suggestion-rejected";

/** Title and body of a reviewed suggestion, from its facts. */
export function suggestionText(
  kind: SuggestionKind,
  params: NotificationParams,
) {
  const game = params.game ?? "";
  const file = params.file ?? "";
  const title =
    kind === "suggestion-verified"
      ? t("{{game}} suggestion approved", { game })
      : t("{{game}} suggestion not approved", { game });
  if (params.emulator !== undefined) {
    return {
      title,
      body:
        kind === "suggestion-verified"
          ? t(
              "Detected in {{emulator}}: {{file}}\n\nEveryone's PlayCounter recognizes it now.",
              { emulator: params.emulator, file },
            )
          : params.note
            ? t("Detected in {{emulator}}: {{file}}\n\nFeedback: {{note}}", {
                emulator: params.emulator,
                file,
                note: params.note,
              })
            : t(
                "{{file}} wasn't accepted as {{game}}.\n\nYour own link still works. If it is the wrong game, pick the right one and share it again.",
                { file, game },
              ),
    };
  }
  return {
    title,
    body:
      kind === "suggestion-verified"
        ? t(
            "Suggested file: {{file}}\n\nThanks for helping PlayCounter recognize it.",
            { file },
          )
        : params.note
          ? t("Suggested file: {{file}}\n\nFeedback: {{note}}", {
              file,
              note: params.note,
            })
          : params.software
            ? t(
                "{{file}} wasn't accepted as software. PlayCounter still treats it as software on this PC.",
                { file },
              )
            : t(
                "{{file}} wasn't accepted for this game.\n\nIf you think it's still right, or you picked the wrong game, you can suggest it again.",
                { file },
              ),
  };
}

export function contributionNotification(
  contribution: Contribution,
  now = new Date().toISOString(),
): AppNotification | null {
  if (contribution.status === "pending") return null;
  const kind: SuggestionKind =
    contribution.status === "verified"
      ? "suggestion-verified"
      : "suggestion-rejected";
  const params: NotificationParams = {
    game: contribution.gameName,
    file: contribution.value,
    ...(contribution.reviewNote ? { note: contribution.reviewNote } : {}),
    ...(contribution.gameKind === "tool" ? { software: true } : {}),
  };
  return {
    id: `${kind}:${contributionKey(contribution)}`,
    kind,
    ...suggestionText(kind, params),
    params,
    coverUrl: contribution.coverUrl,
    createdAt: contribution.reviewedAt ?? now,
  };
}

export function emulatorContributionKey(
  contribution: Pick<
    EmulatorContribution,
    "emulatorId" | "contentKind" | "contentValue" | "gameId"
  >,
) {
  return `emulator:${contentKey(contribution)}:${contribution.gameId}`;
}

export function emulatorContributionNotification(
  contribution: EmulatorContribution,
  emulatorLabel: string,
  now = new Date().toISOString(),
): AppNotification | null {
  if (contribution.status === "pending") return null;
  const kind: SuggestionKind =
    contribution.status === "verified"
      ? "suggestion-verified"
      : "suggestion-rejected";
  const params: NotificationParams = {
    game: contribution.gameName,
    file: contribution.contentValue,
    emulator: emulatorLabel,
    ...(contribution.reviewNote ? { note: contribution.reviewNote } : {}),
  };
  return {
    id: `${kind}:${emulatorContributionKey(contribution)}`,
    kind,
    ...suggestionText(kind, params),
    params,
    coverUrl: contribution.coverUrl,
    createdAt: contribution.reviewedAt ?? now,
    action: isEmulatorId(contribution.emulatorId)
      ? {
          view: contribution.emulatorId satisfies ViewId,
          label: openEmulatorLabel(emulatorLabel),
        }
      : undefined,
  };
}

export function openEmulatorLabel(emulatorLabel: string) {
  return t("Open {{emulator}}", { emulator: emulatorLabel });
}

export function seedEmulatorSeenStatus(
  seen: Record<string, ContributionStatus>,
  mappings: Iterable<EmulatorMapping>,
): Record<string, ContributionStatus> | null {
  let merged: Record<string, ContributionStatus> | null = null;
  for (const mapping of mappings) {
    const share = mapping.share;
    if (!share || share.status === "already_curated") continue;
    const key = emulatorContributionKey({ ...mapping, gameId: share.gameId });
    if (Object.prototype.hasOwnProperty.call(seen, key)) continue;
    merged ??= { ...seen };
    merged[key] = share.status;
  }
  return merged;
}

export function shouldNotifyContributionTransition(
  previous: ContributionStatus | undefined,
  incoming: ContributionStatus,
) {
  if (incoming === "pending" || previous === incoming) return false;
  return incoming === "verified" || incoming === "rejected";
}
