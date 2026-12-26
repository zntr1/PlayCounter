import {
  DoorOpen,
  LogOut,
  MapPin,
  ShieldCheck,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { endVisitHere } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { getT } from "../../i18n";
import { NoticeCard } from "../NoticeCard";
import { Button, Modal } from "../primitives";

/* A visit: signed in on someone else's PC (docs/visit-mode-plan.md). What
   the guest sees of it: the card above every page, the end, and what is off
   while it lasts. */

const t = getT("accounts");

/** Whether this PC is signed in for a visit. */
export const useVisiting = () =>
  useAccount((state) => state.session?.visit === true);

/** Above every page while a visit lasts; it cannot be closed. */
export function VisitNotice() {
  const visiting = useVisiting();
  const [ending, setEnding] = useState(false);
  if (!visiting) return null;
  return (
    <>
      <NoticeCard
        tone="accent"
        icon={<MapPin size={18} />}
        title={t("You're signed in as a guest")}
        text={t(
          "Your playtime counts toward your account. Sign out when you're done to leave no trace. Closing PlayCounter also ends guest mode.",
        )}
        actions={
          <Button
            variant="secondary"
            icon={LogOut}
            onClick={() => setEnding(true)}
            className="px-3 py-1.5"
          >
            {t("Sign out")}
          </Button>
        }
      />
      {ending ? <EndVisitDialog onClose={() => setEnding(false)} /> : null}
    </>
  );
}

/** Signing out of a visit ends it: what goes, what stays, then the end. */
export function EndVisitDialog({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [unsent, setUnsent] = useState(false);

  async function finish(discard = false) {
    setBusy(true);
    try {
      if (!(await endVisitHere({ discard }))) {
        setUnsent(true);
        setBusy(false);
      }
    } catch {
      // Recovery runs before the library is mounted.
      window.location.reload();
    }
  }
  const holds = useAccount((state) => state.session?.holds ?? null);
  const line = (Icon: LucideIcon, tone: string, text: string) => (
    <li className="flex gap-2.5">
      <Icon size={15} aria-hidden="true" className={`mt-1 shrink-0 ${tone}`} />
      <span>{text}</span>
    </li>
  );
  return (
    <Modal
      size="sm"
      labelId="account-end-visit-title"
      title={t("Leave guest mode")}
      icon={DoorOpen}
      onClose={busy ? () => {} : onClose}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </Button>
          {unsent && (
            <Button variant="ghost" disabled={busy} onClick={() => void finish(true)}>
              {t("Discard unsent changes and sign out")}
            </Button>
          )}
          <Button
            variant="primary"
            icon={LogOut}
            loading={busy}
            onClick={() => void finish()}
          >
            {unsent ? t("Retry upload") : t("Sign out and remove my data")}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-6 text-text-muted">
        <p>
          {t(
            "Your data will be removed from this PC, the owner's library will return, and PlayCounter will restart.",
          )}
        </p>
        <ul className="space-y-2">
          {line(
            Trash2,
            "text-danger",
            t(
              "Removed from this PC: your guest library, play history, and notes.",
            ),
          )}
          {unsent ? (
            <li role="alert" className="font-medium text-danger">
              {t("Your latest playtime and changes haven't finished syncing yet. Try uploading again before leaving, or they will be lost when you sign out or quit.")}
            </li>
          ) : line(
            ShieldCheck,
            "text-success",
            t("Signing out ends active sessions and uploads your playtime before clearing guest mode."),
          )}
        </ul>
        {holds && !holds.notes ? (
          <p className="font-medium text-danger">
            {t("Your notes are only on this PC and are erased with it.")}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

/** Why a backup, an export, an import or Start over is off during a visit. */
export const offDuringVisitText = () =>
  t(
    "Disabled in guest mode so none of your data is saved here and the owner's library stays untouched.",
  );

/** In place of a page that is off during a visit: launcher imports and the
 *  launcher accounts. */
export function NotDuringVisit() {
  return (
    <div className="mx-auto mt-10 grid max-w-[460px] justify-items-center gap-3 text-center">
      <span
        aria-hidden="true"
        className="grid h-12 w-12 place-items-center rounded-[14px] bg-accent/15 text-accent-ink ring-1 ring-inset ring-accent/25"
      >
        <MapPin size={22} />
      </span>
      <h2 className="text-lg font-semibold text-text">
        {t("Unavailable in guest mode")}
      </h2>
      <p className="leading-6 text-text-muted">
        {t(
          "Launcher imports are disabled in guest mode so this PC's games don't get added to your account.",
        )}
      </p>
    </div>
  );
}
