import { getVersion } from "@tauri-apps/api/app";
import type { AccountDevice } from "@playcounter/shared";
import {
  BadgeCheck,
  CircleCheck,
  Download,
  Laptop,
  LogOut,
  Mail,
  Monitor,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  downloadAccountData,
  refreshAccount,
  syncNow,
} from "../../account/runtime";
import { HOLDS_EVERYTHING } from "../../account/records";
import { useAccount } from "../../account/session";
import type { SyncStatus } from "../../account/sync";
import { formatNumericDate, formatNumericDateTime, getT } from "../../i18n";
import { useAppStore } from "../../store";
import {
  DeleteAccountDialog,
  HoldsDialog,
  NameDialog,
  RemovePcDialog,
  SignOutDialog,
  SignOutOthersDialog,
  UseAccountLibraryDialog,
} from "../account/AccountDialogs";
import {
  alwaysHeld,
  HOLD_IDS,
  HoldPill,
  holdText,
  type HoldId,
} from "../account/HoldsParts";
import { PlayerCard } from "../account/PlayerCard";
import { Showcase } from "../account/Showcase";
import { SignInDialog } from "../account/SignInDialog";
import { syncDot, syncLine } from "../account/syncText";
import { cn } from "../cn";
import { Panel } from "../components";
import { Button } from "../primitives";

const t = getT("accounts");

function SignedOut() {
  const [signingIn, setSigningIn] = useState(false);
  const ended = useAccount((state) => state.ended);
  const points = [
    {
      icon: Monitor,
      title: t("New PC? Sign in and everything is there."),
      text: t("Games, hours, tiers, notes and shelves."),
    },
    {
      icon: RefreshCw,
      title: t("Desktop and laptop show the same."),
      text: t("What changes on one PC goes to the other."),
    },
    {
      icon: BadgeCheck,
      title: t("A player card that is yours."),
      text: t("Your hours, your top games, your S tier."),
    },
  ];
  return (
    <div className="grid max-w-[980px] gap-4">
      <Panel className="grid overflow-hidden lg:grid-cols-[1.15fr_1fr]">
        <div className="grid content-start gap-5 p-7">
          <h2 className="text-2xl font-bold leading-tight tracking-tight text-text">
            {t("Your gaming life, on every PC")}
          </h2>
          <ul className="grid gap-3">
            {points.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <Icon size={18} className="mt-0.5 shrink-0 text-accent" />
                <div>
                  <b className="block font-semibold text-text">{title}</b>
                  <span className="text-sm text-text-muted">{text}</span>
                </div>
              </li>
            ))}
          </ul>
          {ended ? (
            <p className="rounded-lg border border-border/60 bg-surface-hover/40 px-3 py-2.5 text-sm leading-6 text-text-muted">
              {t(
                "This PC was signed out of {{email}}. Sign in again and it goes on where it stopped: what it tracked since then goes to your account.",
                { email: ended.email },
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              icon={Mail}
              className="px-4 py-2.5 text-[15px]"
              onClick={() => setSigningIn(true)}
            >
              {t("Sign in with email")}
            </Button>
            <span className="text-[13px] text-text-faint">
              {t("No password. We send you a code.")}
            </span>
          </div>
        </div>
        <div className="flex items-center bg-bg/40 p-6">
          <PlayerCard preview className="w-full" />
        </div>
      </Panel>
      <Panel className="flex items-center gap-2.5 p-5 text-sm text-text-muted">
        <CircleCheck size={18} className="shrink-0 text-success" />
        <span>
          <b className="font-semibold text-text">
            {t("PlayCounter works without an account, exactly as it does now.")}
          </b>{" "}
          {t("Without one, everything stays on this PC.")}
        </span>
      </Panel>
      {signingIn ? <SignInDialog onClose={() => setSigningIn(false)} /> : null}
    </div>
  );
}

/** What the sync card says for a state, and what the player can do. */
function syncDetail(status: SyncStatus | null): {
  text: string;
  action: "sync" | "retry" | "take" | null;
} {
  if (!status) {
    return {
      text: t("Changes go to your account as you make them."),
      action: null,
    };
  }
  switch (status.state) {
    case "synced":
      return {
        text: t(
          "Last synced {{time}}. Changes go to your account as you make them.",
          { time: formatNumericDateTime(status.at) },
        ),
        action: "sync",
      };
    case "offline":
      return {
        text: t(
          "No connection to PlayCounter right now. Tracking goes on; your changes are sent when the connection is back.",
        ),
        action: "retry",
      };
    case "behind":
      return {
        text: t(
          "Another PC changed entries this PC has not taken yet. They stay as they are here; everything else syncs.",
        ),
        action: "take",
      };
    case "update-required":
      return {
        text: t(
          "Tracking goes on. Your changes wait on this PC until PlayCounter is updated.",
        ),
        action: null,
      };
    case "stopped":
      if (status.reason === "data-missing") {
        return {
          text: t(
            "Nearly everything this PC had synced is gone here. Nothing was deleted in your account.",
          ),
          action: "take",
        };
      }
      return {
        text:
          status.reason === "account-full"
            ? t("Your account is full. Tracking goes on; nothing more syncs.")
            : t(
                "One entry is too large for your account. Tracking goes on; nothing more syncs.",
              ),
        action: null,
      };
    default:
      return { text: "", action: null };
  }
}

function SyncCard({ onTake }: { onTake: () => void }) {
  const status = useAccount((state) => state.status);
  const syncing = useAccount((state) => state.syncing);
  const line = syncLine(status, syncing);
  const detail = syncDetail(status);
  return (
    <Panel className="flex flex-wrap items-center gap-4 p-5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5 font-semibold text-text">
          <span
            className={cn("h-2 w-2 shrink-0 rounded-full", syncDot[line.tone])}
          />
          {line.label}
        </div>
        <p className="mt-0.5 text-sm text-text-muted">{detail.text}</p>
      </div>
      {detail.action === "take" ? (
        <Button onClick={onTake}>{t("Use the account's library")}</Button>
      ) : detail.action ? (
        <Button
          icon={RefreshCw}
          loading={syncing}
          onClick={() => void syncNow()}
        >
          {detail.action === "retry" ? t("Try now") : t("Sync now")}
        </Button>
      ) : null}
    </Panel>
  );
}

function UpdateBanner({ needed }: { needed: string | null }) {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    void getVersion()
      .then(setCurrent)
      .catch(() => {});
  }, []);
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3.5">
      <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warning" />
      <div className="min-w-0 flex-1">
        <b className="block font-semibold text-text">
          {t("Update PlayCounter to keep syncing")}
        </b>
        <span className="text-sm text-text-muted">
          {needed && current
            ? t(
                "Another PC of your account runs PlayCounter {{needed}}. This PC has {{current}}, and every PC needs the newest version that has synced.",
                { needed, current },
              )
            : t(
                "Another PC of your account runs a newer PlayCounter, and every PC needs the newest version that has synced.",
              )}
        </span>
      </div>
      <Button
        variant="primary"
        icon={Download}
        onClick={() => {
          const store = useAppStore.getState();
          store.setSettingsGroup("about");
          store.setActiveView("settings");
        }}
      >
        {t("Open updates")}
      </Button>
    </div>
  );
}

