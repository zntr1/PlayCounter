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
  Nintendo import and the Switch playtime guide; the next adds shadPS4.

`site.reviewed` is the explicit date of the full September 2026 content review;
it is not the build date. Do not bump it on every build or ordinary release.
A guide that changed after that review carries its own `updated` date in its
`guides-*.mjs` entry; its Updated line, its structured data and the sitemap use
it. Set it only when the guide's content changed: don't assign fresh dates to
unchanged guides.

The roughly 200-user milestone is the owner's September 2026 estimate since
the June launch. It is not a count of online installations, monthly active users
or installer downloads. Update it only with a new confirmed milestone.

Screenshots in `landing/images/` (`*-v1-2-0`) show the real 1.2.0 React interface
with an example library, labeled on the page. App windows ship as 2000px WebP
with a `-1000` variant; guide steps are 2x crops with the control to click ringed
in amber, and `site.mjs` holds their display size. They were captured from the
Vite dev server with a seeded store and stubbed native calls, so no real account,
process or path appears. Future captures should do the same with the current
public UI. Change the filenames when replacing them: versioned images are cached
for a year. Game art comes from the existing landing covers and Steam's public
store CDN; the launcher and emulator marks come from the repository's `assets/`.
The older `*-v1-1-16` files stay because the repository README still uses them.
The `*-v1-6-0` window shots (My History, game achievements, How long to beat,
PlayStation in Now Playing) show the 1.6.0 interface. They come from the
What's new fixture in `docs/whats-new/capture.cjs`; Cyberpunk 2077's
time-to-beat numbers in them are samples, not IGDB's. The 1.2.0
`playcounter-history-v1-2-0` files stay for the repository README.
The `*-v1-7-0` window shots (Now Playing with counters, the screenshot viewer
with a caption, the Counters tab, plus the repository README's history, game
achievements and guides) show the 1.7.0 interface, from the same fixture. The
pictures inside them are Steam store screenshots of Elden Ring and Cyberpunk
2077 standing in for a player's own.

The header's Sign in button and the homepage's account section link to `/me/`,
the library in a browser. That page is built from `apps/desktop` into
`landing/me` by `pnpm web:build` (the deploy workflow runs it after the checks),
so it is not one of this site's pages and `landing:check` does not look for its
file. The website makes no account: the section's note says so, as the sign-in
page does. Remove the note when the website can create one.
`playcounter-web-library-2026-11` is the real page at phone width (390x844 at
2x) with the example library, captured with
`docs/landing-screenshots/capture-web.cjs` (local only): a fake account API,
no real account. It is named by month because the page is not tied to an
installer version.

The homepage hero is a video frame (`site.trailer` in `site.mjs`, files in
`landing/videos/`): `site.js` plays a silent preview loop while it is on screen
and the 53-second trailer with sound on request; without JavaScript it is a
plain trailer player, and reduced motion or data saver keeps the poster. The
videos are rendered from a separate project (`PlayCounter-trailer`, not in
this repository). `/videos/` is cached for a year, so replacements need new
file names (`-v2`).

Retired URLs are recorded in `site.mjs`. The generic Windows page merges into
the homepage; the old gaming-habits page points to the actual totals section.
Comparison, self-ranking and Steam Replay pages have no equivalent replacement
and return a real 404. Do not add a catch-all homepage rewrite.

Before publishing, run the checks and inspect home, imports, emulators, a game
guide and the legal pages on desktop and narrow mobile screens. Confirm the
download link against the latest public release. The Azure workflow validates
the committed output before uploading `landing/`; it currently deploys the
`test` branch. This implementation does not change deployment ownership.

After deployment, verify 200s for sitemap URLs, 301s for merged and `/index`
aliases, and 404s for retired and unknown URLs. Also check image cache headers.
Set the apex domain as the default domain in Azure to redirect `www` to
`playcounter.app`: host-based redirects are a hosting setting, not supported by
the path-only `routes` configuration. See Microsoft's
[default-domain instructions](https://learn.microsoft.com/en-us/azure/static-web-apps/custom-domain-default).
Canonicals and internal links use the apex.
Private Search Console/Bing data and production conversion measurements are
separate follow-up evidence; local validation cannot establish ranking gains.
