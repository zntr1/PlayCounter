import type { AccountHolds } from "@playcounter/shared";
import { invoke } from "@tauri-apps/api/core";
import {
  CircleUserRound,
  CloudUpload,
  House,
  Info,
  KeyRound,
  Mail,
  MapPin,
  type LucideIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { AccountApiError } from "../../account/api";
import {
  codeSentForVisit,
  codeSentTo,
  forgetCodeSent,
  rememberCodeSent,
} from "../../account/pendingCode";
import { requestSignInCode, signInWithCode } from "../../account/runtime";
import { endedSignIn, useAccount } from "../../account/session";
import type { JoinAnswer, JoinQuestionData } from "../../account/runtime";
import {
  appLanguage,
  appLocale,
  getT,
  type AppLanguage,
} from "../../i18n";
import { RateLimitError, rateLimitMessage } from "../../rateLimitedFetch";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { Button, Input, Modal } from "../primitives";
import { AddLibraryQuestion, type AddAnswer } from "./AddLibraryQuestion";
import {
  JoinQuestion,
  joinQuestionLead,
  joinQuestionTitle,
} from "./JoinQuestion";

const t = getT("accounts");
const shellT = getT("shell");

/** What happens with an account's data, on the website: one page, German
 *  first and English below it, each with its own account section. The native
 *  side opens only the two links it knows (lib.rs, open_external_url). */
export function privacyPolicyUrl(language: AppLanguage) {
  return `https://playcounter.app/datenschutz#account-${language === "de" ? "de" : "en"}`;
}

type Step =
  | { kind: "email" }
  | { kind: "code" }
  | {
      kind: "ask";
      question: JoinQuestionData;
      answer: (answer: JoinAnswer) => void;
    }
  /** Moving the library, adding it to the account's, or loading the
   *  account's. */
  | { kind: "working"; replacing: boolean; adding?: boolean };

/** The answer to "Whose PC is this?"; null until the player gives one. */
type Whose = "mine" | "visit";

export function signInError(error: unknown) {
  if (error instanceof RateLimitError) return rateLimitMessage();
  if (error instanceof AccountApiError) {
    if (error.code === "sign-in-unavailable") {
      return t("Sign-in is not available on this server yet.");
    }
    if (error.code === "code-not-sent") {
      return t("The code could not be sent. Try again in a moment.");
    }
    if (error.code === "code-sent-recently") {
      return t(
        "A code was sent a moment ago. Look in your inbox and your spam folder, or try again in a minute.",
      );
    }
    // The server's limits for codes, or the app holding the request back
    // for as long as the server said.
    if (error.status === 429) {
      return t("Too many codes were asked for. Try again later.");
    }
    if (error.status === 400) return t("Enter a valid email address.");
  }
  return t("Could not reach PlayCounter. Check your connection and try again.");
}

/** Email, code, and the question before anything moves. */
export function SignInDialog({ onClose }: { onClose: () => void }) {
  // A code that is on its way and still works: back to it, with its address
  // (pendingCode.ts). The window may have been closed by a click next to it.
  const [waitingFor] = useState(() => codeSentTo());
  const [step, setStep] = useState<Step>(
    waitingFor ? { kind: "code" } : { kind: "email" },
  );
  // On a PC the server signed out, the account's address is ready.
  const [email, setEmail] = useState(
    () => waitingFor ?? endedSignIn()?.email ?? "",
  );
  // No answer is set for the player: one set already was too easy to miss
  // (docs/visit-mode-plan.md). A code on its way keeps the answer it had.
  const [whose, setWhose] = useState<Whose | null>(() =>
    waitingFor ? (codeSentForVisit() ? "visit" : "mine") : null,
  );
  const visit = whose === "visit";
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // What the player picked for a new account; null: nothing picked, what
  // the question shows stands.
  const [picked, setPicked] = useState<AccountHolds | null>(null);
  // Which of the two answers is picked when this PC's library can be added.
  const [addAnswer, setAddAnswer] = useState<AddAnswer>("add");
  const upload = useAccount((state) => state.upload);
  const addToast = useAppStore((state) => state.addToast);
  const address = email.trim();

  async function sendCode(again = false) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError(t("Enter a valid email address."));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await requestSignInCode(address);
      rememberCodeSent(address, Date.now(), visit);
      setCode("");
      setStep({ kind: "code" });
      if (again) setNotice(t("A new code is on its way."));
    } catch (caught) {
      if (
        caught instanceof AccountApiError &&
        caught.code === "code-sent-recently"
      ) {
        // The code that was sent still works: on to entering it, instead of
        // staying at the address with no way to the code.
        if (codeSentTo() !== address) {
          rememberCodeSent(address, Date.now(), visit);
        }
        setStep({ kind: "code" });
        setNotice(signInError(caught));
        return;
      }
      setError(signInError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const outcome = await signInWithCode(
      address,
      code,
      (question) =>
        new Promise<JoinAnswer>((resolve) =>
          setStep({
            kind: "ask",
            question,
            answer: (given) => {
              if (given) {
                setStep({
                  kind: "working",
                  replacing: question.kind === "replace" || given === "replace",
                  adding: question.kind === "add" && given !== "replace",
                });
              }
              resolve(given);
            },
          }),
        ),
      { visit },
    );
    setBusy(false);
    // Anything but a wrong code or no connection has used the code up.
    if (outcome.kind !== "wrong-code" && outcome.kind !== "failed") {
      forgetCodeSent();
    }
    switch (outcome.kind) {
      case "signed-in":
        addToast(
          outcome.status.state === "synced"
            ? { tone: "success", title: t("Your library is in your account") }
            : {
                tone: "info",
                title: t("You are signed in"),
                detail: t(
                  "The rest of your library is sent when the connection is back.",
                ),
              },
        );
        onClose();
        return;
      case "reloading":
        // The app starts again with the account's library.
        return;
      case "cancelled":
        onClose();
        return;
      case "wrong-code":
        setStep({ kind: "code" });
        setError(t("This code is wrong or no longer valid."));
        return;
      default:
        setStep({ kind: "code" });
        setError(
          t(
            "Could not reach PlayCounter. Check your connection and try again.",
          ),
        );
    }
  }

  async function openPrivacyPolicy() {
    setError(null);
    try {
      await invoke("open_external_url", {
        url: privacyPolicyUrl(appLanguage()),
      });
    } catch {
      setError(
        shellT("Could not open {{label}}", { label: t("Privacy policy") }),
      );
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step.kind === "email") {
      if (whose) void sendCode();
    }
    else if (step.kind === "code" && code.length === 6) void signIn();
  }

  if (step.kind === "ask" && step.question.kind === "add") {
    const { question, answer } = step;
    const adding = addAnswer === "add";
    return (
      <Modal
        size="lg"
        labelId="account-join-title"
        title={
          adding
            ? t("Add this PC's library to your account")
            : t("Use the account's library on this PC")
        }
        icon={CloudUpload}
        onClose={() => answer(false)}
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-[12.5px] text-text-faint">
              {t("This PC's library is saved to a backup file first.")}
            </span>
            <Button variant="ghost" onClick={() => answer(false)}>
              {t("Not now, sign out")}
            </Button>
            <Button
              variant="primary"
              data-autofocus
              onClick={() => answer(adding ? true : "replace")}
            >
              {adding ? t("Add to my account") : t("Use the account's library")}
            </Button>
          </div>
        }
      >
        <p className="mb-4 leading-6 text-text-muted">
          {t(
            "Your account already has a library. What should happen with the one on this PC?",
          )}
        </p>
        <AddLibraryQuestion
          preview={question.preview}
          from={t("From this PC")}
          answer={addAnswer}
          onAnswer={setAddAnswer}
        />
      </Modal>
    );
  }

  if (step.kind === "ask") {
    const { question, answer } = step;
    const holds = picked ?? question.holds;
    return (
      <Modal
        size="lg"
        labelId="account-join-title"
        title={joinQuestionTitle(question)}
        icon={CloudUpload}
        onClose={() => answer(false)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => answer(false)}>
              {question.kind === "move"
                ? t("Not now, sign out")
                : t("Cancel and sign out")}
            </Button>
            <Button
              variant="primary"
              data-autofocus
              onClick={() =>
                // A new account is told what it holds with the yes.
                answer(question.kind === "move" ? { holds } : true)
              }
            >
              {question.kind === "move"
                ? t("Move my library")
                : t("Use the account's library")}
            </Button>
          </div>
        }
      >
        <p className="mb-4 leading-6 text-text-muted">
          {joinQuestionLead(question)}
        </p>
        <JoinQuestion step={question} holds={holds} onHolds={setPicked} />
      </Modal>
    );
  }

  if (step.kind === "working") {
    const percent =
      upload && upload.total > 0
        ? Math.round((upload.done / upload.total) * 100)
        : 0;
    return (
      <Modal
        size="sm"
        labelId="account-working-title"
        title={
          step.replacing
            ? t("Loading your account's library")
            : step.adding
              ? t("Adding your library to your account")
              : t("Moving your library")
        }
        icon={CloudUpload}
        onClose={() => {
          // Runs to its end: half a library in the account helps nobody.
        }}
      >
        <p className="leading-6 text-text-muted">
          {step.replacing
            ? t("PlayCounter starts again in a moment.")
            : upload
              ? t("Entries sent: {{done}} of {{total}}", {
                  done: upload.done.toLocaleString(appLocale()),
                  total: upload.total.toLocaleString(appLocale()),
                })
              : t("Getting your library ready…")}
        </p>
        {step.replacing ? null : (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="mt-4 h-2 overflow-hidden rounded-full bg-surface-hover"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
      </Modal>
    );
  }

  const onEmail = step.kind === "email";
  return (
    <Modal
      size="md"
      labelId="account-sign-in-title"
      title={onEmail ? t("Sign in to PlayCounter") : t("Enter the code")}
      icon={onEmail ? CircleUserRound : KeyRound}
      onClose={onClose}
      footer={
        onEmail ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="account-sign-in-form"
              loading={busy}
              disabled={!whose}
            >
              {t("Send code")}
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void sendCode(true)}
            >
              {t("Send a new code")}
            </Button>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  // Another address is wanted: the window starts there.
                  forgetCodeSent();
                  setError(null);
                  setNotice(null);
                  setStep({ kind: "email" });
                }}
              >
                {t("Back")}
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="account-sign-in-form"
                loading={busy}
                disabled={code.length !== 6}
              >
                {t("Sign in")}
              </Button>
            </div>
          </div>
        )
      }
    >
      <form
        id="account-sign-in-form"
        // The app says what is wrong, in its own language.
        noValidate
        onSubmit={submit}
        className="grid gap-3"
      >
        {onEmail ? (
          <>
            <p className="leading-6 text-text-muted">
              {t("New here? The same steps create your account.")}
            </p>
            <label className="grid gap-1.5 text-[13px] font-semibold text-text">
              {t("Email address")}
              <span className="relative block">
                <Mail
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
                />
                <Input
                  data-autofocus
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="h-11 w-full pl-9 text-[15px] font-normal"
                />
              </span>
            </label>
            <p className="text-[13px] text-text-faint">
              {t("No password. We send a 6-digit code to this address.")}
            </p>
            {/* The address goes to our server: where to read what happens
                with it, before it is sent. */}
            <button
              type="button"
              onClick={() => void openPrivacyPolicy()}
              className="justify-self-start rounded-md text-[13px] text-text-muted underline underline-offset-2 transition hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t("Privacy policy")}
            </button>
            <WhosePc whose={whose} onWhose={setWhose} />
          </>
        ) : (
          <>
            <p className="leading-6 text-text-muted">
              {t(
                "We sent 6 digits to {{email}}. The code works for 10 minutes.",
                { email: address },
              )}
            </p>
            <Input
              data-autofocus
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label={t("Enter the code")}
              maxLength={6}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              className="h-14 w-full text-center font-mono text-2xl font-bold tracking-[0.5em]"
            />
          </>
        )}
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : notice ? (
          <p className="text-sm text-text-muted">{notice}</p>
        ) : null}
      </form>
    </Modal>
  );
}