/** What the account holds: what is always in it, and the player's
 *  choices with a way to change each. */
function HoldsCard() {
  // Everything while nobody chose: an account from before there was a choice.
  const holds = useAccount((state) => state.session?.holds) ?? HOLDS_EVERYTHING;
  const [changing, setChanging] = useState<HoldId | null>(null);
  const row =
    "flex items-center gap-3 border-t border-border/60 py-2.5 first:border-t-0";
  return (
    <Panel className="p-5">
      <h2 className="text-[15px] font-semibold text-text">
        {t("What your account holds")}
      </h2>
      <p className="mt-0.5 text-sm text-text-muted">
        {t("The same on every PC of your account.")}
      </p>
      <ul className="mt-2">
        {alwaysHeld().map((label) => (
          <li key={label} className={row}>
            <b className="min-w-0 flex-1 font-semibold text-text">{label}</b>
            <span className="shrink-0 rounded-full bg-surface-hover px-2 py-px text-[11.5px] font-semibold text-text-muted">
              {t("Always")}
            </span>
          </li>
        ))}
        {HOLD_IDS.map((id) => {
          const words = holdText(id);
          return (
            <li key={id} className={row}>
              <div className="min-w-0 flex-1">
                <b className="block font-semibold text-text">{words.name}</b>
                <div className="text-[12.5px] text-text-faint">
                  {words.about}
                </div>
              </div>
              <HoldPill inAccount={holds[id]} />
              <Button variant="ghost" onClick={() => setChanging(id)}>
                {t("Change")}
              </Button>
            </li>
          );
        })}
      </ul>
      {changing ? (
        <HoldsDialog
          id={changing}
          holds={holds}
          onClose={() => setChanging(null)}
        />
      ) : null}
    </Panel>
  );
}

