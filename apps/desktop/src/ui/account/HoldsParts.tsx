import type { AccountHolds } from "@playcounter/shared";
import { getT } from "../../i18n";
import { cn } from "../cn";

const t = getT("accounts");

/* What a player decides for the account (AccountHolds): the words for it,
   shared by the question at sign-in, the Account page and its dialog.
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
        "On games, sessions and playthroughs. Applies to every PC of your account.",
      ),
      takeOut: {
        title: t("Take your notes out of your account?"),
        text: t(
          "Your notes are deleted from your account. Each PC keeps the notes it has now. From then on a note you write stays on the PC you write it on.",
        ),
        action: t("Take them out"),
      },
      putIn: {
        title: t("Put your notes into your account?"),
        text: t(
          "This PC's notes go to your account and to your other PCs. Where another PC has a different note for the same game, both are kept, one below the other.",
        ),
        action: t("Put them in"),
      },
    };
  }
  return {
    name: t("Software time"),
    about: t("How long apps like Discord and Spotify run"),
    lead: t(
      "How long apps like Discord and Spotify run. Applies to every PC of your account.",
    ),
    takeOut: {
      title: t("Take software time out of your account?"),
      text: t(
        "The time your PCs counted is deleted from your account. Each PC goes on counting for itself, and the Software page shows this PC's time alone.",
      ),
      action: t("Take it out"),
    },
    putIn: {
      title: t("Put software time into your account?"),
      text: t(
        "Each PC sends the time it counted. The Software page then shows the time from all your PCs together.",
      ),
      action: t("Put it in"),
    },
  };
}

/** What every account holds: not the player's to decide. */
export function alwaysHeld(): string[] {
  return [
    t("Games with their hours"),
    t("Tiers, status, favorites and shelves"),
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
