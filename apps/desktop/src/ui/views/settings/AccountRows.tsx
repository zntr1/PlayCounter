import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import type { AccountDevice } from "@playcounter/shared";
import {
  Download,
  ExternalLink,
  Laptop,
  LogOut,
  Mail,
  MapPin,
  Monitor,
  RefreshCw,
  Smartphone,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  downloadAccountData,
  refreshAccount,
  syncNow,
} from "../../../account/runtime";
import { leftOutName } from "../../../account/leftOutName";
import { HOLDS_EVERYTHING } from "@playcounter/core/account/records";
import {
  iphoneComputerName,
  pcLabel,
  type PcNames,
} from "@playcounter/core/pcNames";
import { useAccount } from "../../../account/session";
import type { SyncStatus } from "@playcounter/core/account/sync";
import { formatNumericDate, formatNumericDateTime, getT } from "../../../i18n";
import { useAppStore } from "../../../store";
import { thisPcName } from "../../../thisPc";
import {
  DeleteAccountDialog,
  HoldsDialog,
  RemovePcDialog,
  SignOutDialog,
  SignOutOthersDialog,
  UseAccountLibraryDialog,
} from "../../account/AccountDialogs";
import type { HoldId } from "../../account/HoldsParts";
import { HoldsList } from "../../account/HoldsList";
import { ProfileAvatar, usePlayerProfileArt } from "../../account/profileArt";
import { SignInDialog } from "../../account/SignInDialog";
import { useVisiting } from "../../account/VisitParts";
import { syncDot, syncLine } from "../../account/syncText";
import { cn } from "../../cn";
import { Button } from "../../primitives";
import { RenamePcDialog } from "../../RenamePcDialog";
import { SettingsRow, type SettingsRowProps } from "./SettingsKit";

const t = getT("accounts");
const shellT = getT("shell");

/** The library in a browser (docs/web-library-plan.md). lib.rs knows it. */
export const WEB_LIBRARY_URL = "https://playcounter.app/me/";

/** Whether this PC is signed in to an account: the rows of the Account
 *  group show one or the other. */
export const signedIn = () => useAccount.getState().session !== null;

/** Without an account: that this PC has none, and the way to sign in. */
export function SignInRow({ level, disabled }: SettingsRowProps) {
  const [signingIn, setSigningIn] = useState(false);
  return (
    <>
      <SettingsRow
        id="accountSignIn"
        level={level}
        disabled={disabled}
        title={t("Not signed in")}
        description={t(
          "Sign in to keep your library on every PC. No password: we send you a code.",
        )}
        control={
          <Button
            variant="primary"
            icon={Mail}
            disabled={disabled}
            onClick={() => setSigningIn(true)}
          >
            {t("Sign in with email")}
          </Button>
        }
      />
      {signingIn ? <SignInDialog onClose={() => setSigningIn(false)} /> : null}
    </>
  );
}

