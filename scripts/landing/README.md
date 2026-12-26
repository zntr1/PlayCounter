# Landing page maintenance

The public site is committed static HTML in `landing/`. Its source is here so
navigation, metadata, download facts and support lists stay consistent across
pages. No runtime framework, third-party scripts, analytics or external fonts
are required. Headings use the self-hosted Bricolage Grotesque file in `fonts/`.
The small local script adds the mobile menu, the homepage's "Current session"
timer, the WoW `/played` calculator and the one-time logo animation; every page
works without it.

```sh
corepack pnpm landing:build
corepack pnpm landing:check
corepack pnpm landing:preview
```

Preview uses `http://127.0.0.1:4180`. Set `PLAYCOUNTER_LANDING_PORT` to change it.
It models configured redirects and headers, but does not replace verification
on Azure Static Web Apps.

Azure rejects separate route rules for `/path` and `/path/` as duplicates.
Keep one rule per normalized path; `trailingSlash: "auto"` handles canonical
file and directory URLs. `landing:check` rejects trailing-slash duplicates
before the deployment action runs.

- `site.mjs`: verified public release, download, support lists and homepage FAQ.
  Development package versions can be ahead of a public release. Update the
  website facts after checking the published installer, size and release date.
- `guides-*.mjs`: distinct tasks, instructions, relevant sources and related links.
  Keep a page only when it provides useful instructions beyond the product pitch.
  Do not add comparison pages, gaming-motivation essays or speculative statistics.
- `build.mjs`: shared HTML and structured data, homepage, guide index, sitemap,
  `llms.txt`, robots and Azure route configuration. `llms.txt` is a factual summary,
  not a promised search or AI-ranking mechanism. Do not add fabricated ratings,
  testimonials or obsolete FAQ rich-result markup.
- `styles.css` and `site.js`: the site presentation. The renderer includes a
  content hash in their URLs so new markup receives the current assets.
