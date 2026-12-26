import type { AccountHolds } from "@playcounter/shared";
import { invoke } from "@tauri-apps/api/core";
import {
  CircleUserRound,
  House,
  Info,
  KeyRound,
  Mail,
  MapPin,
  type LucideIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { AccountApiError } from "@playcounter/core/account/api";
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
import { AddLibraryWindow } from "./AddLibraryQuestion";
import {
  AccountLibraryWindow,
  MoveLibraryWindow,
  NewAccountWindow,
  newAccountLead,
} from "./JoinQuestion";

const t = getT("accounts");
const shellT = getT("shell");

/** What happens with an account's data, on the website: one page, German
 *  first and English below it, each with its own account section. The native
 *  side opens only the two links it knows (lib.rs, open_external_url). */
export function privacyPolicyUrl(language: AppLanguage) {
  return `https://playcounter.app/datenschutz#account-${language === "de" ? "de" : "en"}`;
}

/** The terms of use of the account, one page with German first and English
 *  below it (scripts/landing/legal/nutzungsbedingungen.html). lib.rs knows
 *  both links. */
export function termsOfUseUrl(language: AppLanguage) {
  return language === "de"
    ? "https://playcounter.app/nutzungsbedingungen"
    : "https://playcounter.app/nutzungsbedingungen#en";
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
   *  account's. `question`: the window it was asked in, which stays and
   *  shows it (docs/account-merge-plan.md, "Step 7" and "Step 8"). */
  | {
      kind: "working";
      replacing: boolean;
      adding?: boolean;
      question: JoinQuestionData;
    }
  /** A new account has this PC's library: the window says so ("Step 8", 9
   *  and 10). `offline`: not everything could be sent yet. */
  | { kind: "moved"; question: JoinQuestionData; offline: boolean };

/** The answer to "Whose PC is this?"; null until the player gives one. */
type Whose = "mine" | "visit";

export function signInError(error: unknown) {
  if (error instanceof RateLimitError) return rateLimitMessage();
  if (error instanceof AccountApiError) {
    if (error.code === "sign-in-unavailable") {
      return t("Sign-in isn't available right now. Please try again later.");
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
      return t("Too many code requests. Try again later.");
    }
    if (error.status === 400) return t("Enter a valid email address.");
  }
  return t("Could not reach PlayCounter. Check your connection and try again.");
}

/** Email, code, and the question before anything moves. A click next to the
 *  window does not close it: the address would be gone, and at the question
 *  the player would be signed out with the code used up. */
export function SignInDialog({ onClose }: { onClose: () => void }) {
  // A code that is on its way and still works: back to it, with its address
  // (pendingCode.ts). The window may have been closed in between.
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
    // The question a new account asked and the player said yes to.
    const asked: { moved: JoinQuestionData | null; fresh: boolean } = {
      moved: null,
      fresh: false,
    };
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
                if (question.nothingHere) asked.fresh = true;
                else if (question.kind === "move") asked.moved = question;
                setStep({
                  kind: "working",
                  replacing: question.kind === "replace" || given === "replace",
                  adding: question.kind === "add" && given !== "replace",
                  question,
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
        if (asked.moved) {
          // The window that asked says it is done, in place of the toast.
          setStep({
            kind: "moved",
            question: asked.moved,
            offline: outcome.status.state !== "synced",
          });
          return;
        }
        addToast(
          outcome.status.state === "synced"
            ? asked.fresh
              ? {
                  tone: "success",
                  title: t("You are signed in"),
                  detail: newAccountLead(),
                }
              : { tone: "success", title: t("Your library is in your account") }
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

  /** Opens a legal page in the browser; `label` names it if that fails. */
  async function openPage(url: string, label: string) {
    setError(null);
    try {
      await invoke("open_external_url", { url });
    } catch {
      setError(shellT("Could not open {{label}}", { label }));
    }
  }
  const pageLink = (url: string, label: string) => (
    <button
      type="button"
      onClick={() => void openPage(url, label)}
      className="rounded-md text-[13px] text-text-muted underline underline-offset-2 transition hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      {label}
    </button>
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step.kind === "email") {
      if (whose) void sendCode();
    }
    else if (step.kind === "code" && code.length === 6) void signIn();
  }

  // The add window: asked, and then while the library goes in. One place in
  // the tree, so the ticks stay when the upload starts.
  const adding =
    step.kind === "ask" && step.question.kind === "add"
      ? { question: step.question, answer: step.answer, working: null }
      : step.kind === "working" && step.question?.kind === "add"
        ? {
            question: step.question,
            answer: () => {},
            working: step.replacing
              ? ("loading" as const)
              : ("adding" as const),
          }
        : null;
  if (adding && adding.question.kind === "add") {
    const { question, answer, working } = adding;
    return (
      <AddLibraryWindow
        labelId="account-join-title"
        preview={question.preview}
        from="pc"
        email={address}
        title={t("Add this PC's library to your account")}
        lead={t("Nothing is replaced. Your account gets what this PC has.")}
        cancelLabel={t("Not now, sign out")}
        addLabel={t("Add to my account")}
        onCancel={() => answer(false)}
        onAdd={(leaveOut) => answer(leaveOut.length > 0 ? { leaveOut } : true)}
        onReplace={() => answer("replace")}
        working={working}
        closeOnBackdrop={false}
      />
    );
  }

  // A new account: asked, while the library goes in, and done ("Step 8").
  if (
    (step.kind === "ask" || step.kind === "working" || step.kind === "moved") &&
    step.question.kind === "move"
  ) {
    const question = step.question;
    const holds = picked ?? question.holds;
    const answer = step.kind === "ask" ? step.answer : () => {};
    if (question.nothingHere) {
      return (
        <NewAccountWindow
          labelId="account-join-title"
          email={address}
          holds={holds}
          onHolds={setPicked}
          working={step.kind !== "ask"}
          onCancel={() => answer(false)}
          onContinue={() => answer({ holds })}
        />
      );
    }
    return (
      <MoveLibraryWindow
        labelId="account-join-title"
        question={question}
        email={address}
        holds={holds}
        onHolds={setPicked}
        moment={
          step.kind === "ask"
            ? { kind: "asking" }
            : step.kind === "working"
              ? { kind: "moving" }
              : { kind: "done", offline: step.offline }
        }
        onCancel={() => answer(false)}
        // A new account is told what it holds with the yes.
        onMove={() => answer({ holds })}
        onDone={onClose}
      />
    );
  }

  // An account that has a library, on a PC without one of its own.
  if (
    (step.kind === "ask" || step.kind === "working") &&
    step.question.kind === "replace"
  ) {
    const answer = step.kind === "ask" ? step.answer : () => {};
    return (
      <AccountLibraryWindow
        labelId="account-join-title"
        question={step.question}
        email={address}
        picture={null}
        cancelLabel={t("Cancel and sign out")}
        onCancel={() => answer(false)}
        onUse={() => answer(true)}
        working={step.kind === "working"}
        closeOnBackdrop={false}
      />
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
      closeOnBackdrop={false}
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
            <span className="justify-self-start">
              {pageLink(privacyPolicyUrl(appLanguage()), t("Privacy policy"))}
            </span>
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
            {/* Signing in with the code makes the account's contract: the
                terms of use apply, and the minimum age (§ 2 there). */}
            <p className="text-[13px] leading-5 text-text-faint">
              {t("By signing in, you accept the Terms of use.")}{" "}
              {t("You must be at least 16.")}{" "}
              {t(
                "If you are under 18, you need the consent of a parent or guardian.",
              )}
              {/* The terms exist in German and English only. */}
              {appLanguage() === "de" || appLanguage() === "en" ? null : (
                <>
                  {" "}
                  {t("The terms of use are available in German and English.")}
                </>
              )}
            </p>
            <span className="flex flex-wrap gap-x-4 gap-y-1 justify-self-start">
              {pageLink(termsOfUseUrl(appLanguage()), t("Terms of use"))}
              {pageLink(privacyPolicyUrl(appLanguage()), t("Privacy policy"))}
            </span>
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
            "Guest mode: play on your account without leaving anything behind. When you leave, the owner's library returns.",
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
