import type { GameAchievement } from "@playcounter/shared";
import { useEffect, useState } from "react";
import { loadAchievementList } from "../achievements/achievementLists";
import {
  achievementSummary,
  mergeSteamCatalog,
  orderAchievements,
} from "../achievements/model";
import {
  readSteamAchievements,
  steamAchievementCatalog,
} from "../achievements/steam";
import type { GameSummary } from "@playcounter/core/library/ownGames";
import { achievementSources } from "../ui/views/games/GameAchievementsTab";

export type ConsoleAchievements = {
  unlocked: number;
  total: number;
  /** In the Achievements tab's order: unlocked newest first, then locked,
   *  the ones closest to done first. */
  list: GameAchievement[];
};

/** The game's achievements for console mode: the first list the game's
 *  Achievements tab would show (Steam's files with Steam's public list,
 *  else the last launcher sign-in on this PC). Null while reading and for
 *  games without a list. */
export function useConsoleAchievements(
  game: GameSummary | undefined,
): ConsoleAchievements | null {
  // Kept with the sources it was read from: right after a switch the last
  // game's achievements must not show for the next game.
  const [read, setRead] = useState<{
    key: string;
    achievements: ConsoleAchievements | null;
  }>({ key: "", achievements: null });
  const sources = game ? achievementSources(game) : [];
  const key = sources
    .map((source) => `${source.provider}:${source.externalId}`)
    .join();
  useEffect(() => {
    let current = true;
    void (async () => {
      for (const source of sources) {
        if (source.provider === "sample") continue;
        let list: GameAchievement[] = [];
        try {
          if (source.provider === "steam") {
            const file = await readSteamAchievements(source.externalId);
            list = file.status === "ok" ? file.achievements : [];
            if (list.length > 0) {
              // Optional, as in the tab: achievements newer than the file.
              const catalog = await steamAchievementCatalog(
                source.externalId,
              ).catch(() => null);
              if (catalog) list = mergeSteamCatalog(list, catalog);
            }
          } else {
            list =
              (await loadAchievementList(source.provider, source.externalId))
                ?.achievements ?? [];
          }
        } catch {
          continue;
        }
        if (list.length === 0) continue;
        if (current) {
          const summary = achievementSummary(list);
          setRead({
            key,
            achievements: {
              unlocked: summary.unlocked,
              total: summary.total,
              list: orderAchievements(list),
            },
          });
        }
        return;
      }
    })();
    return () => {
      current = false;
    };
    // The sources are the key: a new list of the same sources reads nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return read.key === key ? read.achievements : null;
}
