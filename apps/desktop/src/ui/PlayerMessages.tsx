import { invoke } from "@tauri-apps/api/core";
import type { PlayerMessage } from "@playcounter/shared";
import { Heart, Info, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useEffect, useReducer, useState, type ReactNode } from "react";
import { Trans } from "react-i18next";
import { appLanguage, getT } from "../i18n";
import { isOwnPage, messageTextParts } from "../messageLinks";
import {
  hoursInPlayCounter,
  playerMessageDue,
  usePlayerMessages,
} from "../playerMessages";
import { useAppStore } from "../store";
import { cn } from "./cn";
import { NoticeCard } from "./NoticeCard";
import { Button, Modal } from "./primitives";

const t = getT("shell");

/* Messages to players (docs/player-messages-plan.md): a window over the app
   or a card above the page. App.tsx decides when the window may open. */

const ICONS: Record<PlayerMessage["tone"], LucideIcon> = {
  accent: Heart,
  info: Info,
  danger: TriangleAlert,
};
const CHIPS: Record<PlayerMessage["tone"], string> = {
  accent: "bg-accent/15 text-accent-ink ring-accent/25",
  info: "bg-info/15 text-info ring-info/25",
  danger: "bg-danger/15 text-danger ring-danger/25",
};

/** The message whose turn it is, and a count that changes every minute while
 *  there are any: a day begins, or two weeks are over. */
