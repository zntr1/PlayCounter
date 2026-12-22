/**
 * Which console a RetroArch core plays. The console is the first half of every
 * RetroArch identity (`snes|chrono trigger (usa)`), so a game stays one game
 * when the player changes cores, and two consoles never share one.
 *
 * Never rename a system or move a core to another one: links players made carry
 * the old name. `retroarchCores.test.ts` checks this table against the official
 * core list. The backend maps the same names to IGDB platforms
 * (`retroarchPlatforms.ts` in PlayCounter-backend).
 */

const words = (text: string) => text.split(" ");

const SYSTEM_LABELS = {
  nes: "NES",
  snes: "Super Nintendo",
  n64: "Nintendo 64",
  gb: "Game Boy / Color",
  gba: "Game Boy Advance",
  nds: "Nintendo DS",
  "3ds": "Nintendo 3DS",
  gcwii: "GameCube / Wii",
  wiiu: "Wii U",
  vb: "Virtual Boy",
  pokemini: "Pokémon mini",
  gamewatch: "Game & Watch",
  ps1: "PlayStation",
  ps2: "PlayStation 2",
  ps3: "PlayStation 3",
  ps4: "PlayStation 4",
  psp: "PlayStation Portable",
  vita: "PlayStation Vita",
  xbox: "Xbox",
  xbox360: "Xbox 360",
  md: "Mega Drive / Genesis",
  sms: "Master System",
  gg: "Game Gear",
  sg1000: "SG-1000",
  segacd: "Sega CD",
  "32x": "Sega 32X",
  saturn: "Sega Saturn",
  dc: "Dreamcast",
  pce: "PC Engine / TurboGrafx-16",
  pcfx: "PC-FX",
  ngp: "Neo Geo Pocket",
  neogeocd: "Neo Geo CD",
  ws: "WonderSwan",
  atari2600: "Atari 2600",
  atari5200: "Atari 5200",
  atari7800: "Atari 7800",
  atari8bit: "Atari 8-bit",
  atarist: "Atari ST",
  lynx: "Atari Lynx",
  jaguar: "Atari Jaguar",
  "3do": "3DO",
  coleco: "ColecoVision",
  intellivision: "Intellivision",
  odyssey2: "Odyssey 2 / Videopac",
  vectrex: "Vectrex",
  channelf: "Channel F",
  supervision: "Supervision",
  megaduck: "Mega Duck",
  arcadia: "Arcadia 2001",
  scv: "Super Cassette Vision",
  playdia: "Playdia",
  hyperscan: "HyperScan",
  cdi: "CD-i",
  arcade: "Arcade",
  dos: "DOS",
  scummvm: "ScummVM",
  amiga: "Amiga",
  c64: "Commodore 64",
  vic20: "VIC-20",
  pet: "Commodore PET",
  plus4: "Commodore Plus/4",
  msx: "MSX",
  zx81: "ZX81",
  spectrum: "ZX Spectrum",
  cpc: "Amstrad CPC",
  apple2: "Apple II",
  bbcmicro: "BBC Micro",
  mac: "Mac",
  pc88: "PC-88",
  pc98: "PC-98",
  x1: "Sharp X1",
  x68000: "X68000",
  fmtowns: "FM Towns",
  palm: "Palm OS",
  symbian: "Symbian / N-Gage",
  arduboy: "Arduboy",
  uzebox: "Uzebox",
  doom: "Doom",
  doom3: "Doom 3",
  quake: "Quake",
  quake2: "Quake II",
  quake3: "Quake III",
  wolf3d: "Wolfenstein 3D",
  duke3d: "Duke Nukem 3D",
  cavestory: "Cave Story",
  easyrpg: "RPG Maker",
} as const;

export type RetroArchSystem = keyof typeof SYSTEM_LABELS;

