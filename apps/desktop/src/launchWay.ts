import { manualLaunchTargetKey, type LaunchOwner } from "./gameLaunch";

/* Start with: how Play starts a game (docs/launch-choice-plan.md). One place
   decides it for the card, the banner and Details. */

/** A way Play can start a game. `file` is an .exe started directly: the
 *  launch file the player set, or the one PlayCounter learned. */
export type LaunchWay = "xbox" | "steam" | "epic" | "gog" | "file" | "emulator";

/** The ways a game can start on this PC. */
export type LaunchWays = Record<LaunchWay, boolean> & {
  /** The player set a launch file for it. */
  setFile: boolean;
};

/** Start with lists them in this order. */
const MENU_ORDER: readonly LaunchWay[] = [
  "xbox",
  "steam",
  "epic",
  "gog",
  "file",
  "emulator",
];

// Automatic, after a launch file the player set. A launcher's own start
// comes before the learned .exe: started bare, some games miss their
// anti-cheat starter or the launcher's sign-in and launch options.
const AUTOMATIC_ORDER: readonly LaunchWay[] = [
  "xbox",
  "steam",
  "epic",
  "file",
  "emulator",
  "gog",
];

export const isLaunchWay = (value: unknown): value is LaunchWay =>
  typeof value === "string" && MENU_ORDER.includes(value as LaunchWay);

/** The way Play takes: the chosen one while the game has it, else
 *  Automatic. Undefined for a game with no way to start. */
export function pickLaunchWay(
  ways: LaunchWays,
  choice: LaunchWay | undefined,
): LaunchWay | undefined {
  if (choice && ways[choice]) return choice;
  if (ways.setFile && ways.file) return "file";
  return AUTOMATIC_ORDER.find((way) => ways[way]);
}

/** The ways Start with offers. None for a game with one way: there is
 *  nothing to choose. */
export function launchWaysToChoose(ways: LaunchWays): LaunchWay[] {
  const offered = MENU_ORDER.filter((way) => ways[way]);
  return offered.length > 1 ? offered : [];
}

export const launchWayChoiceKey = manualLaunchTargetKey;

function findForGame<T>(
  aliases: readonly LaunchOwner[],
  values: ReadonlyMap<string, T>,
): T | undefined {
  for (const alias of aliases) {
    const value = values.get(launchWayChoiceKey(alias));
    if (value) return value;
  }
  return undefined;
}

export const findLaunchWayChoice = (
  aliases: readonly LaunchOwner[],
  choices: ReadonlyMap<string, LaunchWay>,
) => findForGame(aliases, choices);

/** The startup arguments the player gave a game: sent when Play starts its
 *  file, not when a launcher starts it. */
export const findLaunchArguments = (
  aliases: readonly LaunchOwner[],
  launchArguments: ReadonlyMap<string, string>,
) => findForGame(aliases, launchArguments);

/** How a choice is saved: one entry per game. */
export type SavedLaunchWayChoice = { key: string; way: LaunchWay };
/** How startup arguments are saved: one entry per game. */
export type SavedLaunchArguments = { key: string; args: string };