/** What the sync row says for a state, and what the player can do. */
function syncDetail(status: SyncStatus | null): {
  text: string;
  action: "sync" | "retry" | "take" | null;
} {
  if (!status) {
    return {
      text: t("Changes sync automatically."),
      action: null,
    };
  }
  switch (status.state) {
    case "synced": {
      const leftOut = status.leftOut ?? [];
      if (leftOut.length > 0) {
        // Too large, or a character the account cannot store: it would
        // refuse everything sent with it (docs/account-merge-plan.md, B6).
        // Named by the game, shelf or file the player knows it by; an entry
        // with no such name is not named at all (the log has the record).
        const known = useAppStore.getState();
        const name = leftOut
          .map((entry) => leftOutName(entry, known))
          .find((found) => found !== null);
        const one = leftOut.length === 1;
        return {
          text: name
            ? one
              ? t(
                  "{{name}} is too large to sync and stays on this PC. Everything else still syncs.",
                  { name },
                )
              : t(
                  "Some items (including {{name}}) are too large to sync and stay on this PC. Everything else still syncs.",
                  { name },
                )
            : one
              ? t(
                  "One item is too large to sync and stays on this PC. Everything else still syncs.",
                )
              : t(
                  "Some items are too large to sync and stay on this PC. Everything else still syncs.",
                ),
          action: "sync",
        };
      }
      return {
        text: t(
          "Last synced {{time}}. Changes sync automatically.",
          { time: formatNumericDateTime(status.at) },
        ),
        action: "sync",
      };
    }
    case "offline":
      return {
        text: t(
          "Can't reach PlayCounter right now. Tracking continues, and your changes will sync once you're back online.",
        ),
        action: "retry",
      };
    case "behind":
      return {
        text: t(
          "Another PC updated some items that haven't synced here yet. They'll stay as they are for now; everything else keeps syncing.",
        ),
        action: "take",
      };
    case "update-required":
      return {
        text: t(
          "Tracking continues. Your changes will sync once you update PlayCounter.",
        ),
        action: null,
      };
    case "stopped":
      if (status.reason === "data-missing") {
        return {
          text: t(
            "Most of your synced library is missing on this PC. Don't worry, nothing was deleted from your account.",
          ),
          action: "take",
        };
      }
      if (status.reason === "not-saved") {
        return {
          text: t(
            "Changes can't be saved on this PC right now, so syncing is paused. It continues once saving works again.",
          ),
          action: null,
        };
      }
      return {
        text:
          status.reason === "account-full"
            ? t("Your account is full. Tracking continues locally, but new changes won't sync.")
            : t(
                "An item is too large to sync. Tracking continues locally, but syncing is paused.",
              ),
        action: null,
      };
    default:
      return { text: "", action: null };
  }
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
                "Another PC on your account is running PlayCounter {{needed}} (this PC has {{current}}). Update to keep syncing.",
                { needed, current },
              )
            : t(
                "Another PC on your account is running a newer version of PlayCounter. Update this PC to keep syncing.",
              )}
        </span>
      </div>
      <Button
        variant="primary"
        icon={Download}
        onClick={() => useAppStore.getState().setSettingsGroup("about")}
      >
        {t("Open updates")}
      </Button>
    </div>
  );
}

/** The sync state in a few words, what it means, and what the player can do. */
export function SyncRow({ level, disabled }: SettingsRowProps) {
  const status = useAccount((state) => state.status);
  const syncing = useAccount((state) => state.syncing);
  const [taking, setTaking] = useState(false);
  const line = syncLine(status, syncing);
  const detail = syncDetail(status);
  return (
    <>
      <SettingsRow
        id="accountSync"
        level={level}
        disabled={disabled}
        icon={
          <span
            className={cn("h-2 w-2 shrink-0 rounded-full", syncDot[line.tone])}
          />
        }
        title={line.label}
        description={detail.text}
        control={
          detail.action === "take" ? (
            <Button disabled={disabled} onClick={() => setTaking(true)}>
              {t("Use the account's library")}
            </Button>
          ) : detail.action ? (
            <Button
              icon={RefreshCw}
              loading={syncing}
              disabled={disabled}
              onClick={() => void syncNow()}
            >
              {detail.action === "retry" ? t("Try now") : t("Sync now")}
            </Button>
          ) : null
        }
        below={
          status?.state === "update-required" ? (
            <UpdateBanner needed={status.minAppVersion} />
          ) : null
        }
      />
      {taking ? (
        <UseAccountLibraryDialog onClose={() => setTaking(false)} />
      ) : null}
    </>
  );
}

const listRow =
  "flex items-center gap-3 border-border/60 bg-bg/35 py-2 pl-3 pr-2 [&:not(:first-child)]:border-t";
const pill =
  "shrink-0 rounded-full bg-surface-hover px-2 py-px text-[11.5px] font-semibold text-text-muted";

/** What the account holds: what is always in it, the player's choices,
 *  and what is coming (HoldsList). */
export function HoldsRow({ level, disabled, searchResult }: SettingsRowProps) {
  // Everything while nobody chose: an account from before there was a choice.
  const holds = useAccount((state) => state.session?.holds) ?? HOLDS_EVERYTHING;
  // The answer the player clicked; the dialog says what it does first.
  const [changing, setChanging] = useState<{
    id: HoldId;
    inAccount: boolean;
  } | null>(null);
  return (
    <>
      <SettingsRow
        id="accountHolds"
        level={level}
        disabled={disabled}
        title={t("What your account holds")}
        description={t("Synced across all your PCs.")}
        below={
          <HoldsList
            holds={holds}
            disabled={disabled}
            defaultExpanded={searchResult ?? false}
            onChoose={(id, inAccount) => setChanging({ id, inAccount })}
          />
        }
      />
      {changing ? (
        <HoldsDialog
          id={changing.id}
          holds={holds}
          start={changing.inAccount}
          onClose={() => setChanging(null)}
        />
      ) : null}
    </>
  );
}