/** "Whose PC is this?", under the address (docs/visit-mode-plan.md). */
function WhosePc({
  whose,
  onWhose,
}: {
  whose: Whose | null;
  onWhose: (whose: Whose) => void;
}) {
  const choice = (id: Whose, Icon: LucideIcon, title: string, text: string) => {
    const chosen = whose === id;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={chosen}
        onClick={() => onWhose(id)}
        className={cn(
          "grid content-start gap-2.5 rounded-xl border-[1.5px] p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
          chosen
            ? "border-accent bg-accent/[0.09] ring-1 ring-accent/50"
            : "border-border bg-bg/40 hover:border-text-muted/60 hover:bg-surface-hover/60",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "grid h-10 w-10 place-items-center rounded-[11px]",
            chosen ? "bg-accent/20 text-accent-ink" : "bg-surface-hover text-text",
          )}
        >
          <Icon size={20} />
        </span>
        <span>
          <span className="block text-[15px] font-bold text-text">{title}</span>
          <span className="mt-0.5 block text-[13px] leading-[1.45] text-text-muted">
            {text}
          </span>
        </span>
      </button>
    );
  };
  return (
    <div className="mt-3">
      <h3 id="whose-pc-title" className="mb-2.5 text-base font-bold text-text">
        {t("Whose PC is this?")}
      </h3>
      <div
        role="radiogroup"
        aria-labelledby="whose-pc-title"
        className="grid gap-2.5 sm:grid-cols-2"
      >
        {choice(
          "mine",
          House,
          t("My PC"),
          t("Your library stays on this PC and syncs with your account."),
        )}
        {choice(
          "visit",
          MapPin,
          t("Someone else's PC"),
          t(
            "A visit: you play on your account. When it ends, nothing of yours stays here, and the owner's PlayCounter comes back.",
          ),
        )}
      </div>
      {whose ? null : (
        <p className="mt-2.5 flex items-center gap-1.5 text-[13px] font-semibold text-accent-ink">
          <Info size={15} aria-hidden="true" />
          {t("Choose whose PC this is.")}
        </p>
      )}
    </div>
  );
}
