import type { GameSource } from "@playcounter/shared";
import { providerFloorKey } from "../library/playtimeFloor";

/* What the player picks for their profile (docs/profile-plan.md): picture,
   banner and showcase. Saved next to the library as `profile` and synced as
   the account's record "value profile", so it is the same on every PC. The
   badges are in profileBadges.ts; the title lives in the account itself,
   which checks it (docs/account-facts-plan.md, AccountSession.title). */

/** A game the player picked, as the library knows it. Name and cover show
 *  it before the library is built. */
export type ProfileGameRef = {
  gameId: number;
  source?: GameSource | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
};

export const SHOWCASE_BLOCKS = [
  "favorite",
  "tiers",
  "places",
  "top",
  "finished",
  "shelf",
] as const;
export type ShowcaseBlock = (typeof SHOWCASE_BLOCKS)[number];

/** What a new profile shows; the rest waits under "Add to your showcase". */
export const DEFAULT_SHOWCASE: readonly ShowcaseBlock[] = [
  "favorite",
  "tiers",
  "places",
  "top",
];

export type PlayerProfile = {
  /** Absent: "Automatic", the most played game. x and y in %, zoom 1–2.5. */
  picture?: { game: ProfileGameRef; x: number; y: number; zoom: number };
  /** Absent: "Automatic", the picture's game. y in %. */
  banner?: { game: ProfileGameRef; y: number };
  /** Absent: DEFAULT_SHOWCASE. */
  showcase?: ShowcaseBlock[];
  /** The blocks that take the showcase's full width; the rest are normal.
   *  Absent: none (docs/profile-showcase-size-mockups.html). */
  wide?: ShowcaseBlock[];
  /** Absent: the most played favorite, else the most played game. */
  favorite?: ProfileGameRef;
  /** The shelf the "A shelf" block shows. */
  shelfId?: string;
};

export const ZOOM_MAX = 2.5;
export const AUTOMATIC_CROP = { x: 50, y: 22, zoom: 1 };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

function gameRef(value: unknown): ProfileGameRef | undefined {
  if (!isObject(value)) return undefined;
  const { gameId, source, igdbId, name, coverUrl } = value;
  if (!Number.isSafeInteger(gameId)) return undefined;
  if (typeof name !== "string" || typeof coverUrl !== "string") return undefined;
  return {
    gameId: gameId as number,
    ...(source === null ||
    source === "igdb" ||
    source === "community" ||
    source === "custom"
      ? { source: source as GameSource | null }
      : {}),
    ...(Number.isSafeInteger(igdbId) && (igdbId as number) > 0
      ? { igdbId: igdbId as number }
      : {}),
    name,
    coverUrl,
  };
}

/** The blocks this version knows, each once, in the saved order. */
function showcaseBlocks(value: readonly unknown[]): ShowcaseBlock[] {
  return [
    ...new Set(
      value.filter((block): block is ShowcaseBlock =>
        (SHOWCASE_BLOCKS as readonly unknown[]).includes(block),
      ),
    ),
  ];
}

/** A saved profile, with what is valid kept and the rest dropped. */
export function normalizeProfile(value: unknown): PlayerProfile {
  if (!isObject(value)) return {};
  const profile: PlayerProfile = {};
  const picture = value.picture;
  if (isObject(picture)) {
    const game = gameRef(picture.game);
    if (game && finite(picture.x) && finite(picture.y) && finite(picture.zoom)) {
      profile.picture = {
        game,
        x: clamp(picture.x, 0, 100),
        y: clamp(picture.y, 0, 100),
        zoom: clamp(picture.zoom, 1, ZOOM_MAX),
      };
    }
  }
  const banner = value.banner;
  if (isObject(banner)) {
    const game = gameRef(banner.game);
    if (game && finite(banner.y)) {
      profile.banner = { game, y: clamp(banner.y, 0, 100) };
    }
  }
  if (Array.isArray(value.showcase)) {
    profile.showcase = showcaseBlocks(value.showcase);
  }
  if (Array.isArray(value.wide)) {
    const wide = showcaseBlocks(value.wide);
    if (wide.length > 0) profile.wide = wide;
  }
  const favorite = gameRef(value.favorite);
  if (favorite) profile.favorite = favorite;
  if (typeof value.shelfId === "string" && value.shelfId) {
    profile.shelfId = value.shelfId;
  }
  return profile;
}

export function showcaseOf(profile: PlayerProfile): readonly ShowcaseBlock[] {
  return profile.showcase ?? DEFAULT_SHOWCASE;
}

/** The library's game the player picked, found by the library's key (its
 *  IGDB id, else source and id); null when it is not in the library (any
 *  more), so the card falls back to "Automatic". */
export function profileGame<Game extends { key: string }>(
  ref: ProfileGameRef | undefined,
  library: readonly Game[],
): Game | null {
  if (!ref) return null;
  const key = providerFloorKey(ref);
  return library.find((game) => game.key === key) ?? null;
}

/** A library game as the profile keeps it. */
export function profileGameRef(game: {
  gameId: number;
  source: GameSource | null;
  igdbId?: number;
  name: string;
  coverUrl: string;
}): ProfileGameRef {
  return {
    gameId: game.gameId,
    source: game.source,
    ...(game.igdbId === undefined ? {} : { igdbId: game.igdbId }),
    name: game.name,
    coverUrl: game.coverUrl,
  };
}

