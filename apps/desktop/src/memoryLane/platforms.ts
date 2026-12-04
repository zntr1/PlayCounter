/* The platforms Memory lane asks about (docs/nostalgia-discover-plan.md):
   IGDB's id, the years each was sold (roughly) and its maker. The photos are
   in public/platforms/, from Wikimedia Commons (CREDITS.md there). */

export type LaneMaker =
  | "computer"
  | "playstation"
  | "xbox"
  | "nintendo"
  | "sega";

export type LanePlatform = {
  key: string;
  /** A brand name: the same in every language. */
  name: string;
  igdbId: number;
  /** The year it came out. */
  start: number;
  /** The last year it was sold; null while it still is (and for PC). */
  end: number | null;
  maker: LaneMaker;
};

/** In the order they came out, PC first. */
export const LANE_PLATFORMS: LanePlatform[] = [
  {
    key: "pc",
    name: "PC",
    igdbId: 6,
    start: 1980,
    end: null,
    maker: "computer",
  },
  {
    key: "nes",
    name: "NES",
    igdbId: 18,
    start: 1983,
    end: 1995,
    maker: "nintendo",
  },
  {
    key: "megadrive",
    name: "Mega Drive",
    igdbId: 29,
    start: 1988,
    end: 1997,
    maker: "sega",
  },
  {
    key: "gameboy",
    name: "Game Boy",
    igdbId: 33,
    start: 1989,
    end: 2003,
    maker: "nintendo",
  },
  {
    key: "snes",
    name: "SNES",
    igdbId: 19,
    start: 1990,
    end: 2003,
    maker: "nintendo",
  },
  {
    key: "ps1",
    name: "PS1",
    igdbId: 7,
    start: 1994,
    end: 2006,
    maker: "playstation",
  },
  {
    key: "saturn",
    name: "Saturn",
    igdbId: 32,
    start: 1994,
    end: 2000,
    maker: "sega",
  },
  {
    key: "n64",
    name: "N64",
    igdbId: 4,
    start: 1996,
    end: 2002,
    maker: "nintendo",
  },
  {
    key: "dreamcast",
    name: "Dreamcast",
    igdbId: 23,
    start: 1998,
    end: 2002,
    maker: "sega",
  },
  {
    key: "ps2",
    name: "PS2",
    igdbId: 8,
    start: 2000,
    end: 2013,
    maker: "playstation",
  },
  {
    key: "xbox",
    name: "Xbox",
    igdbId: 11,
    start: 2001,
    end: 2009,
    maker: "xbox",
  },
  {
    key: "gba",
    name: "GBA",
    igdbId: 24,
    start: 2001,
    end: 2010,
    maker: "nintendo",
  },
  {
    key: "gamecube",
    name: "GameCube",
    igdbId: 21,
    start: 2001,
    end: 2007,
    maker: "nintendo",
  },
  {
    key: "ds",
    name: "DS",
    igdbId: 20,
    start: 2004,
    end: 2014,
    maker: "nintendo",
  },
  {
    key: "psp",
    name: "PSP",
    igdbId: 38,
    start: 2004,
    end: 2014,
    maker: "playstation",
  },
  {
    key: "x360",
    name: "Xbox 360",
    igdbId: 12,
    start: 2005,
    end: 2016,
    maker: "xbox",
  },
  {
    key: "ps3",
    name: "PS3",
    igdbId: 9,
    start: 2006,
    end: 2017,
    maker: "playstation",
  },
  {
    key: "wii",
    name: "Wii",
    igdbId: 5,
    start: 2006,
    end: 2013,
    maker: "nintendo",
  },
  {
    key: "3ds",
    name: "3DS",
    igdbId: 37,
    start: 2011,
    end: 2020,
    maker: "nintendo",
  },
  {
    key: "ps4",
    name: "PS4",
    igdbId: 48,
    start: 2013,
    end: null,
    maker: "playstation",
  },
  {
    key: "xone",
    name: "Xbox One",
    igdbId: 49,
    start: 2013,
    end: null,
    maker: "xbox",
  },
  {
    key: "switch",
    name: "Switch",
    igdbId: 130,
    start: 2017,
    end: null,
    maker: "nintendo",
  },
  {
    key: "ps5",
    name: "PS5",
    igdbId: 167,
    start: 2020,
    end: null,
    maker: "playstation",
  },
  {
    key: "xseries",
    name: "Xbox Series",
    igdbId: 169,
    start: 2020,
    end: null,
    maker: "xbox",
  },
];

/** The maker's colour, as RGB numbers for `rgb(var(--maker) / a)`: the app's
 *  launcher colours where there is one. */
export const MAKER_COLORS: Record<LaneMaker, string> = {
  computer: "160 160 166",
  playstation: "99 102 241",
  xbox: "34 160 60",
  nintendo: "230 30 40",
  sega: "59 130 246",
};