/** Cores for one console each. */
const SINGLE_SYSTEM_CORES: Partial<Record<RetroArchSystem, string>> = {
  nes: "fceumm nestopia quicknes mesen fixnes rustynes",
  n64: "mupen64plus_next mupen64plus_next_gles2 mupen64plus_next_gles3 parallel_n64 n64emu",
  snes:
    "snes9x snes9x_current snes9x2002 snes9x2005 snes9x2005_plus snes9x2010 " +
    "mednafen_snes mednafen_supafaust faust",
  gb: "gambatte sameboy tgbdual gearboy doublecherrygb fixgb irogb",
  gba: "gpsp mednafen_gba vba_next meteor",
  nds: "melonds melondsds desmume desmume2015",
  "3ds": "citra citra2018 azahar panda3ds",
  gcwii: "dolphin",
  wiiu: "cemu",
  vb: "mednafen_vb",
  pokemini: "pokemini",
  gamewatch: "gw",
  ps1: "swanstation duckstation mednafen_psx mednafen_psx_hw pcsx_rearmed riverhorse",
  ps2: "pcsx2 lrps2 play pcee2",
  ps3: "rpcs3",
  ps4: "shadps4",
  psp: "ppsspp",
  vita: "vita3k",
  xbox: "xemu",
  xbox360: "xenia_edge",
  saturn: "mednafen_saturn kronos yabause yabasanshiro ymir",
  pce: "mednafen_pce mednafen_pce_fast mednafen_supergrafx geargrafx",
  pcfx: "mednafen_pcfx",
  ngp: "mednafen_ngp race",
  neogeocd: "neocd",
  ws: "mednafen_wswan",
  atari2600: "stella stella2014 stella2023 tia",
  atari5200: "a5200",
  atari7800: "prosystem",
  atarist: "hatari hatari2014 hatarib",
  lynx: "handy mednafen_lynx gearlynx holani",
  jaguar: "virtualjaguar",
  "3do": "opera 4do",
  coleco: "gearcoleco jollycv",
  intellivision: "freeintv",
  odyssey2: "o2em",
  vectrex: "vecx",
  channelf: "freechaf",
  supervision: "potator",
  megaduck: "sameduck",
  arcadia: "amiarcadia",
  scv: "emuscv",
  playdia: "playdiaemu",
  hyperscan: "hyperscanemu",
  cdi: "same_cdi cdi2015",
  arcade:
    "fbneo fbalpha fbalpha2012 fbalpha2012_cps1 fbalpha2012_cps2 fbalpha2012_cps3 " +
    "fbalpha2012_neogeo mame mame2000 mame2003 mame2003_plus mame2003_midway " +
    "mame2010 mame2015 mame2016 hbmame odin supermodel dice hypseushw dirksimple",
  dos: "dosbox_pure dosbox_svn dosbox_core dosbox rust_dos pcem",
  scummvm: "scummvm",
  amiga: "puae puae2021 uae4arm amiberry",
  c64: "vice_x64 vice_x64sc vice_x128 vice_xscpu64 frodo",
  vic20: "vice_xvic",
  pet: "vice_xpet",
  plus4: "vice_xplus4",
  msx: "fmsx",
  zx81: "81",
  spectrum: "fuse",
  cpc: "cap32 crocods",
  apple2: "applewin",
  bbcmicro: "b2",
  mac: "minivmac",
  pc88: "quasi88",
  pc98: "nekop2 np2kai",
  x1: "x1",
  x68000: "px68k",
  fmtowns: "geartowns",
  palm: "mu",
  symbian: "eka2l1",
  arduboy: "arduous ardens",
  uzebox: "uzem",
  doom: "prboom uzdoom",
  doom3: "boom3 boom3_xp",
  quake: "tyrquake",
  quake2: "vitaquake2 vitaquake2-rogue vitaquake2-xatrix vitaquake2-zaero",
  quake3: "vitaquake3",
  wolf3d: "ecwolf",
  duke3d: "eduke32",
  cavestory: "nxengine doukutsu_rs",
  easyrpg: "easyrpg",
};

/** Cores for several consoles: the file's ending tells which. The first one
 *  stands for endings that say nothing, such as a cartridge's `.bin`. */
