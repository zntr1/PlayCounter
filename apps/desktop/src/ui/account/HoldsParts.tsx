import type { AccountHolds } from "@playcounter/shared";
import { getT } from "../../i18n";
import { cn } from "../cn";

const t = getT("accounts");

/* What a player decides for the account (AccountHolds): the words for it,
   shared by the question at sign-in, Settings and its dialog.
   Everything is read while rendering, so a language switch updates it. */

/** The things a player decides, in the order they are shown. */
export const HOLD_IDS = [
  "notes",
  "softwareTime",
] as const satisfies readonly (keyof AccountHolds)[];
export type HoldId = (typeof HOLD_IDS)[number];

/** What a change does to the data, said before it is made. */
type ChangeText = { title: string; text: string; action: string };

export type HoldText = {
  name: string;
  about: string;
  /** `about`, and that the choice is the account's. */
  lead: string;
  takeOut: ChangeText;
  putIn: ChangeText;
};

export function holdText(id: HoldId): HoldText {
  if (id === "notes") {
    return {
      name: t("Notes"),
      about: t("On games, sessions and playthroughs"),
      lead: t(
        "On games, sessions, and playthroughs. Applies to all your PCs.",
      ),
      takeOut: {
        title: t("Stop syncing notes?"),
        text: t(
          "Your notes will be removed from your account, while each PC keeps its current copy. New notes will stay only on the PC where you write them.",
        ),
        action: t("Remove from account"),
      },
      putIn: {
        title: t("Sync notes to your account?"),
        text: t(
          "Notes from this PC will sync to your account and other PCs. If two PCs have different notes for the same game, both are kept together.",
        ),
        action: t("Sync notes"),
      },
    };
  }
  return {
    name: t("Software time"),
    about: t("How long apps like Discord and Spotify run"),
    lead: t(
      "How long apps like Discord and Spotify run. Applies to all your PCs.",
    ),
    takeOut: {
      title: t("Stop syncing software time?"),
      text: t(
        "Synced software time will be removed from your account. Each PC will track its own time separately.",
      ),
      action: t("Remove from account"),
    },
    putIn: {
      title: t("Sync software time to your account?"),
      text: t(
        "Each PC will sync its tracked time so the Software page shows your combined total.",
      ),
      action: t("Sync software time"),
    },
  };
}

/** What every account holds: not the player's to decide. */
export function alwaysHeld(): string[] {
  return [
    t("Games with their hours"),
    t("Tiers, tier lists, status, favorites and shelves"),
    t("Milestones, your language and formats"),
    t("Your profile: picture, banner and showcase"),
  ];
}

/** Where one of the player's choices is kept. */
export function HoldPill({ inAccount }: { inAccount: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-full px-2 py-px text-[11.5px] font-semibold",
        inAccount
          ? "bg-accent-tint text-text"
          : "bg-surface-hover text-text-muted",
      )}
    >
      {inAccount ? t("In your account") : t("Only on each PC")}
    </span>
  );
}
