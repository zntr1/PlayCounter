import { CloudUpload, FolderInput } from "lucide-react";
import { useEffect, type CSSProperties } from "react";
import { takeAddedNotice, useAddedNotice } from "../account/addedNotice";
import { getT } from "../i18n";
import { useAppStore } from "../store";
import { formatDuration } from "./components";
import { GameCover } from "./GameCover";
import { NoticeCard } from "./NoticeCard";

const t = getT("accounts");

/* The card of the start after a library or a file was added
   (docs/account-merge-plan.md, "Step 7"): what came into the account, with
   the covers of up to three games that came new. No button: it closes with
   × and does not come back. */
export function AddedNotice() {
  const summary = useAddedNotice((state) => state.summary);
  const showDays = useAppStore((state) => state.settings.showDurationDays);

  // Read once per run: the next start has nothing.
  useEffect(() => {
    if (useAddedNotice.getState().summary === undefined) {
      useAddedNotice.setState({ summary: takeAddedNotice() });
    }
  }, []);

  if (!summary) return null;
  const turns = ["-10deg", "0deg", "10deg"];
  const media =
    summary.covers.length > 0 ? (
      <span aria-hidden className="flex shrink-0 items-end pl-1 pr-1.5">
        {summary.covers.map((cover, index) => (
          <GameCover
            key={cover}
            src={cover}
            alt=""
            className="h-[54px] w-[38px] rounded-md border border-white/15 object-cover shadow-[0_6px_14px_rgb(0_0_0/0.45)] [&+&]:-ml-4"
            style={
              {
                transform: `rotate(${turns[index] ?? "0deg"})`,
                transformOrigin: "50% 100%",
              } as CSSProperties
            }
          />
        ))}
      </span>
    ) : undefined;
  return (
    <NoticeCard
      tone="accent"
      icon={
        summary.from === "file" ? (
          <FolderInput size={18} />
        ) : (
          <CloudUpload size={18} />
        )
      }
      media={media}
      title={
        summary.from === "file"
          ? t("The backup is in your library now")
          : t("This PC's games are in your account now")
      }
      text={[
        t("+{{count, number}} games", { count: summary.games }),
        t("+{{time}}", {
          time: formatDuration(summary.playtimeSeconds, showDays),
        }),
        t("+{{count, number}} sessions", { count: summary.sessions }),
      ].join(" · ")}
      onClose={() => useAddedNotice.setState({ summary: null })}
    />
  );
}
