import {
  personalGameIdentity,
  type IdentityState,
} from "@playcounter/core/gameIdentity";
import type { GameIdentityRef } from "@playcounter/core/gameTypes";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import { isSamePc } from "@playcounter/core/pcNames";
import type { Session } from "@playcounter/shared";

export type FileIgnoreHistory = {
  game: GameIdentityRef;
  sessions: readonly Session[];
};

/** Only saved runs attributable to this file and game. Old sessions can
 * lack a PC name, and no session stores the folder of a generic Game.exe. */
export function fileIgnoreHistory(
  state: IdentityState & { recentSessions: readonly Session[] },
  game: GameIdentityRef,
  exeName: string,
  pc: string | undefined,
): FileIgnoreHistory | undefined {
  if (!exeName || isGenericExeName(exeName)) return;
  const identity = personalGameIdentity(state);
  const key = identity(game);
  const file = exeName.toLowerCase();
  const sessions = state.recentSessions.filter(
    (session) =>
      session.exeName.toLowerCase() === file &&
      !session.origin &&
      !session.emulator &&
      (!session.pc || isSamePc(session.pc, pc)) &&
      identity(session) === key,
  );
  if (sessions.length) return { game, sessions };
}