const MULTI_SYSTEM_CORES: Record<string, readonly RetroArchSystem[]> = {
  mesen2: [
    "nes",
    "snes",
    "gb",
    "gba",
    "pce",
    "sms",
    "gg",
    "sg1000",
    "coleco",
    "ws",
  ],
  ares: [
    "nes",
    "snes",
    "n64",
    "gb",
    "gba",
    "md",
    "sms",
    "gg",
    "sg1000",
    "32x",
    "segacd",
    "pce",
    "ngp",
    "ws",
    "coleco",
    "msx",
    "spectrum",
  ],
  mgba: ["gba", "gb"],
  vbam: ["gba", "gb"],
  gba_ds: ["gba", "gb"],
  skyemu: ["gba", "gb", "nds"],
  boytacean: ["gb", "gba"],
  noods: ["nds", "gba"],
  genesis_plus_gx: ["md", "sms", "gg", "sg1000", "segacd"],
  genesis_plus_gx_wide: ["md", "sms", "gg", "sg1000", "segacd"],
  picodrive: ["md", "sms", "gg", "sg1000", "32x", "segacd"],
  blastem: ["md", "sms", "gg", "sg1000", "coleco", "32x", "segacd"],
  clownmdemu: ["md", "segacd"],
  gearsystem: ["sms", "gg", "sg1000"],
  smsplus: ["sms", "gg", "sg1000", "coleco"],
  bluemsx: ["msx", "coleco", "sg1000"],
  openmsx: ["msx", "coleco", "sg1000"],
  atari800: ["atari5200", "atari8bit"],
  geolith: ["arcade", "neogeocd"],
  // Super Game Boy.
  ...Object.fromEntries(
    words(
      "bsnes bsnes-jg bsnes_cplusplus98 bsnes_hd_beta bsnes2014_accuracy " +
        "bsnes2014_balanced bsnes2014_performance bsnes_mercury_accuracy " +
        "bsnes_mercury_balanced bsnes_mercury_performance nside_sfc_balanced " +
        "mesen-s",
    ).map((core) => [core, ["snes", "gb"] as const]),
  ),
  // Arcade boards with Dreamcast hardware (Naomi, Atomiswave).
  flycast: ["dc", "arcade"],
  reicast: ["dc", "arcade"],
  parallel_dc: ["dc", "arcade"],
};

/** Official cores for a system or engine of their own: the core's name stands
 *  for it. */
const OWN_SYSTEM_CORES = new Set(
  words(
    "bbkemu bennugd bk cannonball chailove coolbaremu dingooemu ep128emu_core " +
      "flashem galaksija gam4980 gametank geardox jaxe jumpnbump linuxloader " +
      "lowresnx lutro m2000 mcsoftserve mojozork native32emu nicaiemu nuance " +
      "numero oberon openlara pd777 piece pokket pokketstation qemu " +
      "reminiscence retro8 spmp8000emu squirreljme superbroswar tamalibretro " +
      "theodore tic80 uw8 vaporspec vemulator vice_xcbm2 vice_xcbm5x0 " +
      "vircon32 virtualxt wasm4 wqxemu x16emu",
  ),
);

/** Media players and tools: running one is not playing. */
export const NON_GAME_CORES: ReadonlySet<string> = new Set(
  words(
    "3dengine ffmpeg gme imageviewer mpv pocketcdg radio remotejoy romcleaner " +
      "video_processor windowcast",
  ),
);

/** Cores that are a game themselves and need no file. */
export const CONTENTLESS_GAME_CORES: ReadonlyMap<string, string> = new Map([
  ["2048", "2048"],
  ["anarch", "Anarch"],
  ["craft", "Craft"],
  ["dinothawr", "Dinothawr"],
  ["gong", "Gong"],
  ["mrboom", "Mr.Boom"],
  ["thepowdertoy", "The Powder Toy"],
  ["xrick", "XRick"],
]);

const CORE_SYSTEMS = new Map<string, readonly string[]>([
  ...Object.entries(SINGLE_SYSTEM_CORES).flatMap(([system, cores]) =>
    words(cores).map((core) => [core, [system]] as const),
  ),
  ...Object.entries(MULTI_SYSTEM_CORES),
  ...[...OWN_SYSTEM_CORES].map((core) => [core, [core]] as const),
]);

