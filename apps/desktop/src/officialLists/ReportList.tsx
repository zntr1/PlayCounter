import { Flag, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type {
  ContentReportPayload,
  ContentReportReason,
  ContentReportResponse,
} from "@playcounter/shared";
import { appLanguage, getT } from "../i18n";
import { apiUrl } from "./listPage";

const t = getT("officialLists");

const reasons = (): [ContentReportReason, string][] => [
  ["offensive", t("It is insulting, hateful or pornographic")],
  ["personal-data", t("It shows personal data of other people")],
  ["impersonation", t("It pretends to be another person or PlayCounter")],
  ["illegal", t("It is illegal")],
  ["child-abuse", t("It shows sexual abuse of children")],
  ["other", t("Something else")],
];

/** Anyone may report a player's list. What the form asks for when somebody
 *  holds it for illegal is in section 8 of the terms. */
export function ReportList({ token }: { token: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ContentReportReason | null>(null);
  const [state, setState] = useState<"form" | "sending" | "sent">("form");
  const [error, setError] = useState("");
  /** What goes to the address, if there is one. */
  const [mails, setMails] = useState<"none" | "both" | "decision">("none");
  const illegal = reason === "illegal";
  const notice = illegal || reason === "child-abuse";

  function show() {
    setOpen(true);
    setState("form");
    setReason(null);
    setError("");
    dialogRef.current?.showModal();
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason || state === "sending") return;
    const data = new FormData(event.currentTarget);
    const text = (name: string) =>
      String(data.get(name) ?? "").trim() || undefined;
    const email = text("email");
    const report: ContentReportPayload = {
      reason,
      details: text("details"),
      name: text("name"),
      email,
      ...(notice && data.get("goodFaith") ? { goodFaith: true } : {}),
      language: appLanguage(),
    };
    setState("sending");
    setError("");
    const [status, answer] = await fetch(
      `${apiUrl}/api/shares/${token}/reports`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report),
        credentials: "omit",
      },
    ).then(
      async (response): Promise<[number, ContentReportResponse | null]> => [
        response.status,
        response.ok ? await response.json().catch(() => null) : null,
      ],
      () => [0, null] as const,
    );
    if (status === 200) {
      setMails(!email ? "none" : answer?.confirmation ? "both" : "decision");
      setState("sent");
      return;
    }
    setState("form");
    setError(
      status === 404
        ? t("This list isn't online any more.")
        : status === 429
          ? t("You have sent many reports today. Try again tomorrow.")
          : status === 400
            ? t("Something is missing or not right. Check the fields.")
            : t("The report couldn't be sent. Try again in a moment."),
    );
  }

  const field =
    "mt-1.5 block w-full rounded-lg border border-border bg-bg px-3 py-2.5 text-base text-text";
  return (
    <div className="mt-6 text-sm">
      <button
        type="button"
        onClick={show}
        className="inline-flex min-h-[44px] items-center gap-2 text-text-muted underline underline-offset-4 hover:text-text"
      >
        <Flag size={16} aria-hidden="true" />
        {t("Report this list")}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="list-report-title"
        onClose={() => setOpen(false)}
        className="m-auto max-h-[92dvh] w-[min(560px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-text backdrop:bg-black/70"
      >
        {open ? (
          <div className="grid gap-4 p-4 text-[15px] sm:p-6">
            <div className="flex items-start gap-3">
              <h2 id="list-report-title" className="flex-1 text-2xl">
                {t("Report this list")}
              </h2>
              <button
                type="button"
                aria-label={t("Close")}
                onClick={() => dialogRef.current?.close()}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-text-muted hover:bg-surface-hover hover:text-text"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {state === "sent" ? (
              <div role="status" className="grid gap-2">
                <p>{t("Thank you. We look at every report.")}</p>
                {mails === "none" ? null : (
                  <p>
                    {mails === "both"
                      ? t(
                          "You get a confirmation by email, and another one with our decision.",
                        )
                      : t(
                          "You get our decision by email. There is no confirmation this time, because this address already got several today.",
                        )}
                  </p>
                )}
              </div>
            ) : (
              <form
                onSubmit={(event) => void send(event)}
                className="grid gap-4"
              >
                <fieldset className="m-0 min-w-0 p-0">
                  <legend className="mb-1.5 p-0 font-semibold">
                    {t("What is wrong with it?")}
                  </legend>
                  {reasons().map(([value, name]) => (
                    <label
                      key={value}
                      className="flex min-h-[40px] cursor-pointer items-center gap-2.5"
                    >
                      <input
                        type="radio"
                        name="reason"
                        value={value}
                        required
                        checked={reason === value}
                        onChange={() => setReason(value)}
                        className="h-[18px] w-[18px] shrink-0 accent-[rgb(var(--color-accent))]"
                      />
                      {name}
                    </label>
                  ))}
                </fieldset>
                {reason ? (
                  <>
                    <label>
                      {notice
                        ? t("What exactly is illegal, and why?")
                        : t("Details (optional)")}
                      <textarea
                        name="details"
                        rows={3}
                        maxLength={4000}
                        required={notice}
                        className={field}
                      />
                    </label>
                    {illegal ? (
                      <label>
                        {t("Your name")}
                        <input
                          name="name"
                          autoComplete="name"
                          maxLength={120}
                          required
                          className={field}
                        />
                      </label>
                    ) : null}
                    <label>
                      {illegal
                        ? t("Your email address")
                        : t("Your email address (optional)")}
                      <input
                        name="email"
                        type="email"
                        autoComplete="email"
                        maxLength={254}
                        required={illegal}
                        className={field}
                      />
                      <span className="mt-1.5 block text-sm text-text-muted">
                        {t(
                          "We use it to confirm your report and to tell you our decision.",
                        )}
                      </span>
                    </label>
                    {notice ? (
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <input
                          type="checkbox"
                          name="goodFaith"
                          required
                          className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[rgb(var(--color-accent))]"
                        />
                        {t(
                          "To the best of my knowledge, what I write here is correct and complete.",
                        )}
                      </label>
                    ) : null}
                  </>
                ) : null}
                <p role="alert" className="empty:hidden">
                  {error}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <button
                    type="submit"
                    disabled={!reason || state === "sending"}
                    className="list-button list-button-primary"
                  >
                    {state === "sending" ? t("Sending…") : t("Send report")}
                  </button>
                  <a href="/datenschutz" target="_blank" className="text-sm">
                    {t("Privacy policy")}
                  </a>
                </div>
              </form>
            )}
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
