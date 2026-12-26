import { AccountApiError } from "@playcounter/core/account/api";
import type { AccountDevice, AccountHolds } from "@playcounter/shared";
import {
  Cloud,
  CloudDownload,
  KeyRound,
  LogOut,
  Monitor,
  Pencil,
  Smartphone,
  Trash2,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { hasNotes } from "@playcounter/core/account/records";
import {
  deleteCodePendingFor,
  forgetDeleteCodeSent,
  rememberDeleteCodeSent,
} from "../../account/pendingCode";
import {
  backUpThisPc,
  deleteAccount,
  removeAccountPc,
  renameAccount,
  requestDeleteAccountCode,
  setAccountHolds,
  signOutOfAccount,
  signOutOtherPcs,
  takeAccountLibrary,
  type JoinQuestionData,
} from "../../account/runtime";
import { useAccount } from "../../account/session";
import { getT } from "../../i18n";
import { RateLimitError, rateLimitMessage } from "../../rateLimitedFetch";
import { resetLocalData } from "../../resetLocalData";
import { persistableState, useAppStore, useToolUsage } from "../../store";
import { createPersistedPayload } from "../../persistence";
import { hasToolTime } from "../../toolUsage";
import { cn } from "../cn";
import { Button, Input, Modal } from "../primitives";
import { holdText, type HoldId } from "./HoldsParts";
import { EndVisitDialog, useVisiting } from "./VisitParts";
import {
  backupFailedToast,
  SyncBeforeResetNote,
  useSyncBeforeReset,
} from "./SyncBeforeReset";
import { AccountLibraryWindow } from "./JoinQuestion";
import { usePlayerProfileArt } from "./profileArt";

const t = getT("accounts");

const unreachable = () =>
  t("Could not reach PlayCounter. Check your connection and try again.");

export function Choice({
  selected,
  title,
  text,
  disabled,
  onSelect,
}: {
  selected: boolean;
  title: string;
  text: string;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex w-full gap-3 rounded-lg border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        selected
          ? "border-accent/70 bg-accent-tint"
          : "border-border bg-bg/50 hover:bg-surface-hover",
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-2",
          selected ? "border-accent" : "border-text-faint",
        )}
      >
        {selected ? <span className="h-2 w-2 rounded-full bg-accent" /> : null}
      </span>
      <span>
        <b className="block font-semibold text-text">{title}</b>
        <span className="text-sm text-text-muted">{text}</span>
      </span>
    </button>
  );
}

/**
 * Signing out: keep tracking locally, or reset this PC. A reset erases this
 * PC's PlayCounter data, so it asks once more and says what goes (Phil,
 * 2026-11-30: "Start fresh sollte klar machen, dass das nen Reset ist").
 */