/** Endings that name one console, for cores that play several. */
const EXTENSION_SYSTEMS: ReadonlyMap<string, RetroArchSystem> = new Map(
  Object.entries({
    nes: "nes fds unf unif fc nsf",
    snes: "sfc smc fig swc bs st bml",
    n64: "n64 z64 v64 ndd",
    gb: "gb gbc sgb dmg cgb",
    gba: "gba agb",
    nds: "nds ids dsi srl",
    md: "md gen smd 68k sgd mdx",
    sms: "sms bms",
    gg: "gg",
    sg1000: "sg sg1 sc sc3 sf7 mv",
    "32x": "32x",
    pce: "pce sgx",
    ngp: "ngp ngc ngpc npc",
    ws: "ws wsc pc2 pcv2",
    coleco: "col cv",
    msx: "mx1 mx2",
    spectrum: "tzx z80",
    atari8bit: "atr xfd dcm cas atx xex com car",
  } satisfies Partial<Record<RetroArchSystem, string>>).flatMap(
    ([system, extensions]) =>
      words(extensions).map(
        (extension) => [extension, system as RetroArchSystem] as const,
      ),
  ),
);

const DISC_EXTENSIONS = new Set(
  words("chd cue ccd iso img mds mdf toc m3u nrg gdi cdi"),
);
const ARCHIVE_EXTENSIONS = new Set(words("zip 7z apk rar"));

/** Every ending an official core opens as a game. `retroarchCores.test.ts`
 *  reports a new one. */
const CONTENT_EXTENSIONS = new Set(
  words(
    "2d 2hd 2img 2mg 32x 3ds 3dsx 68k 7z 86f 88d 8xg 8xk 8xp 98d a0 a26 a52 " +
      "a78 aba abs acgame acsi adf adz agb ahd apk apl app arduboy atr atx " +
      "axf b b0 bas bat bcci bcxi bin bin777 bll bml bms bs bsx c2s c3s car " +
      "cart cas cbe cbn cc ccd cci cd cdf cdg cdi cdt cgb ch8 chai chailove " +
      "chd chf cia ciso cmd cof col com conf cpr cps crt cso ctr cue cv cxi " +
      "d2m d4m d64 d6z d71 d77 d7z d80 d81 d82 d88 d8z d98 dcb dci dck dcm " +
      "ddp dff di1 di2 dim dirksimple dmg dmk dms do dol dosc dosz dsd dsi " +
      "dsk dtf duck dup dx1 dx2 easyrpg ecm eka2l1 elf exe fc fd fdd fdi fds " +
      "fig flp g41 g4z g64 g6z gal gam gb gba gbc gbx gcm gcz gd3 gd7 gdi gem " +
      "gen gg gme grp gs gtr h0 h1 h2 h3 h4 h5 h6 hdd hdf hdi hdm hdn hdv hdz " +
      "hex hvf ide ids iie ima img ipf ipk3 ipk7 irx iso isz iwad j64 jad jag " +
      "jam jar jrc k7 kcr kjx ldb lev lha lindbergh lnx love lst lutro lyx " +
      "lzh m3u m3u8 m5 m7 mcd mcr mcs md mdf mds mdx mfm mgw min mmi msa mv " +
      "mx1 mx2 myv n3d n64 nbz ndd nds neo nes ngc ngp ngpc nhd nib npc nrg " +
      "nsf nuon nx o p p00 p8 pak pbp pc2 pce pco pcv2 pdb pfi phd pk3 pk4 " +
      "pk7 pkg pkz po pqa prc prg prx psexe pss psx ptn777 pup pwad qcow " +
      "qcow2 qd rar raw ri rom rp9 rpx run rvz rzx sc sc3 sc8 scl scsi " +
      "scummvm sdm self seq sf sf7 sfb sfc sfo sg sg1 sgb sgd sgm sgx shd sis " +
      "sisx slave smc smd smf sms sna sod sqc srl ssd ssl st stx sv swc szx " +
      "t64 t81 tap tc tfd tgc thd tic tmd toc tr2 trd trn tvc tvcwav tzx u1 " +
      "u88 uae unf unif uw8 uze v32 v64 vaporbin vb vboy vec vfd vfl vhd vms " +
      "voc vpk vsf wad wasm wbfs whd wia wl1 wl6 woz ws wsc wua wud wux x64 " +
      "x6z xcp xdf xex xfd xiso xo8 xsa z z1 z3 z3dsx z64 z80 zcci zcxi zip " +
      "zso",
  ),
);

