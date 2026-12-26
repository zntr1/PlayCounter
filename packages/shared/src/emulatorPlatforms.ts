export interface EmulatorPlatform {
  label: string;
  igdbPlatformIds: readonly number[];
}

function platform(
  label: string,
  ...igdbPlatformIds: number[]
): EmulatorPlatform {
  return { label, igdbPlatformIds };
}

// These keys are also part of stored RetroArch identities. Keep them stable.
// A single console family can cover multiple IGDB entries (SNES, Super Famicom).
const retroArchConsoles = {
  nes: platform("NES", 18, 99, 51),
  snes: platform("Super Nintendo", 19, 58),
  n64: platform("Nintendo 64", 4),
  gb: platform("Game Boy / Color", 33, 22),
  gba: platform("Game Boy Advance", 24),
  nds: platform("Nintendo DS", 20, 159),
  "3ds": platform("Nintendo 3DS", 37, 137),
  gcwii: platform("GameCube / Wii", 21, 5),
  wiiu: platform("Wii U", 41),
  vb: platform("Virtual Boy", 87),
  pokemini: platform("Pokémon mini", 166),
  gamewatch: platform("Game & Watch", 307),
  ps1: platform("PlayStation", 7),
  ps2: platform("PlayStation 2", 8),
  ps3: platform("PlayStation 3", 9),
  ps4: platform("PlayStation 4", 48),
  psp: platform("PlayStation Portable", 38),
  vita: platform("PlayStation Vita", 46),
  xbox: platform("Xbox", 11),
  xbox360: platform("Xbox 360", 12),
  md: platform("Mega Drive / Genesis", 29),
  sms: platform("Master System", 64),
  gg: platform("Game Gear", 35),
  sg1000: platform("SG-1000", 84),
  segacd: platform("Sega CD", 78),
  "32x": platform("Sega 32X", 30),
  saturn: platform("Sega Saturn", 32),
  dc: platform("Dreamcast", 23),
  pce: platform("PC Engine / TurboGrafx-16", 86, 128, 150),
  pcfx: platform("PC-FX", 274),
  ngp: platform("Neo Geo Pocket", 119, 120),
  neogeocd: platform("Neo Geo CD", 136),
  ws: platform("WonderSwan", 57, 123),
  atari2600: platform("Atari 2600", 59),
  atari5200: platform("Atari 5200", 66),
  atari7800: platform("Atari 7800", 60),
  atari8bit: platform("Atari 8-bit", 65),
  atarist: platform("Atari ST", 63),
  lynx: platform("Atari Lynx", 61),
  jaguar: platform("Atari Jaguar", 62, 410),
  "3do": platform("3DO", 50),
  coleco: platform("ColecoVision", 68),
  intellivision: platform("Intellivision", 67),
  odyssey2: platform("Odyssey 2 / Videopac", 133),
  vectrex: platform("Vectrex", 70),
  channelf: platform("Channel F", 127),
  supervision: platform("Supervision", 415),
  megaduck: platform("Mega Duck", 408),
  arcadia: platform("Arcadia 2001", 473),
  scv: platform("Super Cassette Vision", 376),
  playdia: platform("Playdia", 308),
  hyperscan: platform("HyperScan", 407),
  cdi: platform("CD-i", 117),
  arcade: platform("Arcade", 52, 79, 80),
  dos: platform("DOS", 13),
  scummvm: platform("ScummVM", 13, 6, 16, 14),
  amiga: platform("Amiga", 16, 114),
  c64: platform("Commodore 64", 15),
  vic20: platform("VIC-20", 71),
  pet: platform("Commodore PET", 90),
  plus4: platform("Commodore Plus/4", 94),
  msx: platform("MSX", 27, 53),
  zx81: platform("ZX81", 373),
  spectrum: platform("ZX Spectrum", 26),
  cpc: platform("Amstrad CPC", 25),
  apple2: platform("Apple II", 75),
  bbcmicro: platform("BBC Micro", 69),
  mac: platform("Mac", 14),
  pc88: platform("PC-88", 125),
  pc98: platform("PC-98", 149),
  x1: platform("Sharp X1", 77),
  x68000: platform("X68000", 121),
  fmtowns: platform("FM Towns", 118),
  palm: platform("Palm OS", 417),
  symbian: platform("Symbian / N-Gage", 42),
  arduboy: platform("Arduboy", 438),
  uzebox: platform("Uzebox", 504),
};

// Engine names distinguish stored games. They all search the same platforms,
// so the picker only needs one entry for them.
const desktop = platform("PC / Mac / Linux / DOS", 13, 6, 3, 14);
export const retroArchEngines = {
  doom: { ...desktop, label: "Doom" },
  doom3: { ...desktop, label: "Doom 3" },
  quake: { ...desktop, label: "Quake" },
  quake2: { ...desktop, label: "Quake II" },
  quake3: { ...desktop, label: "Quake III" },
  wolf3d: { ...desktop, label: "Wolfenstein 3D" },
  duke3d: { ...desktop, label: "Duke Nukem 3D" },
  cavestory: { ...desktop, label: "Cave Story" },
  easyrpg: { ...desktop, label: "RPG Maker" },
};
export const retroArchSystems = { ...retroArchConsoles, ...retroArchEngines };