function deviceLabels(device: AccountDevice, names: PcNames, here = false) {
  if (device.kind === "pc") {
    // The account hears of a new computer name at the next sign-in.
    const original = (here && thisPcName()) || device.name;
    return { original, name: pcLabel(original, names) };
  }
  if (device.kind === "ios" && device.installUuid) {
    // Older sign-ins can still say "iPhone" or have a personal device name.
    const original = iphoneComputerName(device.installUuid);
    const fallback = device.name === "iPhone" ? original : device.name;
    return { original, name: names[original.toLowerCase()]?.name ?? fallback };
  }
  return { original: device.name, name: device.name };
}

/** The PCs of the account, with a way to remove the others or sign them
 *  all out. Asks the server for the list each time it shows. */
export function PcsRow({ level, disabled }: SettingsRowProps) {
  const session = useAccount((state) => state.session);
  const devices = useAccount((state) => state.devices);
  const pcNames = useAppStore((state) => state.pcNames);
  const [removing, setRemoving] = useState<AccountDevice | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [signingOthersOut, setSigningOthersOut] = useState(false);
  useEffect(() => {
    void refreshAccount();
  }, []);
  return (
    <>
      <SettingsRow
        id="accountPcs"
        level={level}
        disabled={disabled}
        title={t("Your PCs and browsers")}
        description={t(
          "PCs and browsers inactive for 3 months are signed out automatically. Local PC libraries stay intact.",
        )}
        control={
          devices.length > 1 ? (
            <Button
              icon={LogOut}
              disabled={disabled}
              onClick={() => setSigningOthersOut(true)}
            >
              {t("Sign out all other PCs")}
            </Button>
          ) : null
        }
        below={
          devices.length ? (
            <ul className="overflow-hidden rounded-[10px] border border-border">
              {devices.map((device) => {
                const here = device.id === session?.deviceId;
                const browser = device.kind === "web";
                const visit = device.kind === "visit";
                const { original, name } = deviceLabels(device, pcNames, here);
                const Icon =
                  browser || device.kind === "ios"
                    ? Smartphone
                    : visit
                      ? MapPin
                      : here
                        ? Monitor
                        : Laptop;
                return (
                  <li key={device.id} className={cn(listRow, "min-h-11")}>
                    <Icon size={17} className="shrink-0 text-text-muted" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <b className="truncate text-sm font-medium text-text">
                          {name}
                        </b>
                        {here ? (
                          <span className={pill}>{t("This PC")}</span>
                        ) : null}
                        {browser ? (
                          <span className={pill}>{t("Browser")}</span>
                        ) : null}
                        {visit ? (
                          <span className={pill}>{t("Guest")}</span>
                        ) : null}
                      </div>
                      <div className="text-[12.5px] text-text-faint">
                        {browser
                          ? t("View only · Last seen {{date}}", {
                              date: formatNumericDate(device.lastSeenAt),
                            })
                          : visit
                            ? t("Guest since {{date}}. Last seen {{seen}}", {
                                date: formatNumericDate(device.createdAt),
                                seen: formatNumericDate(device.lastSeenAt),
                              })
                            : name !== original
                              ? t("{{computer}} · Last seen {{date}}", {
                                  computer: original,
                                  date: formatNumericDate(device.lastSeenAt),
                                })
                              : t("Last seen {{date}}", {
                                  date: formatNumericDate(device.lastSeenAt),
                                })}
                      </div>
                    </div>
                    {device.kind === "pc" ? (
                      <Button
                        variant="ghost"
                        disabled={disabled}
                        className="h-[30px] px-2.5 text-[13px]"
                        onClick={() => setRenaming(original)}
                      >
                        {t("Rename")}
                      </Button>
                    ) : null}
                    {here ? null : (
                      <Button
                        variant="ghost"
                        disabled={disabled}
                        className="h-[30px] px-2.5 text-[13px]"
                        onClick={() => setRemoving(device)}
                      >
                        {t("Remove")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null
        }
      />
      {removing ? (
        <RemovePcDialog
          device={removing}
          name={deviceLabels(removing, pcNames).name}
          onClose={() => setRemoving(null)}
        />
      ) : null}
      {renaming ? (
        <RenamePcDialog
          computerName={renaming}
          onClose={() => setRenaming(null)}
        />
      ) : null}
      {signingOthersOut ? (
        <SignOutOthersDialog onClose={() => setSigningOthersOut(false)} />
      ) : null}
    </>
  );
}

/** The library in any browser, a phone's too: where it is. */
export function WebLibraryRow({ level, disabled }: SettingsRowProps) {
  const addToast = useAppStore((state) => state.addToast);
  return (
    <SettingsRow
      id="accountWeb"
      level={level}
      disabled={disabled}
      title={t("Your library on your phone")}
      description={t(
        "Open playcounter.app/me in any browser and sign in with your account email. It's view-only, so nothing there can change your library.",
      )}
      control={
        <Button
          icon={ExternalLink}
          disabled={disabled}
          onClick={() =>
            void invoke("open_external_url", { url: WEB_LIBRARY_URL }).catch(
              () =>
                addToast({
                  tone: "error",
                  title: shellT("Could not open {{label}}", {
                    label: "playcounter.app/me",
                  }),
                }),
            )
          }
        >
          {t("Open in browser")}
        </Button>
      }
    />
  );
}

/** The address this PC is signed in with, and signing out. */
export function SignOutRow({ level, disabled }: SettingsRowProps) {
  const email = useAccount((state) => state.session?.email ?? "");
  const displayName = useAccount(
    (state) => state.session?.displayName?.trim() || null,
  );
  const art = usePlayerProfileArt();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <>
      <SettingsRow
        id="accountSignOut"
        level={level}
        disabled={disabled}
        leading={
          <ProfileAvatar
            art={art}
            iconSize={26}
            className="h-14 w-14 ring-1 ring-border"
          />
        }
        title={
          <span className="[overflow-wrap:anywhere]">
            {displayName ? (
              email ? (
                <>
                  {displayName}{" "}
                  <span className="font-normal text-text-muted">({email})</span>
                </>
              ) : (
                displayName
              )
            ) : (
              email
            )}
          </span>
        }
        description={t(
          "Settings, launcher sign-ins, paths and launch files stay on each PC.",
        )}
        control={
          <Button
            icon={LogOut}
            disabled={disabled}
            onClick={() => setSigningOut(true)}
          >
            {t("Sign out")}
          </Button>
        }
      />
      {signingOut ? (
        <SignOutDialog onClose={() => setSigningOut(false)} />
      ) : null}
    </>
  );
}

export function DownloadDataRow({ level, disabled }: SettingsRowProps) {
  const addToast = useAppStore((state) => state.addToast);
  const [downloading, setDownloading] = useState(false);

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
    <SettingsRow
      id="accountDownload"
      level={level}
      disabled={disabled}
      title={t("Download my data")}
      description={t("Everything your account holds, saved as one file.")}
      control={
        <Button
          icon={Download}
          loading={downloading}
          disabled={disabled}
          onClick={() => void download()}
        >
          {t("Download")}
        </Button>
      }
    />
  );
}

export function DeleteAccountRow({ level, disabled: off }: SettingsRowProps) {
  const visiting = useVisiting();
  const disabled = off || visiting;
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <SettingsRow
        id="accountDelete"
        level={level}
        disabled={disabled}
        title={t("Delete account")}
        description={
          visiting
            ? t("Unavailable in guest mode")
            : t(
                "Everything in your account will be permanently deleted across all PCs. This PC keeps its local library and keeps working without an account.",
              )
        }
        control={
          <Button
            icon={Trash2}
            disabled={disabled}
            className="border-danger-border bg-danger-tint text-danger hover:bg-danger-tint"
            onClick={() => setDeleting(true)}
          >
            {t("Delete account")}
          </Button>
        }
      />
      {deleting && !visiting ? (
        <DeleteAccountDialog onClose={() => setDeleting(false)} />
      ) : null}
    </>
  );
}
