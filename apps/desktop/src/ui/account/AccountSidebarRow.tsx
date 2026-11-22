import { ChevronRight, UserRound } from "lucide-react";
import { usePlayerCard } from "../../account/playerCard";
import { useAccount } from "../../account/session";
import { getT } from "../../i18n";
import { useCoverLookup } from "../../pickedCovers";
import { cn } from "../cn";
import { GameCover } from "../GameCover";
import { syncDot, syncLine } from "./syncText";

const t = getT("accounts");

/**
 * The account at the bottom of the sidebar: the player's picture and name
 * with the sync state under it, or "Account · Not signed in". Opens the
 * Account page.
 */
export function AccountSidebarRow({
  collapsed,
  active,
  onClick,
}: {
  collapsed: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const session = useAccount((state) => state.session);
  const status = useAccount((state) => state.status);
  const syncing = useAccount((state) => state.syncing);
  const top = usePlayerCard((state) => state.card?.top[0]);
  const coverOf = useCoverLookup();
  // Until the library is built, the picture it had the last time.
  const picture = !session
    ? ""
    : top
      ? coverOf({ ...top, gameName: top.name }, top.coverUrl)
      : (session.picture ?? "");
  const line = session ? syncLine(status, syncing) : null;
  const name = session ? (session.displayName ?? t("Player")) : t("Account");
  const state = line ? line.label : t("Not signed in");

  return (
    <button
      type="button"
      data-tour="nav-profile"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? `${name}: ${state}` : undefined}
      title={collapsed ? `${name}: ${state}` : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-xl border text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        collapsed
          ? "mx-auto mb-2 h-11 w-11 justify-center"
          : "mx-3 mb-3 px-2.5 py-2",
        active
          ? "border-accent/45 bg-gradient-to-r from-accent/20 to-accent/5"
          : "border-border/70 bg-surface hover:bg-surface-hover",
      )}
    >
      <span className="relative shrink-0">
        <span
          className={cn(
            "grid h-[34px] w-[34px] place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted",
            session ? "ring-2 ring-accent/55" : "ring-1 ring-border",
          )}
        >
          {picture ? (
            <GameCover
              src={picture}
              alt=""
              className="h-full w-full object-cover object-[50%_22%]"
            />
          ) : (
            <UserRound size={17} />
          )}
        </span>
        {collapsed && line ? (
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface",
              syncDot[line.tone],
            )}
          />
        ) : null}
      </span>
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-text">
              {name}
            </span>
            <span className="flex items-center gap-1.5 text-xs text-text-muted">
              {line ? (
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    syncDot[line.tone],
                  )}
                />
              ) : null}
              <span className="truncate">{state}</span>
            </span>
          </span>
          {session ? null : (
            <ChevronRight size={16} className="shrink-0 text-text-muted" />
          )}
        </>
      )}
    </button>
  );
}
