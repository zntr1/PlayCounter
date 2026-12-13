import { UserRound } from "lucide-react";
import { useEffect } from "react";
import { usePlayerCard } from "../../account/playerCardStore";
import { rememberAccountPicture, useAccount } from "../../account/session";
import { getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { GameCover } from "../GameCover";
import { IconButton } from "../primitives";
import { pictureColorStyle, usePictureColor } from "./pictureColor";
import { cropStyle, PICTURE_FILL, usePlayerProfileArt } from "./profileArt";
import { syncDot, syncLine } from "./syncText";

const t = getT("accounts");

/**
 * The account in the title bar (Phil, 2026-11-30: at the foot of the sidebar
 * it hid the list on a small screen). Without an account a person; with one
 * the player's picture with the sync state as a dot. Either way a click opens
 * the player's page, which has Share, the account's settings and Sign out.
 */
export function AccountButton() {
  const session = useAccount((state) => state.session);
  const status = useAccount((state) => state.status);
  const syncing = useAccount((state) => state.syncing);
  const setActiveView = useAppStore((state) => state.setActiveView);
  // The picked picture, or the most played game's; until the library is
  // built, the picture it had the last time.
  const art = usePlayerProfileArt();
  const picture = session ? art.picture : "";
  const color = usePictureColor(picture || undefined);
  const built = usePlayerCard((state) => state.card !== null);
  useEffect(() => {
    if (session && built) rememberAccountPicture(art.picture || null);
  }, [session, built, art.picture]);

  if (!session) {
    const label = `${t("Account")}: ${t("Not signed in")}`;
    return (
      <IconButton
        data-tour="nav-profile"
        icon={UserRound}
        title={label}
        aria-label={label}
        onClick={() => setActiveView("profile")}
      />
    );
  }

  const name = session.displayName ?? t("Player");
  const line = syncLine(status, syncing);
  const label = session.visit
    ? t("{{name}}, visiting this PC: {{state}}", { name, state: line.label })
    : `${name}: ${line.label}`;
  return (
    <div style={pictureColorStyle(color)} className="profile-color relative">
      <button
        type="button"
        data-tour="nav-profile"
        title={label}
        aria-label={label}
        onClick={() => setActiveView("profile")}
        // Larger than the bar's icon buttons (styles.css .titlebar-actions):
        // a picture needs the room (Phil, 2026-11-30: "sehr klein").
        style={{ width: "2.75rem", height: "2.75rem" }}
        className="relative grid place-items-center border transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
      >
        <span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-surface-hover text-text-muted shadow-[0_0_0_2px_rgb(var(--pa)/0.75)]">
          {picture ? (
            <GameCover
              src={picture}
              alt=""
              className={PICTURE_FILL}
              style={cropStyle(art.crop)}
            />
          ) : (
            <UserRound size={18} />
          )}
        </span>
        <span
          className={cn(
            "absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full ring-2 ring-bg",
            syncDot[line.tone],
          )}
        />
        {/* On someone else's PC (docs/visit-mode-plan.md). */}
        {session.visit ? (
          <span
            aria-hidden="true"
            className="absolute -bottom-[5px] left-1/2 -translate-x-1/2 rounded-full bg-accent px-[5px] text-[9.5px] font-extrabold leading-[15px] text-accent-fg ring-2 ring-bg"
          >
            {t("VISIT")}
          </span>
        ) : null}
      </button>
    </div>
  );
}
