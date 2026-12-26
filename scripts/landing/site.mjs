// Published website facts. Update only for a verified public release.
// Desktop development can be ahead of the installer advertised here.
export const site = {
  origin: "https://playcounter.app",
  name: "PlayCounter",
  version: "1.10.0",
  reviewed: "2026-09-24",
  // Optional, for the release named in `version`: its publish date and the
  // byte size of PlayCounter-Setup.exe, both from the GitHub release. When null,
  // the download line omits the size and the structured data omits the date.
  releaseDate: null,
  installerBytes: null,
  download:
    "https://github.com/zntr1/PlayCounter/releases/latest/download/PlayCounter-Setup.exe",
  releases: "https://github.com/zntr1/PlayCounter/releases/latest",
  repository: "https://github.com/zntr1/PlayCounter",
  discord: "https://discord.gg/t2nG3jaEEY",
  description:
    "Free Windows app that tracks how long you play your PC games, from any launcher, disc or emulator. Import Steam, Xbox, Epic, GOG, PlayStation and Nintendo hours.",
  milestone: "2,000+ active users.",
  // The milestone is the owner's own count of active users, December 2026.
  // It is not the presence endpoint's online installation count or a download count.
  steamStatus: "Coming soon to Steam",
  steam: "https://store.steampowered.com/app/5639480/",
  // No date and no link until there is something to download.
  linuxStatus: "Coming soon to Linux",
  iphoneStatus: "Coming soon to iPhone",
  // Hero video, made in code (source: E:\repos\repos\PlayCounter-trailer, not
  // in this repo). The silent loop previews the app; the trailer plays with
  // sound on request. Rename the files (-v2) when replacing them: /videos/ is
  // cached for a year. uploadDate is the day the video first went live.
  trailer: {
    name: "PlayCounter trailer",
    description:
      "53 seconds of PlayCounter: start a game the way you always do, PlayCounter tracks it, and every session lands in your library, history and achievements.",
    duration: "PT53S",
    label: "0:53",
    uploadDate: "2026-09-30",
    width: 1920,
    height: 1080,
    webm: "/videos/playcounter-trailer-v1.webm",
    mp4: "/videos/playcounter-trailer-v1.mp4",
    loopWebm: "/videos/playcounter-loop-v1.webm",
    loopMp4: "/videos/playcounter-loop-v1.mp4",
    poster: "/videos/playcounter-loop-v1-poster.webp",
  },
  // App views and guide steps, captured from the 1.10.0 UI with an example
  // library. "window" images are full app windows with a 1000px variant; "crop"
  // images are 2x captures and width/height are their display size.
  screenshots: {
    library: {
      kind: "window",
      file: "playcounter-library-v1-10-0.webp",
      small: "playcounter-library-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter My Games in the dark theme: Elden Ring pinned as a banner above game covers, shelves and the launchers from Steam to Nintendo in the sidebar",
    },
    now: {
      kind: "window",
      file: "playcounter-now-playing-v1-10-0.webp",
      small: "playcounter-now-playing-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter Now Playing for Elden Ring: a live session timer with a pause button, total playtime, session count and counters for bosses and deaths with minus and plus buttons",
    },
    // The owner's own screenshot, with the mark up tools open over the game.
    screenshots: {
      kind: "window",
      file: "playcounter-screenshot-markup-v1.webp",
      small: "playcounter-screenshot-markup-v1-1000.webp",
      width: 2000,
      height: 1125,
      alt: "PlayCounter marking up a screenshot of Queen’s Domain right over the game: a “Check later” sticker with an arrow pointing at a sealed door, a circle around a chest with the stickers “Loot” and “Locked”, the drawing tools and sticker choices under the picture, and a caption about the closed entrance and the locked chest",
    },
    counters: {
      kind: "window",
      file: "playcounter-counters-v1-10-0.webp",
      small: "playcounter-counters-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "Elden Ring’s Counters tab in PlayCounter: Bosses and Deaths, 240 deaths this playthrough, 7.5 per hour played, a chart of the last 12 sessions and settings for the live timer and an own key",
    },
    history: {
      kind: "window",
      file: "playcounter-history-v1-10-0.webp",
      small: "playcounter-history-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter My History for this month: 203 hours played across 26 days, highlights such as the longest session and best streak, and a strip of the whole history to pick days from",
    },
    "game-achievements": {
      kind: "window",
      file: "playcounter-game-achievements-v1-10-0.webp",
      small: "playcounter-game-achievements-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "Rocket League’s achievements in PlayCounter: 30 of 88 unlocked from Epic Games, sorted by newest unlock, each with its unlock date, XP and share of players",
    },
    howlongtobeat: {
      kind: "window",
      file: "playcounter-howlongtobeat-v1-10-0.webp",
      small: "playcounter-howlongtobeat-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "How long to beat for Cyberpunk 2077: Main story 26 hours, Main + extras 62 hours, Completionist 106 hours, a bar at 28 hours played and the values to add your time on HowLongToBeat",
    },
    playstation: {
      kind: "window",
      file: "playcounter-playstation-v1-10-0.webp",
      small: "playcounter-playstation-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter Now Playing with Ghost of Tsushima running on a PS5: a live session timer, the label Playing on PS5 and the total playtime",
    },
    achievements: {
      kind: "window",
      file: "playcounter-achievements-v1-10-0.webp",
      small: "playcounter-achievements-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter Achievements with milestone progress, the next unlocks and lifetime playtime trophies",
    },
    playthroughs: {
      kind: "window",
      file: "playcounter-playthroughs-v1-10-0.webp",
      small: "playcounter-playthroughs-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "The Playthroughs tab for Cyberpunk 2077: a finished run with 23 hours next to the current one, its note, and a timeline of sessions with their own notes and a screenshot",
    },
    media: {
      kind: "window",
      file: "playcounter-media-v1-10-0.webp",
      small: "playcounter-media-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "The Media tab for Elden Ring: a linked GeForce folder, three video clips and two screenshots, each with its date and the session it belongs to",
    },
    "tier-list": {
      kind: "window",
      file: "playcounter-tier-list-v1-10-0.webp",
      small: "playcounter-tier-list-v1-10-0-1000.webp",
      width: 2000,
      height: 1132,
      alt: "PlayCounter’s Tier list page with 12 of 14 games ranked from S to F, two games waiting under Unranked and a Share button",
    },
    profile: {
      kind: "window",
      file: "playcounter-profile-v1-10-0.webp",
      small: "playcounter-profile-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "A PlayCounter profile: a picture and name over a banner of game covers, 753 hours in 14 games, badges and Elden Ring as the favorite game",
    },
    recompiled: {
      kind: "window",
      file: "playcounter-recompiled-v1-10-0.webp",
      small: "playcounter-recompiled-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "Now Playing with the made-up game Tiny Lantern Keeper running as a recompiled PC version: a live session timer, 9 hours total and 6 sessions",
    },
    "recomp-queue": {
      kind: "crop",
      file: "guide-recomp-queue-v1-10-0.webp",
      width: 814,
      height: 497,
      alt: "Discovered review card for LanternKeeperRecompiled.exe, running right now, with Add & Share highlighted",
    },
    "recomp-share": {
      kind: "crop",
      file: "guide-recomp-share-v1-10-0.webp",
      width: 936,
      height: 717,
      alt: "Suggest community game for LanternKeeperRecompiled.exe with the original game Tiny Lantern Keeper selected and Add and share highlighted",
    },
    grid: {
      kind: "window",
      file: "playcounter-library-grid-v1-10-0.webp",
      small: "playcounter-library-grid-v1-10-0-1000.webp",
      width: 2000,
      height: 1334,
      alt: "PlayCounter My Games in the Covers view: eight big game covers sorted by most played, shelves above them, and Cyberpunk 2077 marked as running",
    },
    "memory-lane": {
      kind: "window",
      file: "playcounter-memory-lane-v1-10-0.webp",
      small: "playcounter-memory-lane-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "A Memory lane round in PlayCounter: PC games released up to 2009, the best known first. The cover of Half-Life 2 between the buttons Not played and Played, next to a pile of three games added to My Games",
    },
    console: {
      kind: "window",
      file: "playcounter-console-mode-v1-10-0.webp",
      small: "playcounter-console-mode-v1-10-0-1000.webp",
      width: 2000,
      height: 1126,
      alt: "PlayCounter’s console mode in full screen: Elden Ring with a big cover, its playtime and the buttons Play and Details, shelves along the top and the next games below, with controller buttons shown",
    },
    dosbox: {
      kind: "window",
      file: "playcounter-dosbox-v1-10-0.webp",
      small: "playcounter-dosbox-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter DOSBox page with playtime across five linked DOS games, including The Ultimate DOOM and Wolfenstein 3D",
    },
    discovered: {
      kind: "window",
      file: "playcounter-discovered-v1-10-0.webp",
      small: "playcounter-discovered-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter Discovered with an unrecognized game file, LanternKeeper.exe, and the actions Add & Share, Add as Custom, Ignore and Skip for now",
    },
    social: {
      file: "playcounter-social-v1-2-0.png",
      width: 1200,
      height: 630,
      alt: "The PlayCounter logo and the line: Every session counts.",
    },
    "battlenet-now": {
      kind: "window",
      file: "guide-battlenet-now-playing-v1-10-0.webp",
      small: "guide-battlenet-now-playing-v1-10-0-1000.webp",
      width: 2000,
      height: 1250,
      alt: "World of Warcraft tracked in Now Playing with a running session timer, while the Battle.net source in the sidebar shows 0 imported games",
    },
    "wow-pick": {
      kind: "crop",
      file: "guide-wow-pick-v1-10-0.webp",
      width: 1170,
      height: 638,
      alt: "Now Playing asks: Which game is Wow.exe? World of Warcraft: Forever is highlighted next to World of Warcraft",
    },
    "battlenet-library": {
      kind: "window",
      file: "guide-battlenet-library-v1-10-0.webp",
      small: "guide-battlenet-library-v1-10-0-1000.webp",
      width: 2000,
      height: 1388,
      alt: "My Games with Battle.net selected in the sidebar and the Import from Battle.net button highlighted",
    },
    "battlenet-import": {
      kind: "crop",
      file: "guide-battlenet-import-v1-10-0.webp",
      width: 1170,
      height: 462,
      alt: "The Battle.net importer with the choices Your Battle.net account and Only installed games, and the button Sign in and find games highlighted",
    },
    "battlenet-notice": {
      kind: "crop",
      file: "guide-battlenet-notice-v1-10-0.webp",
      width: 552,
      height: 515,
      alt: "Notice: Battle.net does not provide historical playtime. After importing, right-click a game in My Games and choose Adjust total playtime.",
    },
    "battlenet-review": {
      kind: "crop",
      file: "guide-battlenet-review-v1-10-0.webp",
      width: 1162,
      height: 755,
      alt: "Three Battle.net games ready to import, with Diablo IV and World of Warcraft: Midnight checked and the button Import 2 games highlighted",
    },
    "adjust-menu": {
      kind: "crop",
      file: "guide-adjust-menu-v1-10-0.webp",
      width: 628,
      height: 549,
      alt: "Right-click menu of a game in My Games with Playtime open and Adjust total playtime highlighted",
    },
    "adjust-dialog": {
      kind: "crop",
      file: "guide-adjust-dialog-v1-10-0.webp",
      width: 488,
      height: 701,
      alt: "Adjust total playtime for World of Warcraft: Midnight, with 317 hours and 5 minutes entered as the new total",
    },
    "adjust-result": {
      kind: "crop",
      file: "guide-adjust-result-v1-10-0.webp",
      width: 305,
      height: 481,
      alt: "The World of Warcraft: Midnight card in My Games now showing 317h 5m in 18 sessions",
    },
    "log-session": {
      kind: "crop",
      file: "guide-log-session-v1-10-0.webp",
      width: 488,
      height: 796,
      alt: "Log a missed session with a session length of 2 hours 30 minutes and the date and time it ended",
    },
    "discovered-queue": {
      kind: "crop",
      file: "guide-discovered-queue-v1-10-0.webp",
      width: 814,
      height: 497,
      alt: "Discovered review card for LanternKeeper.exe, running right now, with Add & Share highlighted",
    },
    "discovered-share": {
      kind: "crop",
      file: "guide-discovered-share-v1-10-0.webp",
      width: 936,
      height: 717,
      alt: "Suggest community game with the search result Tiny Lantern Keeper selected and Add and share highlighted",
    },
    "discovered-custom": {
      kind: "crop",
      file: "guide-discovered-custom-v1-10-0.webp",
      width: 814,
      height: 596,
      alt: "Add as Custom with the name Tiny Lantern Keeper entered and Save highlighted",
    },
    "steam-import": {
      kind: "crop",
      file: "guide-steam-import-v1-10-0.webp",
      width: 1170,
      height: 462,
      alt: "Steam importer with a local Steam account selected and Find games highlighted",
    },
    "xbox-import": {
      kind: "crop",
      file: "guide-xbox-import-v1-10-0.webp",
      width: 1170,
      height: 493,
      alt: "Xbox importer with Sign in and find games highlighted",
    },
  },
  importers: [
    {
      id: "steam",
      name: "Steam",
      logo: "/brands/steam.svg",
      method: "From Steam on this PC",
      brings: "Games + your Steam hours",
      detail:
        "Choose a local Steam account, review its games and import them with the playtime Steam recorded. No extra sign-in.",
      guide: "/check-playtime-on-steam/",
      guideLabel: "Import Steam playtime",
    },
    {
      id: "xbox",
      name: "Xbox & PC Game Pass",
      logo: "/brands/xbox.svg",
      method: "With Microsoft sign-in",
      brings: "Games + your Xbox hours",
      detail:
        "Review games from your Xbox account and import the playtime Xbox reports for them. You choose what to keep.",
      guide: "/check-playtime-xbox-game-pass/",
      guideLabel: "Import Xbox playtime",
    },
    {
      id: "epic",
      name: "Epic Games",
      logo: "/brands/epic.svg",
      method: "With Epic sign-in",
      brings: "Games + your Epic hours",
      detail:
        "Sign in to bring in your Epic library with the playtime Epic recorded. Or just scan installed games without signing in; their earlier hours then stay unknown.",
      guide: "/check-playtime-epic-games/",
      guideLabel: "Import Epic playtime",
    },
    {
      id: "gog",
      name: "GOG",
      logo: "/brands/gog.svg",
      method: "With GOG sign-in",
      brings: "Games + your GOG hours",
      detail:
        "Sign in to bring in your GOG library with the playtime GOG recorded. Or just scan installed games without signing in; their earlier hours then stay unknown.",
      guide: "/check-playtime-gog-galaxy/",
      guideLabel: "Import GOG playtime",
    },
    {
      id: "playstation",
      name: "PlayStation",
      logo: "/brands/playstation.svg",
      method: "With PlayStation sign-in",
      brings: "Games + your PS5 & PS4 hours",
      detail:
        "Sign in to bring in your PS5 and PS4 games with the playtime Sony recorded. While PlayCounter runs, a game you start on the console shows up live in Now Playing.",
      guide: "/check-playtime-ps5/",
      guideLabel: "Import PS5 playtime",
    },
    {
      id: "nintendo",
      name: "Nintendo",
      logo: "/brands/nintendo.svg",
      method: "With Nintendo Account sign-in",
      brings: "Games + your Switch hours",
      isNew: true,
      detail:
        "Sign in to bring in the games you played on your Nintendo Switch with the playtime Nintendo recorded. While PlayCounter runs, it reads your totals again about once an hour.",
      guide: "/check-playtime-nintendo-switch/",
      guideLabel: "Import Switch playtime",
    },
    {
      id: "battlenet",
      name: "Battle.net",
      logo: "/brands/battlenet.svg",
      method: "Optional · tracking works without it",
      brings: "Game list only · no playtime",
      detail:
        "Battle.net shares no playtime, so there is nothing to bring over but your game list. You can skip it: start your games from Battle.net and PlayCounter tracks them anyway. Set earlier hours yourself, for example from WoW’s /played.",
      guide: "/check-playtime-battle-net/",
      guideLabel: "Track Battle.net games",
    },
  ],
  // Every emulator the app has a detection for. Texts that name or count them
  // read this list, so an emulator added here shows up everywhere.
  emulatorGroups: [
    {
      id: "nintendo",
      title: "Nintendo",
      emulators: [
        {
          id: "snes9x",
          name: "Snes9x",
          logo: "/brands/snes9x.png",
          systems: "SNES",
        },
        {
          id: "project64",
          name: "Project64",
          logo: "/brands/project64.png",
          systems: "Nintendo 64",
        },
        {
          id: "mgba",
          name: "mGBA",
          logo: "/brands/mgba.png",
          systems: "Game Boy, Color & Advance",
        },
        {
          id: "melonds",
          name: "melonDS",
          logo: "/brands/melonds.png",
          systems: "Nintendo DS",
        },
        {
          id: "azahar",
          name: "Azahar",
          logo: "/brands/azahar.png",
          systems: "Nintendo 3DS",
        },
        {
          id: "dolphin",
          name: "Dolphin",
          logo: "/brands/dolphin.svg",
          systems: "GameCube & Wii",
        },
        {
          id: "cemu",
          name: "Cemu",
          logo: "/brands/cemu.png",
          systems: "Wii U",
        },
        {
          id: "ryujinx",
          name: "Ryujinx",
          logo: "/brands/ryujinx.png",
          systems: "Nintendo Switch",
        },
        {
          id: "eden",
          name: "Eden",
          logo: "/brands/eden.png",
          systems: "Nintendo Switch",
        },
        {
          id: "yuzu",
          name: "yuzu",
          logo: "/brands/yuzu.svg",
          systems: "Nintendo Switch",
        },
        {
          id: "suyu",
          name: "suyu",
          logo: "/brands/suyu.svg",
          systems: "Nintendo Switch",
        },
      ],
    },
    {
      id: "playstation",
      title: "PlayStation",
      emulators: [
        {
          id: "duckstation",
          name: "DuckStation",
          logo: "/brands/duckstation.png",
          systems: "PlayStation",
        },
        {
          id: "pcsx2",
          name: "PCSX2",
          logo: "/brands/pcsx2.png",
          systems: "PlayStation 2",
        },
        {
          id: "rpcs3",
          name: "RPCS3",
          logo: "/brands/rpcs3.svg",
          systems: "PlayStation 3",
        },
        {
          id: "shadps4",
          name: "shadPS4",
          logo: "/brands/shadps4.png",
          systems: "PlayStation 4",
        },
        {
          id: "ppsspp",
          name: "PPSSPP",
          logo: "/brands/ppsspp.png",
          systems: "PSP",
        },
        {
          id: "vita3k",
          name: "Vita3K",
          logo: "/brands/vita3k.svg",
          systems: "PS Vita",
        },
      ],
    },
    {
      id: "xbox",
      title: "Xbox & Dreamcast",
      emulators: [
        {
          id: "xemu",
          name: "xemu",
          logo: "/brands/xemu.svg",
          systems: "Xbox",
        },
        {
          id: "xenia",
          name: "Xenia",
          logo: "/brands/xenia.png",
          systems: "Xbox 360",
        },
        {
          id: "flycast",
          name: "Flycast",
          logo: "/brands/flycast.png",
          systems: "Dreamcast",
        },
      ],
    },
    {
      id: "many",
      title: "Many consoles in one",
      emulators: [
        {
          id: "retroarch",
          name: "RetroArch",
          logo: "/brands/retroarch.svg",
          systems: "NES to PlayStation, by core",
        },
        {
          id: "mesen",
          name: "Mesen",
          logo: "/brands/mesen.png",
          systems: "NES, SNES, Game Boy & more",
        },
      ],
    },
    {
      id: "pc",
      title: "PC & Android",
      emulators: [
        {
          id: "dosbox",
          name: "DOSBox",
          logo: "/brands/dosbox.png",
          systems: "DOS games",
        },
        {
          id: "bluestacks",
          name: "BlueStacks",
          logo: "/brands/bluestacks.png",
          systems: "Android",
        },
      ],
    },
  ],
  languages: [
    "English",
    "Deutsch",
    "Español",
    "Français",
    "Polski",
    "Português (Brasil)",
    "Русский",
    "中文（简体）",
  ],
};

