import { Info } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AccountApiError } from "@playcounter/core/account/api";
import { getT } from "../i18n";
import { signInError } from "../ui/account/SignInDialog";
import { Button } from "../ui/primitives";
import { Brand } from "./parts";
import { sendCode, signIn } from "./webAccount";

const t = getT("web");
const accounts = getT("accounts");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Step = "email" | "code" | "no-account";

/** Email and code, as in the app. A browser makes no account. */
export function SignInPage() {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const address = email.trim();
    if (!EMAIL.test(address)) {
      setError(accounts("Enter a valid email address."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendCode(address);
      setCode("");
      setStep("code");
    } catch (failure) {
      setError(signInError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function finish(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError(accounts("This code is wrong or no longer valid."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), code);
    } catch (failure) {
      if (failure instanceof AccountApiError && failure.code === "no-account") {
        setStep("no-account");
      } else if (failure instanceof AccountApiError && failure.status === 401) {
        setError(accounts("This code is wrong or no longer valid."));
      } else {
        setError(signInError(failure));
      }
    } finally {
      setBusy(false);
    }
  }

  const another = () => {
    setStep("email");
    setCode("");
    setError(null);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-bg px-6 pb-[max(env(safe-area-inset-bottom),24px)] pt-[max(env(safe-area-inset-top),28px)] text-text md:items-center md:justify-center">
      <div className="mx-auto w-full max-w-[380px]">
        <div className="mb-8 mt-4 flex justify-center">
          <Brand size={24} />
        </div>
        {step === "email" ? (
          <form onSubmit={send} noValidate>
            <h1 className="text-[26px] font-bold leading-tight tracking-tight">
              {t("Your library, on any screen")}
            </h1>
            <p className="mb-6 mt-2 text-[15px] text-text-muted">
              {t(
                "Sign in with the address of your PlayCounter account. We send you a code.",
              )}
            </p>
            <label className="mb-3.5 block">
              <span className="mb-1.5 block text-[13px] font-semibold text-text-muted">
                {accounts("Email address")}
              </span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="h-12 w-full rounded-[10px] border border-border bg-surface px-3.5 text-base outline-none focus:border-accent/70 focus:ring-[3px] focus:ring-accent/20"
              />
            </label>
            {error ? <ErrorLine text={error} /> : null}
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              className="w-full py-3 text-[15px]"
            >
              {accounts("Send code")}
            </Button>
            <p className="mt-6 flex gap-2.5 rounded-xl border border-border/80 bg-surface/60 px-3.5 py-3 text-[13.5px] text-text-muted">
              <Info size={16} className="mt-0.5 shrink-0 text-info" />
              {t(
                "No account yet? You make one in the PlayCounter app, in Settings → Account.",
              )}
            </p>
          </form>
        ) : step === "code" ? (
          <form onSubmit={finish} noValidate>
            <h1 className="text-[26px] font-bold leading-tight tracking-tight">
              {t("Enter the code")}
            </h1>
            <p className="mb-6 mt-2 break-words text-[15px] text-text-muted">
              {t("We sent a 6-digit code to {{email}}.", { email: email.trim() })}
            </p>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              aria-label={t("Code")}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              className="mb-4 h-14 w-full rounded-[10px] border border-border bg-surface text-center font-mono text-[26px] font-bold tracking-[0.5em] outline-none focus:border-accent/70 focus:ring-[3px] focus:ring-accent/20"
            />
            {error ? <ErrorLine text={error} /> : null}
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              className="w-full py-3 text-[15px]"
            >
              {accounts("Sign in")}
            </Button>
            <div className="mt-4 flex justify-center gap-5 text-[13.5px] font-semibold text-accent">
              <button type="button" disabled={busy} onClick={() => void send()}>
                {accounts("Send a new code")}
              </button>
              <button type="button" onClick={another}>
                {t("Use another address")}
              </button>
            </div>
          </form>
        ) : (
          <div>
            <h1 className="text-[26px] font-bold leading-tight tracking-tight">
              {t("No account for this address")}
            </h1>
            <p className="mb-5 mt-2 break-words text-[15px] text-text-muted">
              {t("{{email}} has no PlayCounter account yet.", {
                email: email.trim(),
              })}
            </p>
            <p className="mb-5 flex gap-2.5 rounded-xl border border-warning/40 bg-warning/[0.08] p-3.5 text-sm text-text">
              <Info size={18} className="mt-0.5 shrink-0 text-warning" />
              {t(
                "Make the account in the PlayCounter app, in Settings → Account. Then sign in here with the same address.",
              )}
            </p>
            <Button className="w-full py-3" onClick={another}>
              {t("Use another address")}
            </Button>
            <div className="mt-4 flex justify-center text-[13.5px] font-semibold text-accent">
              <a href="/">{t("Get PlayCounter")}</a>
            </div>
          </div>
        )}
      </div>
      <Legal />
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p role="alert" className="mb-3 text-[13.5px] text-danger">
      {text}
    </p>
  );
}

export function Legal() {
  const german = document.documentElement.lang.startsWith("de");
  return (
    <div className="mt-auto flex justify-center gap-4 pt-7 text-[12.5px] text-text-faint">
      <a href={german ? "/datenschutz#account-de" : "/datenschutz#account-en"}>
        {accounts("Privacy policy")}
      </a>
      <a href={german ? "/nutzungsbedingungen" : "/nutzungsbedingungen#en"}>
        {accounts("Terms of use")}
      </a>
      <a href="/impressum">{t("Imprint")}</a>
    </div>
  );
}