export const platformImage = (platform: LanePlatform) =>
  `/platforms/${platform.key}.webp`;

/** The earliest year the timeline shows. */
export const LANE_FIRST_YEAR = 1985;

/** The years a platform was sold, as the range a pick starts with. PC has
 *  none of its own; it starts on the 2000s, a guess the player moves. */
export function laneLifetime(platform: LanePlatform, thisYear: number) {
  if (platform.key === "pc")
    return { from: 2000, to: Math.min(2009, thisYear) };
  return {
    from: Math.max(LANE_FIRST_YEAR, platform.start),
    to: Math.min(thisYear, platform.end ?? thisYear),
  };
}

export type LaneEra = "anyTime" | "upTo1999" | "2000s" | "2010s" | "since2020";

/** The platforms by when they came out: PC on its own (any year), then one
 *  group per era, in release order. */
export function platformEras(): { era: LaneEra; platforms: LanePlatform[] }[] {
  const eraOf = (platform: LanePlatform): LaneEra =>
    platform.key === "pc"
      ? "anyTime"
      : platform.start < 2000
        ? "upTo1999"
        : platform.start < 2010
          ? "2000s"
          : platform.start < 2020
            ? "2010s"
            : "since2020";
  const eras: LaneEra[] = [
    "anyTime",
    "upTo1999",
    "2000s",
    "2010s",
    "since2020",
  ];
  return eras.map((era) => ({
    era,
    platforms: LANE_PLATFORMS.filter((platform) => eraOf(platform) === era),
  }));
}

/** Who took each photo (public/platforms/CREDITS.md). CC BY and CC BY-SA
 *  need the author named where the photo shows: Memory lane's "Photo
 *  credits". Names and licenses stay as they are in every language. */
export const PLATFORM_PHOTO_CREDITS: Record<
  string,
  { author: string; license: string; url: string }
> = {
  ps1: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:PSX-Console-wController.png",
  },
  ps2: {
    author: "Perchybits",
    license: "CC0",
    url: "https://commons.wikimedia.org/wiki/File:Sony_PlayStation_2.png",
  },
  psp: {
    author: "Psp-1000.jpg: Evan-Amos derivative work: Alphathon™ (talk)",
    license: "CC BY-SA 3.0",
    url: "https://commons.wikimedia.org/wiki/File:PSP-1000.png",
  },
  ps3: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Sony-PlayStation-3-CECHA01-wController-L.png",
  },
  ps4: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:PS4-Console-wDS4.png",
  },
  ps5: {
    author: "Howardcorn33",
    license: "CC0",
    url: "https://commons.wikimedia.org/wiki/File:Black_and_white_Playstation_5_base_edition_with_controller.png",
  },
  xbox: {
    author: "Remove white background. Original by Evan-Amos.",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Xbox-Console-wDuke-L.png",
  },
  x360: {
    author: "Removed white background. Original by Evan-Amos.",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Xbox-360-Pro-wController.png",
  },
  xone: {
    author: "Removed white background. Original by Evan-Amos.",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Microsoft-Xbox-One-Console-wKinect.png",
  },
  nes: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:NES-Console-Set.png",
  },
  gameboy: {
    author:
      "Transfrom JPEG version and remove white background. Original by Evan-Amos.",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Game-Boy-FL.png",
  },
  snes: {
    author: "Evan-Amos",
    license: "CC BY-SA 3.0",
    url: "https://commons.wikimedia.org/wiki/File:SNES-Mod1-Console-Set.png",
  },
  n64: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:N64-Console-Set.png",
  },
  gba: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Nintendo-Game-Boy-Advance-Purple-FL.png",
  },
  gamecube: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:GameCube-Console-Set.png",
  },
  ds: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Nintendo-DS-Fat-Blue.png",
  },
  wii: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Wii-Console.png",
  },
  "3ds": {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Nintendo-3DS-AquaOpen.png",
  },
  switch: {
    author: "Evan-Amos, modified by Gunnar.offel",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Nintendo-Switch-wJoyCons-BlRd-Standing-FL.png",
  },
  megadrive: {
    author: "Evan-Amos",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Sega-Mega-Drive-EU-Mk1-wController-FL.png",
  },
  saturn: {
    author: "Evan-Amos",
    license: "CC BY-SA 3.0",
    url: "https://commons.wikimedia.org/wiki/File:Sega-Saturn-Console-Set-Mk2.png",
  },
  dreamcast: {
    author: "Evan-Amos, modified by Gunnar.offel",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:Sega-Dreamcast-Console-FL.png",
  },
  pc: {
    author: "NerdBoy1392",
    license: "Public domain",
    url: "https://commons.wikimedia.org/wiki/File:DellXPSGen4.png",
  },
  xseries: {
    author: "AsmodeanUnderscore",
    license: "CC BY 4.0",
    url: "https://commons.wikimedia.org/wiki/File:Xbox_Series_S_with_controller_(transparent_background).png",
  },
};