const emulators = site.emulatorGroups.flatMap((group) => group.emulators);
export const emulatorCount = emulators.length;
export const emulatorNames = (word = "and") =>
  `${emulators
    .slice(0, -1)
    .map(({ name }) => name)
    .join(", ")} ${word} ${emulators.at(-1).name}`;

export const mergedPages = {
  "game-time-tracker-windows": "/",
  "how-much-time-do-i-spend-gaming":
    "/total-playtime-across-all-launchers/#totals",
};
export const retiredPages = [
  "playcounter-vs-playnite",
  "best-free-game-playtime-trackers",
  "steam-replay-alternative",
];

export const faq = [
  [
    "Is PlayCounter free?",
    "Yes. The Windows app is free, and the desktop source is available under the MIT license. There is no subscription, and you don’t need a PlayCounter account.",
  ],
  [
    "Do I need to launch my games through PlayCounter?",
    'No. Keep PlayCounter running, including in the system tray, and launch games as usual. It records recognized games automatically, regardless of launcher. If a game is not recognized, add it in Discovered. <a href="/game-not-detected/">How to add a game</a>.',
  ],
  [
    "Can I bring in hours from before I installed it?",
    'Yes. Steam, Xbox, Epic, GOG, PlayStation and Nintendo imports bring in the playtime those services report. For Battle.net and every other launcher, set a game’s earlier total yourself with Adjust total playtime. New sessions count on top. Neither creates past sessions in your history. <a href="/adjust-total-playtime/">How to set a total</a>.',
  ],
  [
    "Which emulators are supported?",
    `Dedicated per-game detection supports ${emulatorCount} emulators: ${emulatorNames()}. Recognition depends on the game information the emulator exposes; uncertain matches can be reviewed. <a href="/playtime-tracker-for-emulators/">Emulator setup and limits</a>.`,
  ],
  [
    "Can PlayCounter take screenshots of my games?",
    "Yes. Set a key under <strong>Settings → While you play → Screenshots</strong>. PlayCounter saves a picture of the game window to your Pictures folder, without Steam or Game Bar, and shows it on the session it was taken in. A second key, <strong>Screenshot and mark up</strong>, opens the new picture right over your game: draw arrows, circles, numbers and stickers like “Check later” on it and add a caption. Both are saved in the picture file. Another key shows the game’s pictures over the game, newest first. With HDR on, PlayCounter converts the HDR picture itself, so bright highlights are kept instead of cut off. Games in exclusive fullscreen can come out black, so use borderless or windowed mode. You can also link pictures, video clips or a whole GeForce or OBS folder to a game; nothing gets copied.",
  ],
  [
    "Does it track recompiled games and PC ports?",
    'Yes. A recompiled game, decompilation or fan-made PC port runs as a normal Windows program, so PlayCounter tracks it like any other game. If yours isn’t recognized yet, match it with its game once in Discovered and it is tracked from then on. PlayCounter doesn’t include or link game files. <a href="/track-playtime-recompiled-games/">How to track recompiled games</a>.',
  ],
  [
    "Which languages is the app available in?",
    `The app is available in ${site.languages.length} languages: ${site.languages.join(", ")}. It starts in your Windows language when it is one of them; you can switch in <strong>Settings</strong>.`,
  ],
  [
    "What stays on my PC, and what goes online?",
    'Your recorded sessions and history stay on your PC. If you make an optional PlayCounter account, your library is also kept on our server, so your other PCs can show it. Game matching uses online identifier lookups, and the app sends a pseudonymous installation heartbeat. Imports look up game IDs; the optional Xbox, Epic, GOG, PlayStation, Nintendo and Battle.net sign-ins have their own data flows. Emulator matching can send game identifiers or titles. <a href="/datenschutz#en">Read the privacy policy</a>.',
  ],
  [
    "Is PlayCounter coming to Steam?",
    `Yes. The <a href="${site.steam}">Steam page</a> is up, so you can add PlayCounter to your wishlist. Until it is out there, download the Windows installer here.`,
  ],
  [
    "Is there a phone app?",
    "An iPhone app is on its way. It shows your library and history on your phone and the game running on your PC on your lock screen, and uses your PlayCounter account. Tracking your PC games still happens in the Windows app.",
  ],
  [
    "Does it work on macOS, Linux or consoles?",
    "Right now PlayCounter is for Windows. A Linux version is on its way; there is none for macOS. PlayCounter records games running on that PC. Xbox import can include account playtime reported for other devices. The PlayStation import adds your PS5 and PS4 playtime and, while PlayCounter runs, sees what you play on the console. The Nintendo import adds the playtime Nintendo recorded for your Switch games.",
  ],
];