function SignedIn() {
  const session = useAccount((state) => state.session);
  const status = useAccount((state) => state.status);
  const devices = useAccount((state) => state.devices);
  const addToast = useAppStore((state) => state.addToast);
  const [dialog, setDialog] = useState<
    "sign-out" | "delete" | "name" | "take" | null
  >(null);
  const [removing, setRemoving] = useState<AccountDevice | null>(null);
  const [signingOthersOut, setSigningOthersOut] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [editingShowcase, setEditingShowcase] = useState(false);

  useEffect(() => {
    void refreshAccount();
  }, []);

  if (!session) return null;

  async function download() {
    setDownloading(true);
    try {
      if (await downloadAccountData()) {
        addToast({ tone: "success", title: t("Your data is saved") });
      }
    } catch {
      addToast({
        tone: "error",
        title: t("Your data could not be saved"),
        detail: t(
          "Could not reach PlayCounter. Check your connection and try again.",
        ),
      });
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="grid max-w-[980px] gap-4">
      {status?.state === "update-required" ? (
        <UpdateBanner needed={status.minAppVersion} />
      ) : null}
      <PlayerCard
        onEditName={() => setDialog("name")}
        onEditShowcase={() => setEditingShowcase(true)}
      />
      <Showcase
        editing={editingShowcase}
        onDone={() => setEditingShowcase(false)}
      />
      <SyncCard onTake={() => setDialog("take")} />
      <div className="grid gap-4 lg:grid-cols-2">
        <HoldsCard />
        <Panel className="p-5">
          <h2 className="text-[15px] font-semibold text-text">
            {t("Your PCs")}
          </h2>
          <ul className="mt-2">
            {devices.map((device) => {
              const here = device.id === session.deviceId;
              const Icon = here ? Monitor : Laptop;
              return (
                <li
                  key={device.id}
                  className="flex items-center gap-3 border-t border-border/60 py-2.5 first:border-t-0"
                >
                  <Icon size={18} className="shrink-0 text-text-muted" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <b className="truncate font-semibold text-text">
                        {device.name}
                      </b>
                      {here ? (
                        <span className="shrink-0 rounded-full bg-surface-hover px-2 py-px text-[11.5px] font-semibold text-text-muted">
                          {t("This PC")}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[12.5px] text-text-faint">
                      {t("Last seen {{date}}", {
                        date: formatNumericDate(device.lastSeenAt),
                      })}
                    </div>
                  </div>
                  {here ? null : (
                    <Button variant="ghost" onClick={() => setRemoving(device)}>
                      {t("Remove")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {devices.length > 1 ? (
            <div className="mt-3">
              <Button icon={LogOut} onClick={() => setSigningOthersOut(true)}>
                {t("Sign out all other PCs")}
              </Button>
            </div>
          ) : null}
          <p className="mt-3 text-[12.5px] text-text-faint">
            {t(
              "A PC that has not synced for three months is signed out by itself. Its library stays on it.",
            )}
          </p>
        </Panel>
        <Panel className="p-5 lg:col-span-2">
          <h2 className="text-[15px] font-semibold text-text">
            {t("Account")}
          </h2>
          <p className="mt-0.5 truncate text-sm text-text-muted">
            {session.email}
          </p>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <Button icon={LogOut} onClick={() => setDialog("sign-out")}>
              {t("Sign out")}
            </Button>
            <Button
              icon={Download}
              loading={downloading}
              onClick={() => void download()}
            >
              {t("Download my data")}
            </Button>
            <Button
              icon={Trash2}
              className="border-danger-border bg-danger-tint text-danger hover:bg-danger-tint"
              onClick={() => setDialog("delete")}
            >
              {t("Delete account")}
            </Button>
          </div>
          <p className="mt-3 text-[12.5px] text-text-faint">
            {t(
              "Settings, launcher sign-ins, paths and launch files stay on each PC.",
            )}
          </p>
        </Panel>
      </div>
      {dialog === "sign-out" ? (
        <SignOutDialog onClose={() => setDialog(null)} />
      ) : dialog === "delete" ? (
        <DeleteAccountDialog onClose={() => setDialog(null)} />
      ) : dialog === "name" ? (
        <NameDialog onClose={() => setDialog(null)} />
      ) : dialog === "take" ? (
        <UseAccountLibraryDialog onClose={() => setDialog(null)} />
      ) : null}
      {removing ? (
        <RemovePcDialog device={removing} onClose={() => setRemoving(null)} />
      ) : null}
      {signingOthersOut ? (
        <SignOutOthersDialog onClose={() => setSigningOthersOut(false)} />
      ) : null}
    </div>
  );
}

export default function AccountView() {
  const signedIn = useAccount((state) => Boolean(state.session));
  return signedIn ? <SignedIn /> : <SignedOut />;
}