export function SignOutDialog({ onClose }: { onClose: () => void }) {
  const [fresh, setFresh] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const addToast = useAppStore((state) => state.addToast);
  // Absent: nobody chose, and the account holds everything.
  const holds = useAccount((state) => state.session?.holds ?? null);
  // Signing out of a visit ends it: nothing of the guest's stays here.
  const visiting = useVisiting();
  // Before a reset: what waits is sent, and the window says how that went.
  const check = useSyncBeforeReset(confirming);
  // What only this PC has and the reset erases: said when there is any.
  const onlyHere = useMemo(() => {
    if (!confirming || !holds) return { notes: false, softwareTime: false };
    return {
      notes:
        !holds.notes &&
        hasNotes({ ...createPersistedPayload(persistableState()) }),
      softwareTime:
        !holds.softwareTime && hasToolTime(useToolUsage.getState().toolUsage),
    };
  }, [confirming, holds]);

  async function signOut() {
    setBusy(true);
    if (fresh) {
      // Whatever the account holds: this PC's data is in a file first.
      try {
        await backUpThisPc();
      } catch (error) {
        addToast(backupFailedToast(error));
        setBusy(false);
        return;
      }
    }
    await signOutOfAccount();
    if (fresh) {
      // Empties this PC and starts PlayCounter again.
      await resetLocalData().catch((error) =>
        addToast({
          tone: "error",
          title: t("Couldn't reset this PC"),
          detail: error instanceof Error ? error.message : String(error),
        }),
      );
      return;
    }
    addToast({
      tone: "info",
      title: t("Signed out"),
      detail: t("Your library stays on this PC."),
    });
    onClose();
  }

  if (visiting) return <EndVisitDialog onClose={onClose} />;

  if (confirming) {
    return (
      <Modal
        size="sm"
        labelId="account-sign-out-title"
        title={t("Reset this PC?")}
        icon={Trash2}
        onClose={busy ? () => {} : onClose}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              {t("Back")}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              disabled={check === "checking"}
              onClick={() => void signOut()}
            >
              {t("Erase and sign out")}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm leading-6 text-text-muted">
          <p>
            {t(
              "Signs you out and clears all PlayCounter data on this PC (library, history, settings, launcher sign-ins, folders, and launch files), then restarts like a fresh install.",
            )}
          </p>
          <p>
            {t(
              "Your account keeps your games and hours, tiers, shelves and milestones. Sign in again and they come back.",
            )}
          </p>
          {onlyHere.notes ? (
            <p className="font-medium text-danger">
              {t("Your notes are only on this PC and are erased with it.")}
            </p>
          ) : null}
          {onlyHere.softwareTime ? (
            <p className="font-medium text-danger">
              {t("Your software time is only on this PC and is erased with it.")}
            </p>
          ) : null}
          <SyncBeforeResetNote state={check} />
          <p>{t("Backup files are kept.")}</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      size="sm"
      labelId="account-sign-out-title"
      title={t("Sign out on this PC")}
      icon={LogOut}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant={fresh ? "danger" : "primary"}
            loading={busy}
            onClick={() => (fresh ? setConfirming(true) : void signOut())}
          >
            {t("Sign out")}
          </Button>
        </div>
      }
    >
      <p className="mb-4 leading-6 text-text-muted">
        {t("Your account keeps everything. What should this PC do?")}
      </p>
      <div role="radiogroup" className="grid gap-2.5">
        <Choice
          selected={!fresh}
          title={t("Keep tracking locally")}
          text={t(
            "Your library stays here as a local copy. PlayCounter keeps working without an account.",
          )}
          onSelect={() => setFresh(false)}
        />
        <Choice
          selected={fresh}
          title={t("Reset this PC")}
          text={t(
            "Clears PlayCounter data on this PC for a fresh start. Your account keeps everything.",
          )}
          onSelect={() => setFresh(true)}
        />
      </div>
    </Modal>
  );
}

function deleteCodeError(error: unknown) {
  if (error instanceof RateLimitError) return rateLimitMessage();
  if (error instanceof AccountApiError) {
    if (error.code === "wrong-code") {
      return t("This code is wrong or no longer valid.");
    }
    if (error.code === "code-sent-recently") {
      return t(
        "A code was sent a moment ago. Look in your inbox and your spam folder, or try again in a minute.",
      );
    }
    if (
      error.code === "code-not-sent" ||
      error.code === "sign-in-unavailable"
    ) {
      return t("The code could not be sent. Try again in a moment.");
    }
    if (error.status === 429) {
      return t("Too many code requests. Try again later.");
    }
  }
  return unreachable();
}

/** A 6-digit code sent to the account's email address confirms the deletion:
 *  access to a signed-in client alone cannot delete the account. */
