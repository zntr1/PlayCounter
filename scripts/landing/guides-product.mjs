import { emulatorCount, emulatorNames, site } from "./site.mjs";

export const productGuides = [
  {
    slug: "total-playtime-across-all-launchers",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "See your game playtime across launchers",
    description:
      "Build one PC game library with automatic tracking, Steam, Xbox, Epic, GOG, PlayStation and Nintendo imports, clear playtime totals and local session history in PlayCounter.",
    answer:
      "PlayCounter brings your tracked PC games, your Steam, Xbox, Epic, GOG, PlayStation and Nintendo playtime and your Battle.net games into My Games. Keep it running while you play, then use the library and history views to see your hours.",
    thumb: "library",
    sections: [
      {
        id: "library",
        title: "Start with one library",
        html: "<ol><li>Install PlayCounter and leave it running. Launch your games from their usual launcher or shortcut.</li><li>Open <strong>My Games</strong> to see recognized games with their covers and recorded hours.</li><li>Use the <strong>Steam</strong>, <strong>Xbox</strong>, <strong>Epic Games</strong>, <strong>GOG</strong>, <strong>PlayStation</strong>, <strong>Nintendo</strong> and <strong>Battle.net</strong> sources in the sidebar to import the games and previous playtime you want to include.</li><li>Review uncertain matches before importing. The <strong>All games</strong> tab brings the results together.</li></ol>",
        screenshot: "library",
      },
      {
        id: "imports",
        title: "Bring in earlier hours",
        html: '<p>Steam import reads the available library and playtime from a Steam account on this PC. Xbox import uses a Microsoft sign-in and the playtime that individual games report to Xbox. Epic import uses an Epic sign-in and the playtime Epic recorded. GOG import uses a GOG sign-in and the playtime GOG recorded. PlayStation and Nintendo imports use a sign-in and bring in the playtime Sony and Nintendo recorded for your console games. Battle.net import only adds your Battle.net games, without playtime, so you can skip it. These are optional imports; automatic PC tracking does not depend on them.</p><p>PlayCounter does not import historical hours from Battle.net, EA, Ubisoft or other launchers. Their recognized PC games are still tracked as you play, and you can <a href="/adjust-total-playtime/">set a game’s earlier total yourself</a>. An imported or adjusted total is a starting reference, not a reconstruction of past sessions.</p>',
      },
      {
        id: "totals",
        title: "How playtime totals work",
        html: '<p>Each launcher’s total counts once, and different launchers are added together: hours on Steam and hours on Xbox are separate play. At the import, PlayCounter compares that sum with the sessions it recorded and starts from the higher number. Every session you play after that is added on top.</p><div class="total-example" role="img" aria-label="Example: Steam 100 hours plus Xbox 70 hours makes 170 hours of launcher time. PlayCounter had tracked 20 hours. The game shows 170 hours."><div><span>Steam</span><strong>100 h</strong></div><div class="op">+</div><div><span>Xbox</span><strong>70 h</strong></div><div class="op">=</div><div><span>Launchers</span><strong>170 h</strong></div><div class="op">vs</div><div><span>PlayCounter</span><strong>20 h</strong></div><div class="op">→</div><div class="result"><span>Shown</span><strong>170 h</strong></div></div><p>For example, a game with 100 hours reported by Steam, 70 by Xbox and 20 recorded by PlayCounter before the import shows <strong>170 hours</strong>. Play 5 more hours, and it shows 175.</p><p>Run an import again to refresh the launcher totals; hours that PlayCounter already counted are not added twice. Games matched to the same game identity share a total; review unmatched or ambiguous entries so the correct titles are linked.</p><p>PlayStation is different: Sony’s total counts play on your PS5 or PS4, which never overlaps the sessions PlayCounter records on your PC, so it is added instead of compared. 10 hours on PS5 and 2 hours tracked on your PC show 12 hours, and Sony’s total refreshes by itself. Nintendo’s total for your Switch games is added the same way. <a href="/check-playtime-ps5/#history">PS5 playtime</a> · <a href="/check-playtime-nintendo-switch/#history">Switch playtime</a>.</p>',
      },
      {
        id: "history",
        title: "Browse your sessions and statistics",
        html: '<p><strong>My Games</strong> offers search, sorting, provider tabs and different library layouts. <strong>My History</strong> shows the sessions PlayCounter recorded, with playtime statistics. Imported historical hours belong in game totals; they are not invented session entries.</p><p>You can <a href="/adjust-total-playtime/">log a missed session or adjust a game’s total</a> when you have earlier time to include. Backups run automatically; export one in Settings before moving to another PC.</p>',
        screenshot: "history",
      },
    ],
    sources: [
      {
        label: "PlayCounter: playtime calculation",
        url: `${site.repository}/blob/main/packages/core/src/playtimeAdjustments.ts`,
      },
      {
        label: "PlayCounter: imported playtime totals",
        url: `${site.repository}/blob/main/packages/core/src/library/playtimeFloor.ts`,
      },
    ],
    related: ["check-playtime-on-steam", "check-playtime-xbox-game-pass"],
  },
  {
    slug: "adjust-total-playtime",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "Add hours you played before PlayCounter",
    description:
      "Set a game’s total playtime in PlayCounter when a launcher can’t import it, log a missed session, and undo a change. Step by step with screenshots.",
    answer:
      "Right-click the game in My Games, open Playtime and choose Adjust total playtime. Enter the game’s full total and select Save total. Your history stays unchanged, and new sessions are added on top.",
    thumb: "adjust-menu",
    glance: [
      ["Find the old total", "#find"],
      ["Set it in PlayCounter", "#adjust"],
      ["Or log one session", "#missed"],
    ],
    sections: [
      {
        id: "when",
        title: "When you need this",
        html: "<p>Steam, Xbox, Epic, GOG, PlayStation and Nintendo imports bring in playtime automatically. Most other launchers don’t share it, so PlayCounter starts from the sessions it records itself. Set the total yourself when:</p><ul><li>You played a game from Battle.net, EA, Ubisoft, Riot or itch.io before installing PlayCounter.</li><li>You know a total from somewhere else, like a game’s statistics screen or WoW’s <code>/played</code>.</li><li>A total is wrong and you want to correct it.</li></ul>",
      },
      {
        id: "find",
        title: "Find the total you want to enter",
        html: '<div class="table-wrap"><table><thead><tr><th>Where you played</th><th>Where the number is</th></tr></thead><tbody><tr><td><a href="/check-playtime-battle-net/">Battle.net</a></td><td>No launcher total. Use the game’s own statistics, such as <a href="/check-playtime-world-of-warcraft/">/played in WoW</a>.</td></tr><tr><td><a href="/check-playtime-ea-app/">EA app</a></td><td>Menu, then Settings, then My Playtime.</td></tr><tr><td><a href="/check-playtime-ubisoft-connect/">Ubisoft Connect</a></td><td>The game’s statistics, where available.</td></tr><tr><td><a href="/check-playtime-minecraft/">Minecraft Java</a></td><td>Esc, then Statistics, then Time Played, per world.</td></tr><tr><td>Steam, Xbox, Epic Games and GOG</td><td>Nothing to do: <a href="/check-playtime-on-steam/">the imports</a> bring the hours in. For <a href="/check-playtime-epic-games/#import">Epic</a> and <a href="/check-playtime-gog-galaxy/#import">GOG</a>, sign in during the import.</td></tr><tr><td>PlayStation and Nintendo Switch</td><td>Nothing to do: the <a href="/check-playtime-ps5/#import">PlayStation</a> and <a href="/check-playtime-nintendo-switch/#import">Nintendo</a> imports bring the hours in.</td></tr></tbody></table></div>',
      },
      {
        id: "adjust",
        title: "Set the total",
        steps: [
          {
            title:
              "Right-click the game, then Playtime → Adjust total playtime",
            html: "<p>In <strong>My Games</strong>, right-click the game’s cover. Open <strong>Playtime</strong> and choose <strong>Adjust total playtime</strong>.</p>",
            image: "adjust-menu",
          },
          {
            title: "Enter the full total, then Save total",
            html: "<p>Type the hours and minutes of the <em>complete</em> total, including time PlayCounter already recorded. The dialog shows the time from your sessions for reference.</p>",
            image: "adjust-dialog",
          },
          {
            title: "Check the new total",
            html: "<p>The game card shows the new total right away. Every session you play from now on is added to it.</p>",
            image: "adjust-result",
          },
        ],
        html: "<p>To undo, open the dialog again and choose <strong>Reset to recorded time</strong>. While the game is running, close it first: a total can’t be changed during an active session.</p>",
      },
      {
        id: "missed",
        title: "Or log one missed session",
        intro:
          "<p>If you know when you played, for example on another PC yesterday evening, log it as a session instead. Unlike a total adjustment, it appears in My History and counts for streaks and stats.</p>",
        steps: [
          {
            title: "Right-click the game, then Playtime → Log missed session",
            html: "<p>It sits right above <strong>Adjust total playtime</strong> in the same menu.</p>",
          },
          {
            title: "Enter the length and when it ended, then Log session",
            html: "<p>Choose a playthrough if you use them, then enter hours, minutes and the date and time the session ended.</p>",
            image: "log-session",
          },
        ],
      },
      {
        id: "imports",
        title: "How this works with Steam, Xbox, Epic and GOG hours",
        html: '<p>Imported Steam, Xbox, Epic and GOG hours are kept per launcher and added together, and new sessions count on top. A total you set for an imported game applies exactly as you entered it, also when it is lower than the imported hours. If you set a total before a game’s first import, the higher of the two numbers is kept, so the same hours are not counted twice. <a href="/total-playtime-across-all-launchers/#totals">Totals explained with an example</a>.</p>',
      },
    ],
    sources: [
      {
        label: "PlayCounter: playtime adjustments",
        url: `${site.repository}/blob/main/packages/core/src/playtimeAdjustments.ts`,
      },
      {
        label: "PlayCounter: imported playtime totals",
        url: `${site.repository}/blob/main/packages/core/src/library/playtimeFloor.ts`,
      },
    ],
    related: [
      "check-playtime-world-of-warcraft",
      "total-playtime-across-all-launchers",
    ],
  },
  {
    slug: "game-not-detected",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "Game not detected? Add it in Discovered",
    description:
      "What to do when PlayCounter doesn’t recognize a game: find it in Discovered, match it with the game database or add it as a custom game.",
    answer:
      "Keep the game running and open Discovered in PlayCounter. Choose Add & Share to match the file with the right game, or Add as Custom to name it yourself. PlayCounter tracks it from then on.",
    thumb: "discovered-queue",
    glance: [
      ["Open Discovered", "#discovered"],
      ["Add & Share", "#share"],
      ["Or add as custom", "#custom"],
    ],
    sections: [
      {
        id: "discovered",
        title: "Find the game in Discovered",
        steps: [
          {
            title: "Start the game, then open Discovered",
            html: "<p>Keep the game running. In PlayCounter, open <strong>Discovered</strong> in the sidebar. Files PlayCounter could not match wait under <strong>Needs review</strong>; a green dot means the file is running right now.</p>",
            image: "discovered",
          },
        ],
      },
      {
        id: "share",
        title: "Match it and share the match",
        steps: [
          {
            title: "Select Add & Share",
            html: "<p>Choose this when the game exists in the game database, even if it is small or new.</p>",
            image: "discovered-queue",
          },
          {
            title: "Search, pick the game, then Add and share",
            html: '<p>Search for the exact title, select the right result and choose <strong>Add and share</strong>. The game is added to My Games right away, and your match goes to the community for review so it can help other players too. <a href="/datenschutz#en">What is shared</a>.</p>',
            image: "discovered-share",
          },
        ],
      },
      {
        id: "custom",
        title: "Or add it as a custom game",
        steps: [
          {
            title: "Select Add as Custom, type a name and Save",
            html: "<p>Use this for mods, private builds, a version you want to keep apart from the original or anything you don’t want to share. The game joins My Games under the name you choose and stays on this PC.</p>",
            image: "discovered-custom",
          },
        ],
      },
      {
        id: "tips",
        title: "If the game still doesn’t show up",
        html: '<ul><li>Pick the game’s own file, not a launcher or updater that stays open.</li><li>Generic names like <code>game.exe</code> can belong to many games. PlayCounter asks once for each folder which game it is; in Discovered, the button then says <strong>Search &amp; Add</strong>. If yours isn’t offered and you search for it, the match can also go to review, so other players can pick it too. A custom game stays on your PC.</li><li>Just started the game? Select <strong>Scan</strong> at the top of Discovered.</li><li>A recompiled game or PC port? <a href="/track-playtime-recompiled-games/">These steps</a> cover what is different.</li><li>Browser and cloud-streamed games run inside another app and can’t be told apart automatically. Log those sessions yourself.</li><li>Not a game at all? Choose <strong>Ignore</strong> and it won’t be asked about again.</li></ul>',
      },
    ],
    sources: [
      {
        label: "PlayCounter desktop source and matching behavior",
        url: site.repository,
      },
    ],
    related: ["how-automatic-game-detection-works", "supported-games"],
  },
  {
    slug: "track-playtime-outside-steam",
    updated: "2026-12-12",
    category: "Using PlayCounter",
    title: "Track PC game playtime outside Steam",
    description:
      "Track games from Epic, GOG, itch.io and standalone Windows executables. Learn how automatic detection, local matches and session history work.",
    answer:
      "PlayCounter tracks recognized running games without needing Steam or a particular launcher. Leave it running and open a game normally, whether from another store, a desktop shortcut or its executable.",
    sections: [
      {
        id: "setup",
        title: "Record your next session",
        html: "<ol><li>Open PlayCounter and start your game as usual.</li><li>Check <strong>Now Playing</strong>. A recognized game appears with a running session timer.</li><li>Finish playing and close the game. The recorded session appears in <strong>My History</strong>, and the game stays in <strong>My Games</strong>.</li></ol><p>PlayCounter can stay in the tray while you play. You do not need to move your library or replace your launcher.</p>",
        screenshot: "now",
      },
      {
        id: "unknown",
        title: "If the game is not recognized",
        html: '<p>Open <strong>Discovered</strong> while the game is running. Review the process and choose the correct game, or add a local entry. Select the game process itself rather than a launcher that remains open between sessions. <a href="/game-not-detected/">Step-by-step guide</a>.</p><p>Some games share an executable name with other games or software. PlayCounter may ask you to pick a match. Your choice is saved on your PC. If you search for a game that wasn’t offered, the match can also go to review, so other players can pick it too; it does not become an automatic match for everyone else.</p>',
      },
      {
        id: "previous-time",
        title: "Include previous playtime",
        html: '<p>Steam, Xbox, Epic Games, GOG, PlayStation and Nintendo have dedicated importers for available earlier hours, and Battle.net games can be imported without hours. For other sources, PlayCounter records sessions from when you start using it. <a href="/adjust-total-playtime/">Add older time yourself</a> with a missed session or a total adjustment.</p><p>A local session measures how long the game process runs. Menus and idle time can be included; it is not a count of active inputs or completed matches.</p>',
      },
    ],
    sources: [
      { label: "PlayCounter desktop source and setup", url: site.repository },
    ],
    thumb: "now",
    related: ["check-playtime-itch-io", "game-not-detected"],
  },
  {
    slug: "playtime-tracker-for-emulators",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "Track emulator game playtime with PlayCounter",
    description:
      `Track individual games in ${emulatorCount} emulators on Windows, such as Dolphin, PCSX2, RPCS3, Project64, Snes9x, Ryujinx and RetroArch. See setup steps and how to review uncertain matches.`,
    answer:
      `PlayCounter has dedicated per-game detection for ${emulatorCount} emulators on Windows: ${emulatorNames()}. When the emulator exposes recognizable game information, PlayCounter records the game itself with its own cover, total and sessions.`,
    thumb: "dosbox",
    sections: [
      {
        id: "supported",
        title: "Supported emulators",
        html: '<div class="table-wrap"><table><thead><tr><th>Emulator</th><th>Games</th><th>Detection</th></tr></thead><tbody><tr><td>DOSBox</td><td>DOS</td><td>Supported DOSBox variants, including DOSBox-X and DOSBox Staging; game information comes from the running emulator.</td></tr><tr><td>Dolphin</td><td>GameCube and Wii</td><td>Game identifiers or recognizable window titles exposed by Dolphin.</td></tr><tr><td>PCSX2</td><td>PlayStation 2</td><td>The disc image PCSX2 has open or was started with, including the game serial in its file name.</td></tr><tr><td>mGBA</td><td>Game Boy, Game Boy Color and Game Boy Advance</td><td>The game name mGBA shows in its window title. Keep mGBA’s <strong>Dynamically update window title</strong> setting on, as it is by default.</td></tr><tr><td>Cemu</td><td>Wii U</td><td>The title ID and game name Cemu shows in its window title while a game runs.</td></tr><tr><td>RPCS3</td><td>PlayStation 3</td><td>The game serial and name RPCS3 shows in its game window title. A custom <strong>Window Title Format</strong> without the serial cannot be read.</td></tr><tr><td>PPSSPP</td><td>PSP</td><td>The disc ID and game name PPSSPP shows in its window title.</td></tr><tr><td>DuckStation</td><td>PlayStation</td><td>The disc image DuckStation has open or the file it was started with.</td></tr><tr><td>Ryujinx</td><td>Nintendo Switch</td><td>The title ID and game name Ryujinx shows in its window title.</td></tr><tr><td>Eden</td><td>Nintendo Switch</td><td>The game name Eden shows in its window title.</td></tr><tr><td>Azahar</td><td>Nintendo 3DS</td><td>The game name Azahar shows in its window title.</td></tr><tr><td>melonDS</td><td>Nintendo DS</td><td>The ROM at the top of melonDS’s recent list, read from <code>melonDS.toml</code> next to <code>melonDS.exe</code> while a game runs. A paused game counts as stopped.</td></tr><tr><td>Xenia</td><td>Xbox 360</td><td>The title ID and game name Xenia (or Xenia Canary) shows in its window title.</td></tr><tr><td>shadPS4</td><td>PlayStation 4</td><td>The game’s serial and name shadPS4 shows in its game window’s title.</td></tr><tr><td>BlueStacks</td><td>Android</td><td>The app BlueStacks has in front, read from its own log. The home screen, the Play Store and apps that are not games don’t count as a game.</td></tr><tr><td>Project64</td><td>Nintendo 64</td><td>The game name Project64 shows in its window title. Keep Project64’s ROM browser enabled, so PlayCounter can tell when you stop the game.</td></tr><tr><td>Snes9x</td><td>SNES</td><td>The ROM name the Windows version of Snes9x shows in its title bar.</td></tr><tr><td>Mesen</td><td>NES, SNES, Game Boy, Game Boy Advance, PC Engine, Master System and more</td><td>The ROM’s file name, shown in Mesen’s window title. Give different games different file names, even on different systems.</td></tr><tr><td>yuzu and suyu</td><td>Nintendo Switch</td><td>The game name yuzu or suyu shows in its window title.</td></tr><tr><td>Vita3K</td><td>PlayStation Vita</td><td>The game name and title ID Vita3K shows in its window title. Install the game in Vita3K first.</td></tr><tr><td>xemu</td><td>Xbox</td><td>The one disc image (ISO or XISO) xemu has mounted, until you eject it or close xemu. Games installed only on the virtual hard drive are not detected.</td></tr><tr><td>Flycast</td><td>Dreamcast</td><td>The disc image Flycast has open or the file it was started with. If only the window title is there, PlayCounter asks you.</td></tr><tr><td>RetroArch</td><td>All consoles of its cores, such as NES, SNES, Mega Drive, Game Boy and PlayStation</td><td>The loaded core tells the console, and the newest entry in RetroArch’s history the game. If the history is off, turn it on in RetroArch under Settings &gt; Playlists &gt; History. A game in a <code>.7z</code> archive may need your choice.</td></tr></tbody></table></div><p>This is the current dedicated per-game support list. Other emulator processes can be assigned a local entry, but that alone does not identify each game inside them.</p>',
      },
      {
        id: "setup",
        title: "Start tracking an emulated game",
        html: "<ol><li>Open PlayCounter and keep emulator detection enabled in <strong>Settings</strong>.</li><li>Launch a game in one of the supported emulators normally.</li><li>Check the emulator’s page, which appears in the PlayCounter sidebar under <strong>Library</strong>. Recognized content is matched to its game; review any choice the app asks you to confirm.</li><li>Play and close the game as usual. Its recorded time is available in your library and history.</li></ol><p>You can also drop a game file onto the emulator’s page in PlayCounter to start it.</p><p>For DOS games bundled with their own DOSBox copy, launch the game through its normal shortcut. The emulator does not need to have been installed separately.</p>",
      },
      {
        id: "matches",
        title: "Review uncertain matches",
        html: "<p>Detection depends on what the emulator exposes. An empty window title, generic executable or missing game identifier may require a local choice. Use the detected content on the emulator’s page to pick the correct game instead of assigning every game to the emulator executable.</p><p>Support for these emulators does not imply support for every emulator or every game configuration. Check <strong>Now Playing</strong> on your first session to confirm the title being recorded.</p>",
        screenshot: "dosbox",
      },
      {
        id: "data",
        title: "What gets recorded",
        html: '<p>PlayCounter records new local sessions while it is running. It does not import old hours from emulator save files or infer time from save states.</p><p>Emulator detection reads local process details such as command lines, window titles and the game file the emulator has open; for BlueStacks, it reads BlueStacks’ own log and app list, and for RetroArch, its settings, its newest history entry and the file list of a zipped game. Matching may send extracted game identifiers, filenames or titles to the API. Recorded sessions stay on the PC. <a href="/datenschutz#en">Privacy details</a>.</p>',
      },
    ],
    sources: [
      {
        label: "PlayCounter: supported emulator adapters",
        url: `${site.repository}/blob/main/packages/core/src/emulators/registry.ts`,
      },
      {
        label: "PlayCounter: emulator process detection",
        url: `${site.repository}/blob/main/apps/desktop/src-tauri/src/process/emulator.rs`,
      },
    ],
    related: [
      "same-game-console-emulator-pc-port",
      "how-automatic-game-detection-works",
    ],
  },
  {
    slug: "track-playtime-recompiled-games",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "Track playtime in recompiled games",
    description:
      "Recompiled games and fan-made PC ports have no launcher that counts your hours. Track them with PlayCounter: match the .exe once, then play. With screenshots.",
    answer:
      "Start the recompiled game while PlayCounter runs. If it is recognized, its timer starts by itself. If not, open Discovered, choose Add & Share and pick the game. From then on, every session is recorded.",
    thumb: "recompiled",
    glance: [
      ["Start the game", "#start"],
      ["Match it once", "#start"],
      ["Every session counts", "#names"],
    ],
    sections: [
      {
        id: "what",
        title: "Why recompiled games don’t show your hours",
        html: "<p>A recompiled game is a console game whose program code was translated so that it runs directly on a PC, without an emulator. Decompilations and other fan-made PC ports end up the same way: as a normal Windows program with its own <code>.exe</code>.</p><p>You usually start them from a folder, so there is no store or launcher that counts the time. PlayCounter only needs the running program: it tracks a recompiled game the same way as any other PC game.</p>",
      },
      {
        id: "start",
        title: "Match the game once",
        steps: [
          {
            title: "Start the game, then open Discovered",
            html: "<p>Keep the game running. If <strong>Now Playing</strong> already shows it, you are done. Otherwise open <strong>Discovered</strong> in the sidebar, find the game’s <code>.exe</code> and select <strong>Add &amp; Share</strong>.</p>",
            image: "recomp-queue",
          },
          {
            title: "Pick the game, then Add and share",
            html: "<p>Search for the original game. Some recompiled versions also have an entry of their own; pick the one you want your hours on. Your match goes to community review, so it can help other players too.</p>",
            image: "recomp-share",
          },
          {
            title: "Play",
            html: "<p><strong>Now Playing</strong> shows the live session. When you close the game, the session is in <strong>My History</strong> and the total in <strong>My Games</strong>.</p>",
            image: "recompiled",
          },
        ],
      },
      {
        id: "apart",
        title: "Keep it apart from the original",
        html: '<p>If you don’t want the recompiled version to share a total with the original, select <strong>Add as Custom</strong> instead and type a name of your own. That game stays on your PC and is not shared. If you do want one number for all versions, see <a href="/same-game-console-emulator-pc-port/">one total for console, emulator and PC port</a>.</p>',
      },
      {
        id: "names",
        title: "Updates, launchers and shared file names",
        html: '<ul><li><strong>New version, same file name:</strong> nothing to do. If an update renames the <code>.exe</code>, match the new name once.</li><li><strong>A separate launcher or mod manager:</strong> match the game’s own file, not the launcher. A launcher that stays open would keep counting.</li><li><strong>A name like <code>game.exe</code>:</strong> many games use it, so PlayCounter remembers it for that folder only. Keep each game in its own folder.</li><li><strong>Hours from before:</strong> <a href="/adjust-total-playtime/">set the total yourself</a>, and new sessions count on top.</li></ul>',
      },
      {
        id: "files",
        title: "What PlayCounter does not do",
        html: "<p>PlayCounter counts time. It does not contain, download or link games, ROMs or recompiled versions, and it does not change game files. Many of these projects need files from your own copy of the game; check the project’s own instructions. PlayCounter is not connected to these projects or to the makers of the original games.</p>",
      },
    ],
    sources: [
      {
        label: "Wikipedia: how static recompilation works",
        url: "https://en.wikipedia.org/wiki/Binary_recompiler",
      },
      {
        label: "PlayCounter desktop source and matching behavior",
        url: site.repository,
      },
    ],
    related: ["same-game-console-emulator-pc-port", "game-not-detected"],
  },
  {
    slug: "same-game-console-emulator-pc-port",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "One total for console, emulator and PC port",
    description:
      "Played the same game on a console, in an emulator and as a recompiled PC port? See how PlayCounter puts those hours into one total, or keeps them apart.",
    answer:
      "Match every version with the same game. PlayCounter keeps one total per game, so sessions in an emulator and in a PC port add up. PlayStation and Nintendo hours from an import are added on top.",
    thumb: "dosbox",
    sections: [
      {
        id: "how",
        title: "How the hours come together",
        html: '<div class="total-example" role="img" aria-label="Example: 12 hours in an emulator plus 8 hours in the PC port plus 20 hours on the console makes 40 hours."><div><span>Emulator</span><strong>12 h</strong></div><div class="op">+</div><div><span>PC port</span><strong>8 h</strong></div><div class="op">+</div><div><span>Console</span><strong>20 h</strong></div><div class="op">→</div><div class="result"><span>Shown</span><strong>40 h</strong></div></div><p>PlayCounter counts by game, not by file. An emulator session and a session of the recompiled version belong together when both are matched with the same entry in the game database.</p>',
      },
      {
        id: "setup",
        title: "Set it up",
        html: '<ol><li><strong>Emulator:</strong> start the game in a <a href="/playtime-tracker-for-emulators/">supported emulator</a>. Check on the emulator’s page that it is matched with the right game.</li><li><strong>PC port or recompiled version:</strong> start it, and in <strong>Discovered</strong> pick the same game. <a href="/track-playtime-recompiled-games/">Step by step</a>.</li><li><strong>PlayStation and Nintendo Switch:</strong> the <a href="/check-playtime-ps5/#import">PlayStation</a> and <a href="/check-playtime-nintendo-switch/#import">Nintendo</a> imports bring in the hours Sony and Nintendo recorded.</li><li><strong>Older consoles:</strong> they have no hours to import. <a href="/adjust-total-playtime/">Set the total yourself</a>, or log single sessions.</li></ol>',
      },
      {
        id: "split",
        title: "If you see two games instead of one",
        html: "<p>A remake, a collection or a recompiled version can have its own entry in the game database. Hours on different entries stay apart. To bring them together, match both with the same entry.</p><p>To keep them apart on purpose, use different entries, or add one of them as a custom game. For two runs of the same game, use playthroughs: each has its own playtime, and the game keeps its one total.</p>",
        screenshot: "playthroughs",
      },
    ],
    sources: [
      {
        label: "PlayCounter: how games are told apart",
        url: `${site.repository}/blob/main/packages/core/src/gameIdentity.ts`,
      },
      {
        label: "PlayCounter: playtime calculation",
        url: `${site.repository}/blob/main/packages/core/src/playtimeAdjustments.ts`,
      },
    ],
    related: [
      "track-playtime-recompiled-games",
      "playtime-tracker-for-emulators",
    ],
  },
  {
    slug: "how-automatic-game-detection-works",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "How PlayCounter detects games automatically",
    description:
      "See how PlayCounter matches running Windows games, records sessions, handles unknown executables and keeps game choices under your control.",
    answer:
      "PlayCounter periodically checks running processes and matches recognized game identifiers. When a game starts, its timer begins; when it closes, the session is saved locally. The launcher you used does not decide whether it can be tracked.",
    sections: [
      {
        id: "matching",
        title: "From a running process to a game",
        html: `<p>On Windows, normal game matching uses the executable filename, such as <code>Hades2.exe</code>. PlayCounter uses cached matches and online lookups to find the game name and artwork. It does not upload the full Windows executable path for that lookup.</p><p>Recognition covers games launched through stores, launchers and direct shortcuts. Dedicated adapters for ${emulatorCount} emulators also look for the game running inside the emulator.</p>`,
      },
      {
        id: "review",
        title: "You choose when a match is unclear",
        html: '<p>A filename is not always unique. If several games are plausible, PlayCounter presents a choice. Review it and select the correct title. Your choice applies to your PC only. If you search for a game that wasn’t offered, the match can also go to community review, so other players can pick it too.</p><p>For an unknown process, open <strong>Discovered</strong> to create a local entry or submit a suggested match for community review. You can also exclude a process from tracking. <a href="/game-not-detected/">How to add a game</a>.</p>',
      },
      {
        id: "sessions",
        title: "What a session measures",
        html: "<p>A session records the time a matched game process is running. Menus, background windows and idle time can count. PlayCounter does not inspect your inputs to decide whether you are actively playing. Stepping away? Pause the session on Now Playing or with a hotkey, and the time you are away doesn’t count.</p><p>Leave the app running, including in the tray, to record sessions. Previously recognized games can use local matches when the matching service is unavailable; new lookups need a connection.</p>",
        screenshot: "now",
      },
      {
        id: "privacy",
        title: "Local history, online matching",
        html: '<p>Your recorded sessions, history and settings are stored on your PC. Online features include game matching, metadata, updates and a pseudonymous installation heartbeat. Optional imports and submissions have their own data flows.</p><p>Saved launch paths are a separate local convenience controlled in Settings. See the <a href="/datenschutz#en">privacy policy</a> for matching, emulator and importer details.</p>',
      },
    ],
    sources: [{ label: "PlayCounter desktop source", url: site.repository }],
    related: ["supported-games", "playtime-tracker-for-emulators"],
  },
  {
    slug: "supported-games",
    updated: "2026-12-26",
    category: "Using PlayCounter",
    title: "Which games does PlayCounter support?",
    description:
      `Understand PlayCounter game detection across Windows launchers, recompiled games and PC ports, launcher and console imports, ${emulatorCount} emulators, and local matches for unknown games.`,
    answer:
      "PlayCounter detects games from their running processes on Windows. There is no required launcher: recognized games from Steam, Epic, Xbox, GOG, EA, Ubisoft, Battle.net and standalone installations can all appear in one library.",
    sections: [
      {
        id: "pc-games",
        title: "PC games across your launchers",
        html: '<p>Launch a game the way you normally do and check <strong>Now Playing</strong>. When PlayCounter recognizes it, tracking starts automatically. Recognition depends on the game executable and the available match, rather than store ownership.</p><p>This is not a promise that every executable already has a match. <a href="/game-not-detected/">Unknown games can be added in Discovered</a>, and ambiguous filenames may need your confirmation. Games streamed to a browser or remote client are not individually identified from the remote game process.</p>',
      },
      {
        id: "importers",
        title:
          "Imports: Steam, Xbox, Epic, GOG, PlayStation, Nintendo and Battle.net",
        html: '<p>Dedicated importers support <strong>Steam</strong>, <strong>Xbox, including available Game Pass history</strong>, <strong>Epic Games</strong> and <strong>GOG</strong> with playtime, <strong>PlayStation</strong> and <strong>Nintendo</strong> with the playtime of your <a href="/check-playtime-ps5/">PS5 and PS4</a> and <a href="/check-playtime-nintendo-switch/">Switch</a> games, and <strong>Battle.net</strong> for your game list without playtime. The Battle.net import is optional, since its games are tracked without it. Steam reads local account data; Xbox uses a Microsoft sign-in; Epic uses an Epic sign-in for playtime or scans installed games without one; GOG does the same with a GOG sign-in; Battle.net scans this PC or uses an optional sign-in. Each lets you review the games before importing.</p><p>Other launchers do not need an importer for new automatic tracking. Importing brings in available earlier totals and does not recreate past sessions. <a href="/adjust-total-playtime/">Set earlier hours yourself</a> where no playtime import exists.</p>',
      },
      {
        id: "ports",
        title: "Recompiled games and PC ports",
        html: '<p>Recompiled console games and fan-made PC ports run as normal Windows programs, without an emulator. PlayCounter tracks them like any other game: start the port and its timer runs.</p><p>Some are recognized right away. One that PlayCounter doesn’t know yet waits in <strong>Discovered</strong>: match it with its game once, and it is tracked from then on. <a href="/track-playtime-recompiled-games/">How to track recompiled games</a>.</p>',
      },
      {
        id: "emulators",
        title: `Emulated games: ${emulatorCount} supported emulators`,
        html: `<p>${emulatorNames()} have dedicated adapters for identifying the game inside the emulator. A recognizable identifier, file or title is needed, and some matches require your review. <a href="/playtime-tracker-for-emulators/">See the emulator guide</a>.</p>`,
      },
      {
        id: "guides",
        title: "Setup for a particular game",
        html: '<p>Some games benefit from a more specific setup: <a href="/check-playtime-minecraft/">Minecraft and shared Java processes</a>, <a href="/check-playtime-roblox/">Roblox client time</a>, and <a href="/check-playtime-riot-games/">Riot game and launcher processes</a>. The <a href="/guides/">guide library</a> includes native playtime instructions and PlayCounter setup for individual launchers.</p>',
      },
    ],
    sources: [
      {
        label: "PlayCounter desktop source and matching behavior",
        url: site.repository,
      },
    ],
    related: [
      "how-automatic-game-detection-works",
      "track-playtime-outside-steam",
    ],
  },
  {
    slug: "is-playcounter-safe",
    updated: "2026-12-12",
    category: "Using PlayCounter",
    title: "PlayCounter downloads, source code and privacy",
    description:
      "Find the official PlayCounter download, inspect the desktop source and understand Windows security warnings, local history and online data use.",
    answer:
      "Download PlayCounter from the official zntr1/PlayCounter GitHub releases. The desktop client is open source under the MIT license, and recorded sessions stay on your PC. The app also uses online services for matching, updates and installation presence.",
    sections: [
      {
        id: "download",
        title: "Check your download",
        html: `<p>Use the <a href="${site.releases}">official release page</a> for the Windows installer, release notes and the verification information attached to that release. Avoid repackaged installers from unrelated download sites.</p><p>A checksum can confirm that a downloaded file matches the published file. A signature identifies the publisher; it does not guarantee that software is harmless. Security scan results are additional evidence at a particular point in time.</p>`,
      },
      {
        id: "windows",
        title: "If Windows shows a warning",
        html: "<p>Microsoft Defender SmartScreen considers download and publisher reputation as well as security signals. An unfamiliar app may trigger a warning, but a warning should not automatically be dismissed as a popularity issue.</p><p>Check the download source and file details, read the warning, and inspect the release verification information. If Windows or another security product reports a specific threat, stop and investigate before running it. This page is not an instruction to disable protection.</p>",
      },
      {
        id: "source",
        title: "What is open source?",
        html: `<p>The <a href="${site.repository}">public desktop repository</a> includes the app, process scanner and shared data contracts. The current production API, database migrations and deployment code are maintained privately. The <a href="${site.repository}/blob/main/BACKEND.md">repository boundary</a> explains that split.</p><p>Open source gives you code to inspect. It is not a substitute for checking the installer you download.</p>`,
      },
      {
        id: "data",
        title: "What the app sends online",
        html: '<p>PlayCounter keeps recorded sessions and history locally. If you make an optional PlayCounter account, your library is also stored on our server, so your other PCs can show it; the <a href="/datenschutz#account-en">privacy policy</a> lists what that includes. Normal Windows matching sends executable filenames rather than full paths. Emulator matching can send extracted content identifiers or titles. The app automatically sends a pseudonymous installation ID at startup and roughly hourly, including while in the tray; these presence reports do not contain game names or history.</p><p>Steam import reads local files and resolves game IDs online. Optional Xbox import temporarily processes Microsoft authorization and Xbox account game data through the API. Epic import reads installed games on this PC; its optional sign-in runs in a private window and reads your Epic library and playtime. GOG import reads installed games on this PC; its optional sign-in runs in a private window and reads your GOG library and playtime. PlayStation and Nintendo imports sign in directly with Sony or Nintendo and read your games and playtime from there, for PlayStation also your trophies and the game running on the console. Battle.net import reads installed games on this PC; its optional sign-in runs in a window whose browser profile only Battle.net uses, and only the game list leaves it. On Windows, PlayCounter keeps these sign-ins and the Xbox one on your PC, encrypted for your Windows account, until you sign out on the Launcher accounts page. Feedback and match submissions are sent when you choose those actions. The <a href="/datenschutz#en">privacy policy</a> covers these flows and retention.</p>',
      },
    ],
    sources: [
      {
        label: "Microsoft: SmartScreen reputation and app distribution",
        url: "https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation",
      },
      {
        label: "Microsoft: Defender SmartScreen security checks",
        url: "https://learn.microsoft.com/en-us/deployedge/microsoft-edge-security-smartscreen",
      },
    ],
    related: [
      "how-automatic-game-detection-works",
      "total-playtime-across-all-launchers",
    ],
  },
];