- `legal/`: retained bilingual policy and legal text. Keep factual data-flow
  disclosures aligned with the desktop and backend; copy edits are not a legal
  clearance. The September update adds Steam and emulator disclosures; the 1.2.0
  update adds the Battle.net import, PCSX2 and the self-hosted heading font;
  the next one adds the Epic Games import and mGBA; the one after adds Cemu,
  RPCS3, PPSSPP, DuckStation, Ryujinx and Eden; the next adds Azahar, melonDS
  (which also reads its recent-games list from `melonDS.toml`) and Xenia; the
  next adds the GOG import; the next adds the PlayStation import, its live
  console status and the PS5 playtime guide; the next adds BlueStacks (which
  reads its `Player.log` and the instance's `AppCache.json`); the next adds the
  Nintendo import and the Switch playtime guide; the next adds shadPS4; the next
  adds RetroArch (which reads `retroarch.cfg`, the newest entry of
  `content_history.lpl`, the loaded core and a zipped game's file list); the
  next adds yuzu, suyu, Project64, Snes9x, Mesen, Vita3K, xemu and Flycast.

`site.reviewed` is the explicit date of the full September 2026 content review;
it is not the build date. Do not bump it on every build or ordinary release.
A guide that changed after that review carries its own `updated` date in its
`guides-*.mjs` entry; its Updated line, its structured data and the sitemap use
it. Set it only when the guide's content changed: don't assign fresh dates to
unchanged guides.

The milestone under the hero is the owner's own count of active users, from
December 2026. It is not a count of online installations or installer downloads.
Update it only with a new confirmed milestone.

The emulators are one list, `site.emulatorGroups`: the homepage, the FAQ, the
guides, `llms.txt` and every "24 emulators" read it. A new emulator needs an
entry there, its logo in `landing/brands/`, a row in the emulator guide's table
and its disclosure in the privacy policy.

The recompiled-games guides name no games, projects or downloads on purpose. The
game in their pictures, Tiny Lantern Keeper, is made up.

Screenshots in `landing/images/` (`*-v1-10-0`) show the real 1.10.0 React interface
with an example library, labeled on the page. App windows ship as 2000px WebP
with a `-1000` variant; guide steps are 2x crops with the control to click ringed
in amber, and `site.mjs` holds their display size. They were captured from the
Vite dev server with a seeded store and stubbed native calls, so no real account,
process or path appears. Future captures should do the same with the current
public UI. Change the filenames when replacing them: versioned images are cached
for a year. Game art comes from the existing landing covers and Steam's public
store CDN; the launcher and emulator marks come from the repository's `assets/`.
The older `*-v1-1-16` files stay because the repository README still uses them.
My History, game achievements, How long to beat, PlayStation in Now Playing,
Now Playing with counters, the Counters, Media and Playthroughs tabs, the Tier
list, the profile, Memory lane and Console mode come from the What's new fixture
in `docs/whats-new/capture.cjs`; Cyberpunk 2077's time-to-beat numbers in them
are samples, not IGDB's. The older versioned files (`*-v1-2-0`, `*-v1-6-0`,
`*-v1-7-0`, `*-v1-8-3`) are no longer used by the site, except `playcounter-social-v1-2-0`.

The library in a browser (`/me/`) is online, but the site does not link to it or
mention it until it is ready: the header's Sign in button, the phone picture and
the texts about it were taken out for 1.10.0. The page is built from
`apps/desktop` into `landing/me` by `pnpm web:build` (the deploy workflow runs it
after the checks), so it is not one of this site's pages. Its picture
`playcounter-web-library-2026-11.webp` stays for later; it was captured with
`docs/landing-screenshots/capture-web.cjs` (local only).

The homepage hero is a video frame (`site.trailer` in `site.mjs`, files in
`landing/videos/`): `site.js` plays a silent preview loop while it is on screen
and the 53-second trailer with sound on request; without JavaScript it is a
plain trailer player, and reduced motion or data saver keeps the poster. The
videos are rendered from a separate project (`PlayCounter-trailer`, not in
this repository). `/videos/` is cached for a year, so replacements need new
file names (`-v2`).

The Official Lists (`/tierlists/`) are files in `tierlists/`, one per list and
edition (`zelda-games.v1.json`): `list` is the shared list format
(`packages/core/src/onlineList.ts`) with its texts in all eight languages,
`page` the English title and description for search and link previews, `order`
the place on the overview. The board is a script built from `apps/desktop`
into `landing/tierlists/assets` by `pnpm lists:build` (the deploy workflow runs
it after the checks); for a local preview build it once. With
`VITE_PLAYCOUNTER_API_URL=http://127.0.0.1:3003` set for both the build and
`landing:preview`, the page counts in an API on this PC. To add a list:

1. Write `tierlists/<list>.v1.json`. Covers are `images.igdb.com` addresses.
2. Make its preview picture `landing/images/tierlist-<list>-v1.jpg`
   (1200x630; `docs/online-konten/social-image.cjs`, local only).
3. Add its fingerprint to `tierlists/published.json`; `landing:check` prints
   the one it expects.
4. Add it to `OFFICIAL_LISTS` in the backend, or its counts are refused.

A result link names games and tiers by their place, so a published edition
keeps its games, its tiers and their order; `landing:check` compares it with
`published.json`. Texts may be corrected. To change the selection, copy the
file to the next edition and leave the old one: old links go on showing it.

Shared lists (`/l/<token>`) are not files. `staticwebapp.config.json` rewrites
them to the function in `website-api/`, which asks the API for the list and
puts its title and number of games into the page, because Discord runs no
JavaScript. A link that is off, blocked or unknown gets one and the same 404
page. `landing:build` writes the pages it fills in and the site's headers to
`website-api/pages/` (do not edit them), `landing:check` runs the function
against a test API, and `landing:preview` runs it at `/l/`. Both website
workflows install and deploy `website-api` with the site.

Retired URLs are recorded in `site.mjs`. The generic Windows page merges into
the homepage; the old gaming-habits page points to the actual totals section.
Comparison, self-ranking and Steam Replay pages have no equivalent replacement
and return a real 404. Do not add a catch-all homepage rewrite.

Before publishing, run the checks and inspect home, imports, emulators, a game
guide and the legal pages on desktop and narrow mobile screens. Confirm the
download link against the latest public release. The Azure workflow validates
the committed output before uploading `landing/`; a push to `main` deploys
playcounter.app, a push to `test` deploys test.playcounter.app.

After deployment, verify 200s for sitemap URLs, 301s for merged and `/index`
aliases, and 404s for retired and unknown URLs. Also check image cache headers.
Set the apex domain as the default domain in Azure to redirect `www` to
`playcounter.app`: host-based redirects are a hosting setting, not supported by
the path-only `routes` configuration. See Microsoft's
[default-domain instructions](https://learn.microsoft.com/en-us/azure/static-web-apps/custom-domain-default).
Canonicals and internal links use the apex.
Private Search Console/Bing data and production conversion measurements are
separate follow-up evidence; local validation cannot establish ranking gains.
