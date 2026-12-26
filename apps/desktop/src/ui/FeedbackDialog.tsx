import { feedbackSent } from "../feedbackReplies";
import { rateLimitedFetch, responseError } from "../rateLimitedFetch";
import clsx from "clsx";
import {
  Bug,
  Lightbulb,
  MessageSquare,
  MessageSquarePlus,
  Send,
  X,
} from "lucide-react";
import { getVersion } from "@tauri-apps/api/app";
import { useState } from "react";
import type {
  FeedbackPayload,
  FeedbackResponse,
  FeedbackType,
} from "@playcounter/shared";
import { useAppStore, useIsOffline } from "../store";
import { formatReportedAppVersion, readInstallSource } from "../installSource";
import { Button, Modal } from "./primitives";
import { getT } from "../i18n";

const t = getT("shell");

function feedbackTypes(): Array<{
  id: FeedbackType;
  label: string;
  icon: typeof Bug;
  placeholder: string;
}> {
  return [
    {
      id: "bug",
      label: t("Bug"),
      icon: Bug,
      placeholder: t("What went wrong? Steps to reproduce help a lot."),
    },
    {
      id: "feature",
      label: t("Feature"),
      icon: Lightbulb,
      placeholder: t("What would you like PlayCounter to do?"),
    },
    {
      id: "other",
      label: t("Other"),
      icon: MessageSquare,
      placeholder: t("Anything else you want to share."),
    },
  ];
}

function detectPlatform() {
  const value = `${navigator.userAgent} ${navigator.platform}`.toLowerCase();
  if (value.includes("win")) return "windows";
  if (value.includes("mac")) return "macos";
  if (value.includes("linux")) return "linux";
  return navigator.platform || "unknown";
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const apiEndpoint = useAppStore((state) => state.settings.apiEndpoint);
  const installUuid = useAppStore((state) => state.installUuid);
  const addToast = useAppStore((state) => state.addToast);
  const isOffline = useIsOffline();

  const [type, setType] = useState<FeedbackType>("bug");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeType = feedbackTypes().find((entry) => entry.id === type)!;

  async function handleSubmit() {
    const trimmed = message.trim();
    if (!trimmed || submitting || isOffline) return;
    if (!installUuid) {
      setError(
        t("Feedback is still getting ready. Please try again in a moment."),
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      let appVersion = "";
      try {
        const rawVersion = await getVersion();
        appVersion =
          formatReportedAppVersion(rawVersion, await readInstallSource()) ?? "";
      } catch {
        appVersion = "";
      }

      const payload: FeedbackPayload = {
        type,
        message: trimmed,
        appVersion,
        platform: detectPlatform(),
        installUuid,
      };

      const response = await rateLimitedFetch(`${apiEndpoint}/api/feedback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw responseError(response);
      }
      (await response.json()) as FeedbackResponse;
      feedbackSent();

      addToast({
        tone: "success",
        title: t("Thanks for the feedback"),
        detail: t(
          "Your message was sent. Replies will appear in Notifications.",
        ),
      });
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? t("Could not send feedback: {{message}}", {
              message: caught.message,
            })
          : t("Could not send feedback."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      size="lg"
      labelId="feedback-dialog-title"
      eyebrow={t("Support")}
      title={t("Send feedback")}
      subtitle={t(
        "Report a bug, ask a question, suggest a feature or give feedback :)",
      )}
      icon={MessageSquarePlus}
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-text-faint">
            {t("App version and platform are attached automatically.")}
          </span>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" icon={X} onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              form="feedback-form"
              variant="primary"
              icon={Send}
              loading={submitting}
              disabled={!message.trim() || isOffline}
              title={isOffline ? t("Feedback unavailable offline") : undefined}
            >
              {submitting ? t("Sending…") : t("Send")}
            </Button>
          </div>
        </div>
      }
    >
      <form
        id="feedback-form"
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <div className="grid grid-cols-3 gap-2">
          {feedbackTypes().map((entry) => {
            const Icon = entry.icon;
            const active = type === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setType(entry.id)}
                className={clsx(
                  "inline-flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition",
                  active
                    ? "border-accent bg-accent text-accent-fg"
                    : "border-border bg-surface text-text-muted hover:bg-surface-hover hover:text-text",
                )}
              >
                <Icon size={15} />
                {entry.label}
              </button>
            );
          })}
        </div>

        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          maxLength={4000}
          rows={9}
          data-autofocus
          placeholder={activeType.placeholder}
          className="min-w-0 resize-none rounded-md border border-border bg-bg px-3 py-2 text-sm text-text placeholder:text-text-faint outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/30"
        />

        <p className="text-xs leading-5 text-text-muted">
          {t(
            "Two games with the same .exe? Report it from the game in My Games: “Report Wrong Match”, then “Several games use this file name”.",
          )}
        </p>

        {error ? <div className="text-sm text-danger">{error}</div> : null}
        {isOffline ? (
          <div className="rounded-xl border border-border bg-bg px-3 py-2 text-sm text-text-muted">
            {t("Feedback is unavailable while offline.")}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