export function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const accountId = useAccount((state) => state.session?.accountId ?? "");
  const email = useAccount((state) => state.session?.email ?? "");
  const [step, setStep] = useState<"confirm" | "code">(() =>
    deleteCodePendingFor(accountId) ? "code" : "confirm",
  );
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const addToast = useAppStore((state) => state.addToast);

  async function sendCode(again = false) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await requestDeleteAccountCode();
      rememberDeleteCodeSent(accountId);
      setCode("");
      setStep("code");
      if (again) setNotice(t("A new code is on its way."));
    } catch (caught) {
      if (
        caught instanceof AccountApiError &&
        caught.code === "code-sent-recently"
      ) {
        rememberDeleteCodeSent(accountId);
        setStep("code");
        setNotice(deleteCodeError(caught));
        return;
      }
      setError(deleteCodeError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (code.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteAccount(code);
      forgetDeleteCodeSent();
      addToast({
        tone: "info",
        title: t("Your account is deleted"),
        detail: t("Your library stays on this PC."),
      });
      onClose();
    } catch (caught) {
      setError(deleteCodeError(caught));
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (step === "confirm") void sendCode();
    else if (code.length === 6) void confirmDelete();
  }

  const onConfirm = step === "confirm";
  return (
    <Modal
      size="md"
      labelId="account-delete-title"
      title={t("Delete your account?")}
      icon={onConfirm ? Trash2 : KeyRound}
      onClose={busy ? () => {} : onClose}
      footer={
        onConfirm ? (
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="account-delete-form"
              loading={busy}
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
                  setError(null);
                  setNotice(null);
                  setStep("confirm");
                }}
              >
                {t("Back")}
              </Button>
              <Button
                variant="danger"
                type="submit"
                form="account-delete-form"
                loading={busy}
                disabled={code.length !== 6}
              >
                {t("Delete account")}
              </Button>
            </div>
          </div>
        )
      }
    >
      <form
        id="account-delete-form"
        noValidate
        onSubmit={submit}
        className="grid gap-3"
      >
        {onConfirm ? (
          <>
            <p className="leading-6 text-text-muted">
              {t(
                "Everything in your account will be permanently deleted across all PCs. This PC keeps its local library and keeps working without an account.",
              )}
            </p>
            <p className="text-[13px] text-text-faint">
              {t("To confirm, we send a 6-digit code to {{email}}.", { email })}
            </p>
          </>
        ) : (
          <>
            <p className="leading-6 text-text-muted">
              {t(
                "We sent 6 digits to {{email}}. The code works for 10 minutes.",
                { email },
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
            <p className="text-[13px] text-text-faint">
              {t(
                "Everything in your account will be permanently deleted across all PCs. This PC keeps its local library and keeps working without an account.",
              )}
            </p>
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

/** Asks before every other PC of the account is signed out. */
export function SignOutOthersDialog({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    setBusy(true);
    setError(null);
    try {
      await signOutOtherPcs();
      onClose();
    } catch {
      setError(unreachable());
      setBusy(false);
    }
  }

  return (
    <Modal
      size="sm"
      labelId="account-sign-out-others-title"
      title={t("Sign out all other PCs?")}
      icon={LogOut}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={() => void signOut()}
          >
            {t("Sign out all other PCs")}
          </Button>
        </div>
      }
    >
      <p className="leading-6 text-text-muted">
        {t(
          "All other PCs will be signed out. They'll keep their local libraries, and your account stays intact. Sign in with a new code to sync them again.",
        )}
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}

/**
 * One thing the account holds or not: two visible answers, and what the
 * change does to the data, said before it is made. `holds` is what the
 * account holds now.
 */
export function HoldsDialog({
  id,
  holds,
  start,
  onClose,
}: {
  id: HoldId;
  holds: AccountHolds;
  /** The answer the player clicked in the list, picked already. */
  start?: boolean;
  onClose: () => void;
}) {
  const [inAccount, setInAccount] = useState(start ?? holds[id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const words = holdText(id);
  const differs = inAccount !== holds[id];
  const change = inAccount ? words.putIn : words.takeOut;

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      await setAccountHolds({ ...holds, [id]: inAccount });
      onClose();
    } catch {
      setError(unreachable());
      setBusy(false);
    }
  }

  return (
    <Modal
      size="sm"
      labelId="account-holds-title"
      title={words.name}
      icon={Cloud}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!differs}
            loading={busy}
            onClick={() => void apply()}
          >
            {differs ? change.action : t("Nothing to change")}
          </Button>
        </div>
      }
    >
      <p className="mb-3 leading-6 text-text-muted">{words.lead}</p>
      <div
        role="radiogroup"
        aria-labelledby="account-holds-title"
        className="grid gap-2"
      >
        <Choice
          selected={inAccount}
          title={t("In my account")}
          text={t("The same on every PC")}
          onSelect={() => setInAccount(true)}
        />
        <Choice
          selected={!inAccount}
          title={t("Only on each PC")}
          text={t("Never sent to the account")}
          onSelect={() => setInAccount(false)}
        />
      </div>
      {differs ? (
        <div className="mt-3.5">
          <b className="block font-semibold text-text">{change.title}</b>
          <p className="mt-0.5 leading-6 text-text-muted">{change.text}</p>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}

export function RemovePcDialog({
  device,
  name = device.name,
  onClose,
}: {
  device: AccountDevice;
  /** What the player calls it, when they named it. */
  name?: string;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await removeAccountPc(device.id);
      onClose();
    } catch {
      setError(unreachable());
      setBusy(false);
    }
  }

  return (
    <Modal
      size="sm"
      labelId="account-remove-pc-title"
      title={t("Remove {{name}}?", { name })}
      icon={device.kind === "ios" ? Smartphone : Monitor}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={() => void remove()}
          >
            {t("Remove")}
          </Button>
        </div>
      }
    >
      <p className="leading-6 text-text-muted">
        {device.kind === "visit"
          ? t(
              "That PC removes your data the next time it is online. Your account keeps everything.",
            )
          : device.kind === "ios"
            ? t(
                "That iPhone is signed out of your account. Your account keeps everything.",
              )
            : t(
                "That PC is signed out of your account. Its library stays on it, and your account keeps everything.",
              )}
      </p>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Modal>
  );
}

export function NameDialog({ onClose }: { onClose: () => void }) {
  const current = useAccount((state) => state.session?.displayName ?? "");
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await renameAccount(name.trim() || null);
      onClose();
    } catch {
      setError(unreachable());
      setBusy(false);
    }
  }

  return (
    <Modal
      size="sm"
      labelId="account-name-title"
      title={t("Your name")}
      icon={Pencil}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="account-name-form"
            loading={busy}
          >
            {t("Save")}
          </Button>
        </div>
      }
    >
      <form id="account-name-form" onSubmit={submit} className="grid gap-3">
        <Input
          data-autofocus
          aria-label={t("Your name")}
          maxLength={40}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-11 w-full text-[15px]"
        />
        <p className="text-[13px] text-text-faint">
          {t("The name on your card. It does not have to be unique.")}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

/**
 * For a PC that fell behind or lost its data: asks, then lets the
 * account's library replace what is here.
 */
export function UseAccountLibraryDialog({ onClose }: { onClose: () => void }) {
  const [question, setQuestion] = useState<{
    step: JoinQuestionData;
    answer: (yes: boolean) => void;
  } | null>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  // After the yes the window stays until the app starts again
  // (docs/account-merge-plan.md, "Step 8", 18).
  const [loading, setLoading] = useState(false);
  const email = useAccount((state) => state.session?.email ?? "");
  const art = usePlayerProfileArt();

  async function start() {
    setStarted(true);
    setFailed(false);
    const outcome = await takeAccountLibrary(
      (step) =>
        new Promise<boolean>((resolve) =>
          setQuestion({
            step,
            answer: (yes) => {
              if (yes) setLoading(true);
              else setQuestion(null);
              resolve(yes);
            },
          }),
        ),
    );
    if (outcome === "cancelled") onClose();
    else if (outcome === "failed") {
      setQuestion(null);
      setLoading(false);
      setFailed(true);
    }
    // "reloading": the app starts again with the account's library.
  }

  if (question && question.step.kind === "replace") {
    return (
      <AccountLibraryWindow
        labelId="account-take-title"
        question={question.step}
        email={email}
        picture={art.picture ? { coverUrl: art.picture, crop: art.crop } : null}
        cancelLabel={t("Cancel")}
        onCancel={() => question.answer(false)}
        onUse={() => question.answer(true)}
        working={loading}
      />
    );
  }

  return (
    <Modal
      size="sm"
      labelId="account-take-title"
      title={t("Use the account's library")}
      icon={CloudDownload}
      onClose={started && !failed ? () => {} : onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button
            variant="ghost"
            disabled={started && !failed}
            onClick={onClose}
          >
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            loading={started && !failed}
            onClick={() => void start()}
          >
            {t("Preview my account")}
          </Button>
        </div>
      }
    >
      <p className="leading-6 text-text-muted">
        {t(
          "PlayCounter will show you what's in your account first. Nothing changes until you confirm.",
        )}
      </p>
      {failed ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {unreachable()}
        </p>
      ) : null}
    </Modal>
  );
}
