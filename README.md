<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/desktop/public/brand/playcounter-logo-on-dark.svg" />
  <img src="apps/desktop/public/brand/playcounter-logo-on-light.svg" alt="PlayCounter" width="380" />
</picture>

### Every session counts.

**A free game library and automatic playtime tracker for Windows and Linux.**<br />
Start your games the way you always do. See your hours across launchers, emulators, and standalone games in one place. No account required.

**[Windows installer](https://github.com/zntr1/PlayCounter/releases/latest/download/PlayCounter-Setup.exe)** &nbsp;·&nbsp;
**[Linux AppImage (beta)](https://github.com/zntr1/PlayCounter/releases/latest/download/PlayCounter.AppImage)**

[![Latest stable release](https://img.shields.io/github/v/release/zntr1/PlayCounter?label=latest)](https://github.com/zntr1/PlayCounter/releases/latest) &nbsp; [Release notes and checksums](https://github.com/zntr1/PlayCounter/releases/latest)

<img src="docs/screenshots/my-games.webp" alt="My Games with Elden Ring pinned above a shelf of game covers, playtime totals, and launcher filters" width="100%" />

[Website](https://playcounter.app/) · [Trailer](https://playcounter.app/#trailer) · [Guides](https://playcounter.app/guides/) · [Discord](https://discord.gg/t2nG3jaEEY) · [Issues](https://github.com/zntr1/PlayCounter/issues)

</div>

> **A note about the source code**<br />
> I now develop PlayCounter in a private repository. Downloads, updates, and bug reports stay here on GitHub. [Why I made this change](#why-i-moved-development-to-a-private-repository)

## Quick start

- On **Windows (x64)**, download [PlayCounter-Setup.exe](https://github.com/zntr1/PlayCounter/releases/latest/download/PlayCounter-Setup.exe), run the installer, and open PlayCounter.
- On **Linux (beta)**, download [PlayCounter.AppImage](https://github.com/zntr1/PlayCounter/releases/latest/download/PlayCounter.AppImage) to the folder where you want to keep it. Open the file's **Properties**, allow it to run as a program, then launch it. Requires an x86-64 PC with glibc 2.39 or newer. [Linux installation guide](https://playcounter.app/playcounter-on-linux/)

Leave PlayCounter running in the system tray and start a game as usual. Check **Now Playing** for the live timer, and **My History** for your session once you quit. No import needed. If the timer doesn't start, [check for the game in Discovered](https://playcounter.app/game-not-detected/).

Already installed? Check for updates in **Settings → About**.

<details>
<summary><strong>Explore the full feature list</strong></summary>

### Tracking and history

- Track recognized games across launchers, standalone installs, PC ports, and individual titles in supported emulators.
- Pause the timer manually, or let it pause automatically when you step away (on supported desktops). Set break reminders or show a live timer overlay while you play.
- Time console sessions manually, add missed sessions, adjust playtime totals, or split and combine sessions.
- Compare date ranges in **My History** to see your longest session, best streak, and most played games.
- Track time in other apps separately from your games.

### Library and imports

- Import games and available playtime from Steam, Xbox, Epic Games, GOG, PlayStation, Nintendo, and RecompLauncher, plus your Battle.net game list. Overlapping Steam and Xbox hours are counted only once.
- See live PS4 and PS5 sessions with **Live from PlayStation**, and import Switch playtime through your Nintendo Account.
- Add multiple games at once, organize them on shelves, set their status, and choose custom covers and banners.
- Browse older games by platform and era in **Memory lane**. Build a tier list and share it as an image or link.
- View story length estimates, achievements, PlayStation trophies, and playtime milestones.

### Playthroughs and media

- Track separate hours and notes for each playthrough. Add notes to individual sessions, or count deaths and bosses with a hotkey.
- Take screenshots, add captions, arrows, and stickers, and view them right on the session where you took them.
- Link screenshot and video clip folders to any game, including OBS recordings.

### Launching and controls

- Launch games directly from your library, pick between multiple launch options, or browse full screen with a controller.
- On Linux, install and update Epic Games and GOG titles, manage your download queue, and pick a Proton version per game.
- Customize keyboard shortcuts, switch between light and dark themes, or hide playtime while streaming.

### Storage and sync

- Keep your history stored locally, export backups anytime, or schedule automatic snapshots.
- Sign in with an optional PlayCounter account to sync your library and playtime across Windows and Linux PCs.

</details>

## Where did those hours go?

<p>
  <img src="docs/screenshots/now-playing.webp" alt="Now Playing showing a live Cyberpunk 2077 timer, a note, and separate totals for this playthrough and the whole game" width="49%" />
  <img src="docs/screenshots/my-history.webp" alt="My History showing 30 days of playtime, daily bars, the longest session, and the most played game" width="49%" />
</p>

- **While you play**, pause the timer, take a screenshot, or count deaths with a hotkey. Add a note so you remember where to go next.
- **When you come back**, continue the same playthrough or start a fresh run with its own hours and notes.
- **Look back** over a weekend or a whole year. See which games took up the most time, split a session at midnight, or add one you missed.

## Bring your old games along

Import games and available playtime from **Steam, Xbox, Epic Games, GOG, PlayStation, Nintendo**, and **RecompLauncher**. For Battle.net, PlayCounter imports your game list without playtime. You can also [add past hours manually](https://playcounter.app/adjust-total-playtime/).

<p>
  <img src="docs/screenshots/retroarch.webp" alt="RetroArch library with separate playtime for Chrono Trigger and a local match to review for Final Fantasy III" width="49%" />
  <img src="docs/screenshots/memory-lane.webp" alt="Memory lane showing a PlayStation 2 game in its case with Played, Not played, and Want to play choices" width="49%" />
</p>

- **Emulated games** get their own covers, hours, and sessions, even when you play them all in RetroArch. [See supported emulators and setup](https://playcounter.app/playtime-tracker-for-emulators/).
- **Memory lane** lets you flip through the games you grew up with. Pick a platform and era, then mark what you've played or still want to try.
- **My Games** keeps your shelves, achievements, and trophies in one place. Check how long a game takes to finish, or share a tier list with friends.

## Play from the couch

Open **Console mode** to browse your shelves, pick a game, and launch it with your controller.

<img src="docs/screenshots/console-mode.webp" alt="Console mode with Elden Ring selected, a row of recent games, and controller prompts for Play and Details" width="100%" />

## PlayCounter on Linux (beta)

Track native Linux games and Windows games running through Proton or Wine. Launch games from Steam, Heroic, or Lutris. You can also install and update Epic Games and GOG titles, and choose a Proton version for each game.

<img src="docs/screenshots/linux-home.webp" alt="Linux Home with a shortcut to resume Cyberpunk 2077 in Steam, a download in progress, and recently played games" width="100%" />

## Why I moved development to a private repository

For at least 15 years, I wanted to build something like PlayCounter. In May 2026, I finally sat down and did it. Since then, I've spent just about every spare minute on it, weekends and holidays included. I love working on PlayCounter, and I've poured my heart into it.

When I first put it on GitHub, hardly anyone knew me or the app. I was asking you to install something that checks which programs are running on your PC, so I wanted you to be able to look through the code and see for yourself what it does.

To me, the best part of open source is sharing what you've built and getting to work on it together. That's what I hoped would happen with PlayCounter. Over the past few months, though, I've seen people copy the whole project and try to sell it while still using the servers I pay for.

Honestly, that hurt. We're still a small community. I cover the server bills, Steam and iOS fees, and the AI tools I use for development. I'm still figuring out how much it'll cost to keep things running as we grow.

I want to be excited about sharing an update with you. Lately, though, I've been worrying about how quickly someone could take what I've built for us and put a price tag on it.

That's why I've decided to keep the code for new versions private. I understand if you're disappointed, especially if being open source was one of the reasons you trusted PlayCounter.

If you're wondering whether PlayCounter is safe to install, feel free to [join our Discord](https://discord.gg/t2nG3jaEEY) and ask the people who use it whether they trust it and why. I've also written a [guide on what PlayCounter sends online and how to verify your download](https://playcounter.app/is-playcounter-safe/).

I'm still here, working on PlayCounter just as before. It's free to use, you can track your games without an account, and you'll keep getting updates as usual. Thank you to everyone who's reported a bug, helped with a translation, or told me about a game PlayCounter missed.

### What happens to the public code?

The [source code for v1.10.0](https://github.com/zntr1/PlayCounter/tree/v1.10.0) and all previously published code remain available under the [MIT license](./LICENSE).

GitHub automatically generates "Source code" archives from this public repository. For releases after v1.10.0, those archives only contain older code and can't be used to build the app you download.

## Privacy and support

PlayCounter checks running processes to recognize games and saves your sessions locally on your PC. If you choose to sync with a PlayCounter account, your library is also stored on the server so you can use it across PCs.

Automatic matching can send executable filenames or emulator game identifiers to the matching service. PlayCounter also sends a pseudonymous installation ID at startup and roughly once an hour. These reports contain no game names or play history. [Read the privacy policy](https://playcounter.app/datenschutz#en).

If a game is missing, try the [detection guide](https://playcounter.app/game-not-detected/). For bugs, [open an issue](https://github.com/zntr1/PlayCounter/issues) with your PlayCounter version, operating system, and steps to reproduce the problem. Remove any private details from screenshots and logs before posting.