export function useDueMessage(look: PlayerMessage["look"]) {
  const messages = usePlayerMessages((state) => state.messages);
  const closed = useAppStore((state) => state.closedPlayerMessages);
  const [minute, tick] = useReducer((count: number) => count + 1, 0);
  const some = messages.length > 0;
  useEffect(() => {
    if (!some) return;
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [some]);
  const now = new Date();
  return {
    minute,
    message: messages.find(
      (message) =>
        message.look === look &&
        playerMessageDue(message, closed, now, hoursInPlayCounter),
    ),
  };
}

function useBanner(message: PlayerMessage) {
  const endpoint = useAppStore((state) => state.settings.apiEndpoint);
  const [failed, setFailed] = useState(false);
  if (!message.banner || failed) return null;
  return (
    <img
      src={`${endpoint.replace(/\/+$/, "")}${message.banner.path}`}
      alt=""
      draggable={false}
      onError={() => setFailed(true)}
      style={{ objectPosition: `50% ${message.banner.position}%` }}
      className="absolute inset-0 h-full w-full object-cover"
    />
  );
}

/** Opens links; `question` has to be rendered. `opened` runs when the browser
 *  was asked to open the page, not when the player changed their mind. */
function useMessageLink() {
  const addToast = useAppStore((state) => state.addToast);
  const [pending, setPending] = useState<{
    link: string;
    opened?: () => void;
  } | null>(null);

  function open(link: string, opened?: () => void) {
    setPending(null);
    invoke("open_message_link", { url: link }).then(opened, (error) =>
      addToast({
        tone: "error",
        title: t("Could not open {{label}}", { label: new URL(link).hostname }),
        detail: error instanceof Error ? error.message : String(error),
      }),
    );
  }

  return {
    follow: (link: string, opened?: () => void) =>
      isOwnPage(link) ? open(link, opened) : setPending({ link, opened }),
    question: pending ? (
      <Modal
        size="sm"
        labelId="message-link-title"
        title={t("Open this link?")}
        onClose={() => setPending(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPending(null)}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              data-autofocus
              onClick={() => open(pending.link, pending.opened)}
            >
              {t("Open")}
            </Button>
          </div>
        }
      >
        <p className="leading-6 text-text-muted">
          <Trans
            t={t}
            i18nKey="This opens <b>{{site}}</b> in your browser."
            values={{ site: new URL(pending.link).hostname }}
            components={{ b: <b className="font-semibold text-text" /> }}
          />
        </p>
        <p className="mt-2 break-all text-[13px] text-text-muted">
          {pending.link}
        </p>
      </Modal>
    ) : null,
  };
}

function rich(text: string, follow: (link: string) => void): ReactNode {
  return messageTextParts(text).map(({ words, link }, index) =>
    link ? (
      <button
        key={index}
        type="button"
        title={link}
        onClick={() => follow(link)}
        className="rounded-sm text-left text-accent-ink underline decoration-1 underline-offset-[3px] hover:decoration-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        {words}
      </button>
    ) : (
      words
    ),
  );
}

const textOf = (message: PlayerMessage) =>
  message.texts[appLanguage()] ?? message.texts.en!;

/** `done`: the link button was used, so asking again has no point. */
function useCloseMessage(message: PlayerMessage) {
  const close = useAppStore((state) => state.closePlayerMessage);
  return (done: boolean) => close(message.id, done || !message.askAgain);
}

export function PlayerMessageWindow({
  message,
  onClose,
}: {
  message: PlayerMessage;
  onClose: () => void;
}) {
  const text = textOf(message);
  const banner = useBanner(message);
  const { follow, question } = useMessageLink();
  const closeMessage = useCloseMessage(message);
  const Icon = ICONS[message.tone];

  function close(done: boolean) {
    closeMessage(done);
    onClose();
  }

  return (
    <>
      <Modal
        labelId="player-message-title"
        title={text.title}
        onClose={() => close(false)}
        // Read once and gone for good: a slipped click must not close it.
        closeOnBackdrop={false}
        bodyClassName="p-0 sm:p-0"
        header={
          <button
            type="button"
            aria-label={t("Close")}
            title={t("Close")}
            onClick={() => close(false)}
            className={cn(
              "absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-[9px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
              banner
                ? "bg-black/55 text-white hover:bg-black/75"
                : "text-text-muted hover:bg-surface-hover hover:text-text",
            )}
          >
            <X size={16} aria-hidden="true" />
          </button>
        }
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant={message.link ? "secondary" : "primary"}
              data-autofocus={message.link ? undefined : true}
              onClick={() => close(false)}
            >
              {text.close || (message.link ? t("Not now") : t("Close"))}
            </Button>
            {message.link ? (
              <Button
                variant="primary"
                data-autofocus
                onClick={() => follow(message.link!, () => close(true))}
              >
                {text.button || message.texts.en!.button}
              </Button>
            ) : null}
          </div>
        }
      >
        {banner ? (
          <div className="relative aspect-[5/2] bg-surface-hover">
            {banner}
            <div className="absolute inset-x-0 -bottom-px top-[74%] bg-gradient-to-b from-transparent to-surface" />
          </div>
        ) : null}
        <div
          data-player-message
          className={cn("px-6 pb-6", banner ? "pt-1.5" : "pt-6")}
        >
          {banner ? null : (
            <span
              aria-hidden="true"
              className={cn(
                "mb-3.5 grid h-[38px] w-[38px] place-items-center rounded-[11px] ring-1 ring-inset",
                CHIPS[message.tone],
              )}
            >
              <Icon size={19} />
            </span>
          )}
          <h2
            id="player-message-title"
            className="text-balance break-words text-[22px] font-bold leading-tight text-text"
          >
            {text.title}
          </h2>
          {text.text.split(/\n\s*\n/).map((paragraph, index) => (
            <p
              key={index}
              className="mt-2.5 whitespace-pre-line break-words text-[15px] leading-[1.6] text-text-muted"
            >
              {rich(paragraph, follow)}
            </p>
          ))}
        </div>
      </Modal>
      {question}
    </>
  );
}

function MessageCard({ message }: { message: PlayerMessage }) {
  const text = textOf(message);
  const banner = useBanner(message);
  const { follow, question } = useMessageLink();
  const close = useCloseMessage(message);
  const Icon = ICONS[message.tone];
  return (
    <>
      <NoticeCard
        tone={message.tone}
        icon={<Icon size={18} />}
        media={
          banner ? (
            <span
              aria-hidden="true"
              className="relative -my-3 -ml-3.5 w-[150px] shrink-0 self-stretch overflow-hidden rounded-l-[13px] [mask-image:linear-gradient(to_right,black_60%,transparent)]"
            >
              {banner}
            </span>
          ) : undefined
        }
        title={text.title}
        text={rich(text.text, follow)}
        actions={
          message.link ? (
            <Button
              variant="primary"
              className="px-3 py-1.5"
              onClick={() => follow(message.link!, () => close(true))}
            >
              {text.button || message.texts.en!.button}
            </Button>
          ) : undefined
        }
        onClose={() => close(false)}
      />
      {question}
    </>
  );
}

/** One card at a time, the oldest first. */
export function PlayerMessageCard() {
  const { message } = useDueMessage("card");
  return message ? <MessageCard key={message.id} message={message} /> : null;
}