/** Compressed files keep the ending of what is in them: `game.sfc.gz`. */
const COMPRESSED_RE = /\.(?:gz|zst|z)$/i;

export function splitContentExtension(fileName: string): {
  stem: string;
  extension: string;
  /** False for a file no official core opens as a game. */
  known: boolean;
} {
  const name = fileName.replace(COMPRESSED_RE, "");
  const match = /^(.+)\.([a-z0-9]{1,10})$/i.exec(name);
  const extension = match?.[2].toLowerCase() ?? "";
  return match && CONTENT_EXTENSIONS.has(extension)
    ? { stem: match[1], extension, known: true }
    : { stem: name, extension, known: false };
}

/** Systems whose games RetroArch streams from a disc image it keeps open. An
 *  arcade game's image has the board's file name, not the game's. */
const DISC_SYSTEMS: ReadonlySet<string> = new Set<RetroArchSystem>([
  "gcwii",
  "wiiu",
  "ps1",
  "ps2",
  "ps3",
  "psp",
  "xbox",
  "xbox360",
  "segacd",
  "saturn",
  "dc",
  "pce",
  "pcfx",
  "neogeocd",
  "3do",
  "cdi",
  "playdia",
  "hyperscan",
  "fmtowns",
]);

/** The archive is the game here, not a ROM packed in it. */
const WHOLE_ARCHIVE_SYSTEMS: ReadonlySet<string> = new Set<RetroArchSystem>([
  "arcade",
  "dos",
]);

/** One game engine each, not a console. */
const ENGINE_SYSTEMS: ReadonlySet<string> = new Set<RetroArchSystem>([
  "doom",
  "doom3",
  "quake",
  "quake2",
  "quake3",
  "wolf3d",
  "duke3d",
  "cavestory",
  "easyrpg",
]);

const comparable = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Folders named after a console hold many games. */
const CONSOLE_NAMES: ReadonlySet<string> = new Set(
  Object.entries(SYSTEM_LABELS)
    .filter(([system]) => !ENGINE_SYSTEMS.has(system))
    .flatMap(([system, label]) => [system, label, ...label.split(" / ")])
    .map(comparable),
);

/** For what PlayCounter cannot place on a console. Never a console's name. */
const coreOnly = (core: string) => `core-${core}`;

export type RetroArchSystemMatch = {
  system: string;
  /** False when neither core nor file tells the console: the identity then
   *  stays on this PC. */
  certain: boolean;
};

export function resolveRetroArchSystem(
  core: string | null,
  extension: string,
  options: { discTrack?: boolean } = {},
): RetroArchSystemMatch {
  const systems = core ? CORE_SYSTEMS.get(core) : undefined;
  if (!systems) {
    return { system: core ? coreOnly(core) : "unknown", certain: false };
  }
  if (systems.length === 1) return { system: systems[0], certain: true };

  const pick = (system: string | undefined) =>
    system && systems.includes(system) ? { system, certain: true } : null;
  const isDisc = options.discTrack === true || DISC_EXTENSIONS.has(extension);
  const match =
    (isDisc && pick(systems.find((system) => DISC_SYSTEMS.has(system)))) ||
    pick(EXTENSION_SYSTEMS.get(extension));
  if (match) return match;
  if (systems.includes("arcade")) {
    return {
      system: extension === "elf" ? systems[0] : "arcade",
      certain: true,
    };
  }
  return ARCHIVE_EXTENSIONS.has(extension)
    ? { system: coreOnly(core!), certain: false }
    : { system: systems[0], certain: true };
}

const systemsOf = (core: string | null) =>
  (core && CORE_SYSTEMS.get(core)) || [];

/** Whether `core` plays this file of `other` as well. Mesen and Snes9x share
 *  the Super Nintendo, but not Mesen's Game Boy games. */
export function playsFileOf(core: string, other: string, fileName: string) {
  const others = systemsOf(other);
  const shared = systemsOf(core).filter((system) => others.includes(system));
  const { extension } = splitContentExtension(fileName);
  if (DISC_EXTENSIONS.has(extension)) {
    return shared.some((system) => DISC_SYSTEMS.has(system));
  }
  const system = EXTENSION_SYSTEMS.get(extension);
  // An ending like `.bin` says nothing: then all of `other` has to fit.
  return system
    ? shared.includes(system)
    : shared.length > 0 && shared.length === others.length;
}