const dolphin = { gamecube: platform("GameCube", 21), wii: platform("Wii", 5) };
const gameBoys = {
  gameboy: platform("Game Boy", 33),
  gbc: platform("Game Boy Color", 22),
  gba: retroArchSystems.gba,
};
const handhelds = {
  ds: platform("Nintendo DS", 20),
  dsi: platform("Nintendo DSi", 159),
};
const threeDS = {
  n3ds: platform("Nintendo 3DS", 37),
  new3ds: platform("New Nintendo 3DS", 137),
};

type Platforms = Readonly<Record<string, EmulatorPlatform>>;
const choices: Readonly<Record<string, Platforms>> = {
  dolphin,
  mgba: gameBoys,
  melonds: handhelds,
  azahar: threeDS,
  bluestacks: { android: platform("Android", 34), ios: platform("iOS", 39) },
  mesen: {
    nes: retroArchSystems.nes,
    snes: retroArchSystems.snes,
    ...gameBoys,
    pce: retroArchSystems.pce,
    sms: retroArchSystems.sms,
    gg: retroArchSystems.gg,
    sg1000: retroArchSystems.sg1000,
    coleco: retroArchSystems.coleco,
    ws: retroArchSystems.ws,
  },
  retroarch: {
    ...retroArchConsoles,
    desktop,
    ...dolphin,
    ...gameBoys,
    ...handhelds,
    ...threeDS,
    nds: platform("Nintendo DS / DSi", ...retroArchSystems.nds.igdbPlatformIds),
    "3ds": platform(
      "3DS / New 3DS",
      ...retroArchSystems["3ds"].igdbPlatformIds,
    ),
  },
};

/** Only multi-platform emulators need a choice. Omission searches the full emulator. */
export function emulatorSearchPlatforms(emulatorId: string): Platforms {
  return Object.hasOwn(choices, emulatorId) ? choices[emulatorId] : {};
}

export function emulatorSearchPlatform(emulatorId: string, key: string) {
  const options = emulatorSearchPlatforms(emulatorId);
  return Object.hasOwn(options, key) ? options[key] : undefined;
}

// Only the identity can narrow a lookup saved for everybody.
export function detectedEmulatorPlatform(
  emulatorId: string,
  contentValue: string,
  kind: string,
): string | undefined {
  if (emulatorId === "retroarch") {
    const system = contentValue.split("|", 1)[0].toLowerCase();
    if (Object.hasOwn(retroArchEngines, system)) return "desktop";
    return Object.hasOwn(retroArchConsoles, system) ? system : undefined;
  }
  if (emulatorId === "bluestacks") return "android";
  // Dolphin uses both ISO and RVZ on either console. Do not guess from the title.
  if (emulatorId !== "dolphin") return undefined;
  if (kind === "title_id") {
    if (/^g[a-z0-9]{5}$/i.test(contentValue)) return "gamecube";
    if (/^(?:[rs][a-z0-9]{5}|0001000[014][a-f0-9]{8})$/i.test(contentValue))
      return "wii";
  }
  if (/\.(?:wbfs|wad)$/i.test(contentValue)) return "wii";
  if (/\.(?:gcm|tgc)$/i.test(contentValue)) return "gamecube";
  return undefined;
}

// These emulators drop the extension from the mapping key. Send only the
// platform for this lookup, never the filename or a path.
const filePlatforms: Readonly<Record<string, string>> = {
  gba: "gba",
  gb: "gameboy",
  gbc: "gbc",
  nes: "nes",
  fds: "nes",
  qd: "nes",
  unif: "nes",
  unf: "nes",
  sfc: "snes",
  smc: "snes",
  fig: "snes",
  bs: "snes",
  pce: "pce",
  sgx: "pce",
  sms: "sms",
  gg: "gg",
  sg: "sg1000",
  col: "coleco",
  ws: "ws",
  wsc: "ws",
  dsi: "dsi",
  ids: "dsi",
  nds: "ds",
};

export function supportsEmulatorFileHint(emulatorId: string) {
  return (
    emulatorId === "mgba" || emulatorId === "mesen" || emulatorId === "melonds"
  );
}

export function emulatorFilePlatform(emulatorId: string, file: string) {
  if (!supportsEmulatorFileHint(emulatorId)) return undefined;
  const extension = /\.([a-z0-9]+)(?:\.zst)?$/i.exec(file)?.[1].toLowerCase();
  const key =
    extension && Object.hasOwn(filePlatforms, extension)
      ? filePlatforms[extension]
      : undefined;
  return key && emulatorSearchPlatform(emulatorId, key) ? key : undefined;
}
