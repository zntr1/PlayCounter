// Published website facts. Update only for a verified public release.
// Desktop development can be ahead of the installer advertised here.
export const site = {
  origin: "https://playcounter.app",
  name: "PlayCounter",
  version: "1.8.3",
  reviewed: "2026-09-24",
  // Optional, for the release named in `version`: its publish date and the
  // byte size of PlayCounter-Setup.exe, both from the GitHub release. When null,
  // the download line omits the size and the structured data omits the date.
  releaseDate: "2026-12-11",
  installerBytes: 11192680,
  download:
    "https://github.com/zntr1/PlayCounter/releases/latest/download/PlayCounter-Setup.exe",
  releases: "https://github.com/zntr1/PlayCounter/releases/latest",
  repository: "https://github.com/zntr1/PlayCounter",
  discord: "https://discord.gg/t2nG3jaEEY",
  description:
    "Free Windows app that tracks how long you play your PC games, from any launcher, disc or emulator. Import Steam, Xbox, Epic, GOG, PlayStation and Nintendo hours.",
  milestone: "1,800 active users.",
  // The milestone is the owner's own count of active users, December 2026.
  // It is not the presence endpoint's online installation count or a download count.
  steamStatus: "Coming soon to Steam",
  steam: "https://store.steampowered.com/app/5639480/",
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
  // App views and guide steps, captured from the 1.8.3 UI with an example
  // library. "window" images are full app windows with a 1000px variant; "crop"
  // images are 2x captures and width/height are their display size.
  screenshots: {
    library: {
      kind: "window",
      file: "playcounter-library-v1-8-3.webp",
      small: "playcounter-library-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter My Games in the dark theme: Elden Ring pinned as a banner above game covers, shelves and the launchers from Steam to Nintendo in the sidebar",
    },
    now: {
      kind: "window",
      file: "playcounter-now-playing-v1-8-3.webp",
      small: "playcounter-now-playing-v1-8-3-1000.webp",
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
      file: "playcounter-counters-v1-8-3.webp",
      small: "playcounter-counters-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "Elden Ring’s Counters tab in PlayCounter: Bosses and Deaths, 240 deaths this playthrough, 7.5 per hour played, a chart of the last 12 sessions and settings for the live timer and an own key",
    },
    history: {
      kind: "window",
      file: "playcounter-history-v1-8-3.webp",
      small: "playcounter-history-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter My History for November 2026: 187 hours played across 22 days, highlights such as the longest session and best streak, and a strip of the whole history to pick days from",
    },
    "game-achievements": {
      kind: "window",
      file: "playcounter-game-achievements-v1-8-3.webp",
      small: "playcounter-game-achievements-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "Rocket League’s achievements in PlayCounter: 30 of 88 unlocked from Epic Games, sorted by newest unlock, each with its unlock date, XP and share of players",
    },
    // The library in a browser at phone width (390x844, captured at 2x), from
    // the real page with an example library. Named by month, not by version.
    webLibrary: {
      kind: "crop",
      file: "playcounter-web-library-2026-11.webp",
      width: 390,
      height: 844,
      alt: "PlayCounter’s library in a phone browser: My Games with 14 games and 826 hours played, a search field, shelves, and game covers with their playtime",
    },
    howlongtobeat: {
      kind: "window",
      file: "playcounter-howlongtobeat-v1-8-3.webp",
      small: "playcounter-howlongtobeat-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "How long to beat for Cyberpunk 2077: Main story 26 hours, Main + extras 62 hours, Completionist 106 hours, a bar at 28 hours played and the values to add your time on HowLongToBeat",
    },
    playstation: {
      kind: "window",
      file: "playcounter-playstation-v1-8-3.webp",
      small: "playcounter-playstation-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter Now Playing with Ghost of Tsushima running on a PS5: a live session timer, the label Playing on PS5 and the total playtime",
    },
    achievements: {
      kind: "window",
      file: "playcounter-achievements-v1-8-3.webp",
      small: "playcounter-achievements-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter Achievements with milestone progress, the next unlocks and lifetime playtime trophies",
    },
    journal: {
      kind: "window",
      file: "playcounter-journal-v1-8-3.webp",
      small: "playcounter-journal-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter game journal for Cyberpunk 2077 with playthroughs, a game note and recorded sessions",
    },
    grid: {
      kind: "window",
      file: "playcounter-library-grid-v1-8-3.webp",
      small: "playcounter-library-grid-v1-8-3-1000.webp",
      width: 2000,
      height: 1334,
      alt: "PlayCounter My Games grid with shelves, Sort: Most played, status badges and games from Steam, Xbox and Battle.net with their total hours",
    },
    "memory-lane": {
      kind: "window",
      file: "playcounter-memory-lane-v1-8-3.webp",
      small: "playcounter-memory-lane-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "A Memory lane round in PlayCounter: PC games out by 2009, the best known first. The cover of Half-Life 2 between the buttons Not played and Played, next to a pile of three games added to My Games",
    },
    console: {
      kind: "window",
      file: "playcounter-console-mode-v1-8-3.webp",
      small: "playcounter-console-mode-v1-8-3-1000.webp",
      width: 2000,
      height: 1126,
      alt: "PlayCounter’s console mode in full screen: Elden Ring with a big cover, its playtime and the buttons Play and Details, shelves along the top and the next games below, with controller buttons shown",
    },
    dosbox: {
      kind: "window",
      file: "playcounter-dosbox-v1-8-3.webp",
      small: "playcounter-dosbox-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "PlayCounter DOSBox page with playtime across five linked DOS games, including The Ultimate DOOM and Wolfenstein 3D",
    },
    discovered: {
      kind: "window",
      file: "playcounter-discovered-v1-8-3.webp",
      small: "playcounter-discovered-v1-8-3-1000.webp",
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
      file: "guide-battlenet-now-playing-v1-8-3.webp",
      small: "guide-battlenet-now-playing-v1-8-3-1000.webp",
      width: 2000,
      height: 1250,
      alt: "World of Warcraft tracked in Now Playing with a running session timer, while the Battle.net source in the sidebar shows 0 imported games",
    },
    "wow-pick": {
      kind: "crop",
      file: "guide-wow-pick-v1-8-3.webp",
      width: 1170,
      height: 638,
      alt: "Now Playing asks: Which game is Wow.exe? World of Warcraft: Forever is highlighted next to World of Warcraft",
    },
    "battlenet-library": {
      kind: "window",
      file: "guide-battlenet-library-v1-8-3.webp",
      small: "guide-battlenet-library-v1-8-3-1000.webp",
      width: 2000,
      height: 1388,
      alt: "My Games with Battle.net selected in the sidebar and the Import from Battle.net button highlighted",
    },
    "battlenet-import": {
      kind: "crop",
      file: "guide-battlenet-import-v1-8-3.webp",
      width: 1170,
      height: 462,
      alt: "The Battle.net importer with the choices Your Battle.net account and Only installed games, and the button Sign in and find games highlighted",
    },
    "battlenet-notice": {
      kind: "crop",
      file: "guide-battlenet-notice-v1-8-3.webp",
      width: 552,
      height: 515,
      alt: "Notice: Battle.net does not provide historical playtime. After importing, right-click a game in My Games and choose Adjust total playtime.",
    },
    "battlenet-review": {
      kind: "crop",
      file: "guide-battlenet-review-v1-8-3.webp",
      width: 1162,
      height: 755,
      alt: "Three Battle.net games ready to import, with Diablo IV and World of Warcraft: Midnight checked and the button Import 2 games highlighted",
    },
    "adjust-menu": {
      kind: "crop",
      file: "guide-adjust-menu-v1-8-3.webp",
      width: 628,
      height: 517,
      alt: "Right-click menu of a game in My Games with Playtime open and Adjust total playtime highlighted",
    },
    "adjust-dialog": {
      kind: "crop",
      file: "guide-adjust-dialog-v1-8-3.webp",
      width: 488,
      height: 701,
      alt: "Adjust total playtime for World of Warcraft: Midnight, with 317 hours and 5 minutes entered as the new total",
    },
    "adjust-result": {
      kind: "crop",
      file: "guide-adjust-result-v1-8-3.webp",
      width: 305,
      height: 481,
      alt: "The World of Warcraft: Midnight card in My Games now showing 317h 5m in 18 sessions",
    },
    "log-session": {
      kind: "crop",
      file: "guide-log-session-v1-8-3.webp",
      width: 488,
      height: 796,
      alt: "Log a missed session with a session length of 2 hours 30 minutes and the date and time it ended",
    },
    "discovered-queue": {
      kind: "crop",
      file: "guide-discovered-queue-v1-8-3.webp",
      width: 814,
      height: 497,
      alt: "Discovered review card for LanternKeeper.exe, running right now, with Add & Share highlighted",
    },
    "discovered-share": {
      kind: "crop",
      file: "guide-discovered-share-v1-8-3.webp",
      width: 936,
      height: 717,
      alt: "Suggest community game with the search result Tiny Lantern Keeper selected and Add and share highlighted",
    },
    "discovered-custom": {
      kind: "crop",
      file: "guide-discovered-custom-v1-8-3.webp",
      width: 814,
      height: 596,
      alt: "Add as Custom with the name Tiny Lantern Keeper entered and Save highlighted",
    },
    "steam-import": {
      kind: "crop",
      file: "guide-steam-import-v1-8-3.webp",
      width: 1170,
      height: 462,
      alt: "Steam importer with a local Steam account selected and Find games highlighted",
    },
    "xbox-import": {
      kind: "crop",
      file: "guide-xbox-import-v1-8-3.webp",
      width: 1170,
      height: 519,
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
  emulators: [
    {
      id: "dosbox",
      name: "DOSBox",
      logo: "/brands/dosbox.png",
      systems: "DOS games",
      detail:
        "Recognize games running in supported DOSBox variants, including DOSBox-X and DOSBox Staging.",
    },
    {
      id: "dolphin",
      name: "Dolphin",
      logo: "/brands/dolphin.svg",
      systems: "GameCube & Wii",
      detail:
        "Track individual games when Dolphin provides a recognizable game identifier or window title.",
    },
    {
      id: "pcsx2",
      name: "PCSX2",
      logo: "/brands/pcsx2.png",
      systems: "PlayStation 2",
      detail:
        "Track individual PS2 games from the disc image PCSX2 has open or the file it was started with.",
    },
    {
      id: "mgba",
      name: "mGBA",
      logo: "/brands/mgba.png",
      systems: "Game Boy, Color & Advance",
      detail:
        "Track individual Game Boy and GBA games by the game name mGBA shows in its window title.",
    },
    {
      id: "cemu",
      name: "Cemu",
      logo: "/brands/cemu.png",
      systems: "Wii U",
      detail:
        "Track individual Wii U games by the title ID Cemu shows in its window title.",
    },
    {
      id: "rpcs3",
      name: "RPCS3",
      logo: "/brands/rpcs3.svg",
      systems: "PlayStation 3",
      detail:
        "Track individual PS3 games by the game serial RPCS3 shows in its game window title.",
    },
    {
      id: "ppsspp",
      name: "PPSSPP",
      logo: "/brands/ppsspp.png",
      systems: "PSP",
      detail:
        "Track individual PSP games by the disc ID and game name PPSSPP shows in its window title.",
    },
    {
      id: "duckstation",
      name: "DuckStation",
      logo: "/brands/duckstation.png",
      systems: "PlayStation",
      detail:
        "Track individual PS1 games from the disc image DuckStation has open or the file it was started with.",
    },
    {
      id: "ryujinx",
      name: "Ryujinx",
      logo: "/brands/ryujinx.png",
      systems: "Nintendo Switch",
      detail:
        "Track individual Switch games by the title ID Ryujinx shows in its window title.",
    },
    {
      id: "eden",
      name: "Eden",
      logo: "/brands/eden.png",
      systems: "Nintendo Switch",
      detail:
        "Track individual Switch games by the game name Eden shows in its window title.",
    },
    {
      id: "azahar",
      name: "Azahar",
      logo: "/brands/azahar.png",
      systems: "Nintendo 3DS",
      detail:
        "Track individual 3DS games by the game name Azahar shows in its window title.",
    },
    {
      id: "melonds",
      name: "melonDS",
      logo: "/brands/melonds.png",
      systems: "Nintendo DS",
      detail:
        "Track individual DS games by the ROM melonDS last loaded, while a game is running.",
    },
    {
      id: "xenia",
      name: "Xenia",
      logo: "/brands/xenia.png",
      systems: "Xbox 360",
      detail:
        "Track individual Xbox 360 games by the title ID Xenia shows in its window title.",
    },
    {
      id: "shadps4",
      name: "shadPS4",
      logo: "/brands/shadps4.png",
      systems: "PlayStation 4",
      detail:
        "Track individual PlayStation 4 games by the serial shadPS4 shows in its window title.",
    },
    {
      id: "bluestacks",
      name: "BlueStacks",
      logo: "/brands/bluestacks.png",
      systems: "Android",
      detail:
        "Track individual Android games by the app BlueStacks has in front, read from its own log.",
    },
    {
      id: "retroarch",
      name: "RetroArch",
      logo: "/brands/retroarch.svg",
      systems: "NES to PlayStation",
      detail:
        "Track individual games of every console RetroArch plays, by its loaded core and its history.",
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
    'Yes. Steam, Xbox, Epic, GOG, PlayStation and Nintendo imports bring in the playtime those services report. For Battle.net and every other launcher, set a game’s earlier total yourself with Adjust total playtime. Neither creates past sessions in your history. <a href="/adjust-total-playtime/">How to set a total</a>.',
  ],
  [
    "Which emulators are supported?",
    'Dedicated per-game detection supports DOSBox, Dolphin, PCSX2, mGBA, Cemu, RPCS3, PPSSPP, DuckStation, Ryujinx, Eden, Azahar, melonDS, Xenia, shadPS4, BlueStacks and RetroArch. Recognition depends on the game information the emulator exposes; uncertain matches can be reviewed. <a href="/playtime-tracker-for-emulators/">Emulator setup and limits</a>.',
  ],
  [
    "Can PlayCounter take screenshots of my games?",
    "Yes. Set a key under <strong>Settings → While you play → Screenshots</strong>. PlayCounter saves a picture of the game window to your Pictures folder, without Steam or Game Bar, and shows it on the session it was taken in. A second key, <strong>Screenshot and mark up</strong>, opens the new picture right over your game: draw arrows, circles, numbers and stickers like “Check later” on it and add a caption. Both are saved in the picture file. Another key shows the game’s pictures over the game, newest first. With HDR on, PlayCounter converts the HDR picture itself, so bright highlights are kept instead of cut off. Games in exclusive fullscreen can come out black, so use borderless or windowed mode.",
  ],
  [
    "Does it track PC ports and recompiled games like Ship of Harkinian?",
    'Yes. A PC port or recompilation runs as a normal Windows program, so PlayCounter tracks it like any other game. Ship of Harkinian counts as The Legend of Zelda: Ocarina of Time, 2 Ship 2 Harkinian as Majora’s Mask, and Zelda 64: Recompiled is recognized too. A port PlayCounter doesn’t know yet shows up in Discovered: match it with its game once and it is tracked from then on. <a href="/game-not-detected/">How to add a game</a>.',
  ],
  [
    "Which languages is the app available in?",
    `The app is available in ${site.languages.length} languages: ${site.languages.join(", ")}. It starts in your Windows language when it is one of them; you can switch in <strong>Settings</strong>.`,
  ],
  [
    "What stays on my PC, and what goes online?",
    'Your recorded sessions and history stay on your PC. If you make an optional PlayCounter account, your library is also kept on our server, so your other PCs and your browser can show it. Game matching uses online identifier lookups, and the app sends a pseudonymous installation heartbeat. Imports look up game IDs; the optional Xbox, Epic, GOG, PlayStation, Nintendo and Battle.net sign-ins have their own data flows. Emulator matching can send game identifiers or titles. <a href="/datenschutz#en">Read the privacy policy</a>.',
  ],
  [
    "Is PlayCounter coming to Steam?",
    `Yes. The <a href="${site.steam}">Steam page</a> is up, so you can add PlayCounter to your wishlist. Until it is out there, download the Windows installer here.`,
  ],
  [
    "Does it work on macOS, Linux or consoles?",
    "The public installer is for Windows. PlayCounter records games running on that PC. Xbox import can include account playtime reported for other devices. The PlayStation import adds your PS5 and PS4 playtime and, while PlayCounter runs, sees what you play on the console. The Nintendo import adds the playtime Nintendo recorded for your Switch games.",
  ],
];