/** Whether a file the core keeps open can name its game. */
export function streamsDiscs(core: string | null) {
  const systems = systemsOf(core);
  return systems.length === 0 || systems.some((it) => DISC_SYSTEMS.has(it));
}

export function playsWholeArchives(core: string | null) {
  return systemsOf(core).some((it) => WHOLE_ARCHIVE_SYSTEMS.has(it));
}

/** The game among the files in an archive, or null when several could be it.
 *  RetroArch opens only what the core plays. */
export function packedGame(
  core: string | null,
  fileNames: readonly string[],
): string | null {
  if (fileNames.length === 1) return fileNames[0];
  const systems = systemsOf(core);
  const playable = fileNames
    .map((name) => ({ name, ...splitContentExtension(name) }))
    .map((file) => ({ ...file, system: EXTENSION_SYSTEMS.get(file.extension) }))
    .filter(
      ({ known, extension, system }) =>
        known &&
        !ARCHIVE_EXTENSIONS.has(extension) &&
        (!system || systems.length === 0 || systems.includes(system)),
    );
  if (playable.length === 1) return playable[0].name;
  // Files like `.bin` can be anything, but a read-me file ends in `.md` like
  // a Mega Drive game.
  const cartridges = playable.filter(({ system }) => system);
  return cartridges.length === 1 && cartridges[0].extension !== "md"
    ? cartridges[0].name
    : null;
}

/** Whether a game can be a folder whose files are named alike in every game
 *  (`disc.gdi`, `pak0.pak`, `RPG_RT.ldb`). */
export function keepsGamesInFolders(system: string) {
  return (
    system === "dos" || DISC_SYSTEMS.has(system) || ENGINE_SYSTEMS.has(system)
  );
}

export function isConsoleName(folder: string) {
  return CONSOLE_NAMES.has(comparable(folder));
}

/** Names cores give themselves in the window title, where the file's name
 *  does not already say it. */
const TITLE_ALIASES: Readonly<Record<string, string>> = {
  caprice32: "cap32",
  daphne: "hypseushw",
  dosboxx: "dosbox",
  emir: "ymir",
  finalburnneo: "fbneo",
  gamemusicemu: "gme",
  imagedisplay: "imageviewer",
  mednafenbsnes: "mednafen_snes",
  mednafenneopop: "mednafen_ngp",
  mednafenwonderswan: "mednafen_wswan",
  mesence: "mesen2",
  microw8: "uw8",
  minivmacii: "minivmac",
  nekoprojectii: "nekop2",
  nekoprojectiikai: "np2kai",
  nside: "nside_sfc_balanced",
  philipscdi2015: "cdi2015",
  pieceemu: "piece",
  smsplusgx: "smsplus",
};

const TITLE_CORES: ReadonlyMap<string, string> = new Map([
  ...[
    ...CORE_SYSTEMS.keys(),
    ...NON_GAME_CORES,
    ...CONTENTLESS_GAME_CORES.keys(),
  ].map((core) => [comparable(core), core] as const),
  ...Object.entries(TITLE_ALIASES),
]);

/** The core in "Snes9x 1.63 af870e0": the longest start that is a core's name,
 *  so a version never counts as part of it. */
export function coreFromTitle(text: string): string | null {
  const parts = text.trim().split(/\s+/);
  for (let count = parts.length; count > 0; count -= 1) {
    const name = comparable(parts.slice(0, count).join(""));
    const core = TITLE_CORES.get(name.replace(/^beetle/, "mednafen"));
    if (core) return core;
  }
  return null;
}

/** "Super Nintendo" for `snes|…`; undefined when the console is not known. */
export function retroArchSystemLabel(contentValue: string): string | undefined {
  const system = contentValue.split("|", 1)[0];
  return Object.hasOwn(SYSTEM_LABELS, system)
    ? SYSTEM_LABELS[system as RetroArchSystem]
    : undefined;
}
