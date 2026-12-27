import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  site,
  faq,
  emulatorCount,
  emulatorNames,
  mergedPages,
  retiredPages,
} from "./site.mjs";
import { productGuides } from "./guides-product.mjs";
import { launcherGuides } from "./guides-launchers.mjs";
import { gameGuides } from "./guides-games.mjs";
import { editions, tierLists } from "./tierlists.mjs";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const guides = [...productGuides, ...launcherGuides, ...gameGuides];
const esc = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const date = (value) =>
  new Date(`${value}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
// A guide's own date when it changed after the last full review
// (`site.reviewed`). ISO dates sort as text.
const guideDate = (guide) => guide.updated ?? site.reviewed;
const latestDate = (...dates) => dates.filter(Boolean).sort().at(-1);
const url = (path) => `${site.origin}${path}`;
const assetVersion = (name) =>
  createHash("sha256")
    .update(
      readFileSync(resolve(root, `scripts/landing/${name}`), "utf8").replaceAll(
        "\r\n",
        "\n",
      ),
    )
    .digest("hex")
    .slice(0, 12);
// Bricolage Grotesque (latin, variable weight and optical size), already
// shipped in landing/fonts. Used for display type only.
const displayFont = "/fonts/pc-font-a97232426709.woff2";
const shotUrl = (key) => `/images/${site.screenshots[key].file}`;
const arrow = '<span aria-hidden="true">↗</span>';
const download = (label = "Download for Windows", secondary = false) =>
  `<a class="button${secondary ? " secondary" : ""}" href="${site.download}">${label} <span aria-hidden="true">↓</span></a>`;
const installer = () =>
  `Release ${site.version} · ${site.installerBytes ? `${(site.installerBytes / 1000000).toFixed(1)} MB installer` : "Windows installer"}`;
const brand = `<img class="brand-mark" src="/brands/playcounter-mark.svg" width="34" height="34" alt="" /><img class="brand-wordmark" src="/brands/playcounter-wordmark-on-dark.svg" width="1087" height="208" alt="PlayCounter" />`;
const steamSoon = `<p class="steam-soon"><img src="/brands/steam.svg" width="18" height="18" alt="" /><a href="${site.steam}">${site.steamStatus} ${arrow}</a></p>`;
// What is on its way: the Steam release, the Linux version and the iPhone app.
const soon = (outline, text) =>
  `<p class="steam-soon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${outline}</svg>${text}</p>`;
const comingSoon = `<div class="coming-soon">${steamSoon}${soon('<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>', site.linuxStatus)}${soon('<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>', site.iphoneStatus)}</div>`;
// The approved Amber loader. Its URL fragment selects the playback:
// #pc-amber-mark plays one cycle and holds, no fragment loops.
const animatedMark = (fragment = "", size = 56, cls = "") =>
  `<img class="${`animated-mark ${cls}`.trim()}" src="/brands/playcounter-loader.svg${fragment}" width="${size}" height="${Math.round(size * 0.8)}" alt="" />`;
const playIcon =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M7 4.6v14.8a1 1 0 0 0 1.52.85l12.1-7.4a1 1 0 0 0 0-1.7L8.52 3.75A1 1 0 0 0 7 4.6z"/></svg>';
// Hero video. Without JavaScript it is a plain trailer player (nothing loads
// before play). site.js turns it into a silent preview loop with a button
// that plays the trailer with sound in the same frame.
function trailerPlayer(overlay) {
  const t = site.trailer;
  return `<div class="app-frame trailer-frame" id="trailer" data-trailer data-preview-webm="${t.loopWebm}" data-preview-mp4="${t.loopMp4}"><video controls preload="none" playsinline poster="${t.poster}" width="${t.width}" height="${t.height}" aria-label="${esc(t.name)}"><source src="${t.webm}" type="video/webm" /><source src="${t.mp4}" type="video/mp4" /></video><button class="trailer-play" type="button" data-trailer-play hidden><span class="trailer-play-icon">${playIcon}</span><span data-trailer-label>Watch the trailer</span><span class="trailer-duration">${t.label}</span></button>${overlay}</div>`;
}

// Lucide outlines for the app's own view names (ISC license).
const icons = {
  user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  games:
    '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258l-.017-.151A4 4 0 0 0 17.32 5z"/>',
  history:
    '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  trophy:
    '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  journal:
    '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  award:
    '<path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526"/><circle cx="12" cy="8" r="6"/>',
  camera:
    '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  tally:
    '<path d="M4 4v16"/><path d="M9 4v16"/><path d="M14 4v16"/><path d="M19 4v16"/><path d="M22 6 2 18"/>',
  lookBack:
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  tv: '<rect width="20" height="15" x="2" y="7" rx="2" ry="2"/><polyline points="17 2 12 7 7 2"/>',
  layers:
    '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5"/><path d="m2 17 10 5 10-5"/>',
  hourglass:
    '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>',
};
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

// Concentric clock arcs and a stopwatch bezel, after the Steam page artwork.
const dial = `<svg class="dial" viewBox="0 0 1000 1000" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor">${[170, 250, 330, 410, 490].map((r) => `<circle cx="500" cy="500" r="${r}" stroke-opacity="${(0.2 - r / 3200).toFixed(3)}"/>`).join("")}<path class="dial-arc" d="M 500 750 A 250 250 0 0 1 250 500" pathLength="100" stroke-width="2.5" stroke-linecap="round"/></g><circle class="dial-tip" cx="250" cy="500" r="5"/></svg>`;
// A week of play as session marks: each dash is one session, its length the duration.
const sessionMarks = `<svg class="session-marks" viewBox="0 0 1200 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">${[
  [0, 70],
  [86, 150],
  [252, 44],
  [312, 210],
  [538, 62],
  [616, 128],
  [760, 36],
  [812, 176],
  [1004, 58],
  [1078, 122],
]
  .map(
    ([x, w], index) =>
      `<rect x="${x}" y="2" width="${w}" height="4" rx="2"${index === 3 || index === 7 ? ' class="warm"' : ""}/>`,
  )
  .join("")}</svg>`;

// Game glyphs from scripts/landing/icons: Simple Icons are filled paths,
// Lucide icons are strokes. Both are inlined so CSS can color them.
function gameGlyph(file) {
  const svg = readFileSync(
    resolve(root, `scripts/landing/icons/${file}`),
    "utf8",
  );
  const inner = svg
    .slice(svg.indexOf(">", svg.indexOf("<svg")) + 1, svg.lastIndexOf("</svg>"))
    .replace(/<title>[^<]*<\/title>/, "")
    .replace(/\s+/g, " ")
    .trim();
  const paint = svg.includes('stroke="currentColor"')
    ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
    : 'fill="currentColor"';
  return `<svg class="game-glyph" viewBox="0 0 24 24" ${paint} aria-hidden="true" focusable="false">${inner}</svg>`;
}

const signIn = "/me/";
const signInButton = `<a class="button secondary" href="${signIn}">${icon("user")}Sign in</a>`;

function navigation() {
  const links =
    '<a href="/#features">Features</a><a href="/#imports">Imports</a><a href="/#emulators">Emulators</a><a href="/tierlists/">Tier lists</a><a href="/guides/">Guides</a>';
  return `<a class="skip-link" href="#main">Skip to content</a><header class="site-header"><div class="nav-wrap"><a class="brand" href="/" aria-label="PlayCounter home">${brand}</a><nav class="desktop-nav" aria-label="Main">${links}</nav><div class="nav-actions">${signInButton}<a class="nav-download" href="${site.download}">Download <span aria-hidden="true">↓</span></a></div><details class="mobile-menu"><summary>Menu</summary><nav aria-label="Mobile">${links}<a href="${signIn}">Sign in</a><a href="${site.download}">Download for Windows</a></nav></details></div></header>`;
}

function footer() {
  return `<footer class="site-footer"><div class="footer-top"><a class="brand" href="/" aria-label="PlayCounter home">${brand}</a><p>Every session counts. Automatic playtime tracking for Windows.</p><nav aria-label="Footer"><a href="/guides/">Guides</a><a href="/tierlists/">Tier lists</a><a href="${site.repository}">Source code ${arrow}</a><a href="${site.discord}">Discord ${arrow}</a><a href="${site.releases}">Releases ${arrow}</a></nav></div><div class="footer-bottom"><span>© 2026 PlayCounter</span><div><a href="/is-playcounter-safe/">Downloads &amp; privacy</a><a href="/datenschutz">Privacy policy</a><a href="/nutzungsbedingungen">Terms of use</a><a href="/impressum">Legal notice</a></div></div><p class="trademarks">Screenshots show example data. Third-party game artwork and trademarks belong to their respective owners.</p></footer>`;
}

// Window captures ship a 1000px and a 2000px file; crops are 2x captures
// shown at their width/height, so they stay sharp without growing.
function image(key, { eager = false, sizes } = {}) {
  const shot = site.screenshots[key];
  const loading = eager
    ? 'fetchpriority="high" decoding="async"'
    : 'loading="lazy" decoding="async"';
  const srcset = shot.small
    ? ` srcset="/images/${shot.small} 1000w, ${shotUrl(key)} ${shot.width}w" sizes="${sizes ?? "(min-width: 1260px) 1200px, calc(100vw - 32px)"}"`
    : "";
  return `<img src="${shotUrl(key)}"${srcset} width="${shot.width}" height="${shot.height}" alt="${esc(shot.alt)}" ${loading} />`;
}

function screenshot(key, { eager = false, caption = true, sizes } = {}) {
  const shot = site.screenshots[key];
  return `<figure class="screenshot ${shot.kind === "crop" ? "is-crop" : "is-window"}"><a href="${shotUrl(key)}" target="_blank" rel="noopener" aria-label="Open full-size screenshot: ${esc(shot.alt)}">${image(key, { eager, sizes })}</a>${caption ? `<figcaption>PlayCounter ${site.version} · Example data</figcaption>` : ""}</figure>`;
}

function shell({
  title,
  description,
  path,
  body,
  graph = [],
  lang = "en",
  noindex = false,
  head = "",
  social = site.screenshots.social,
}) {
  const socialUrl = url(`/images/${social.file}`);
  const website = {
    "@type": "WebSite",
    "@id": url("/#website"),
    url: url("/"),
    name: site.name,
    inLanguage: "en",
    description: site.description,
  };
  const organization = {
    "@type": "Organization",
    "@id": url("/#organization"),
    name: site.name,
    url: url("/"),
    logo: url("/icon.png"),
    sameAs: [site.repository],
  };
  return `<!doctype html>
<!-- Generated by scripts/landing/build.mjs. Edit content in scripts/landing/. -->
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta name="robots" content="${noindex ? "noindex, follow" : "index, follow, max-image-preview:large"}" />
<meta name="theme-color" content="#0d0d0e" />
<meta name="color-scheme" content="dark" />
<meta name="application-name" content="PlayCounter" />
${noindex ? "" : `<link rel="canonical" href="${url(path)}" />`}
<link rel="icon" href="/icon.png" />
<link rel="icon" type="image/svg+xml" href="/brands/playcounter-mark-small.svg" />
<link rel="apple-touch-icon" href="/icon.png" />
<link rel="preload" href="${displayFont}" as="font" type="font/woff2" crossorigin />
${head}<link rel="stylesheet" href="/styles.css?v=${assetVersion("styles.css")}" />
<script src="/site.js?v=${assetVersion("site.js")}" defer></script>
<link rel="sitemap" type="application/xml" href="/sitemap.xml" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:type" content="${graph.some((item) => item["@type"] === "Article") ? "article" : "website"}" />
<meta property="og:url" content="${url(path)}" />
<meta property="og:site_name" content="PlayCounter" />
<meta property="og:locale" content="${lang === "de" ? "de_DE" : "en_US"}" />
<meta property="og:image" content="${socialUrl}" />
<meta property="og:image:width" content="${social.width}" />
<meta property="og:image:height" content="${social.height}" />
<meta property="og:image:alt" content="${esc(social.alt)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${socialUrl}" />
<meta name="twitter:image:alt" content="${esc(social.alt)}" />
${noindex ? "" : `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [website, organization, ...graph] }, null, 2).replaceAll("<", "\\u003c")}</script>`}
</head>
<body>${navigation()}${body}${footer()}</body>
</html>
`;
}

const guideSteps = (guide) =>
  guide.sections.flatMap((section) => section.steps ?? []);
const stepLabel = (guide) => {
  const steps = guideSteps(guide);
  const images = steps.filter((step) => step.image).length;
  return steps.length
    ? `${steps.length} steps${images * 2 > steps.length ? " with screenshots" : ""}`
    : "";
};

function guideCard(guide, { thumb = false } = {}) {
  const shot = thumb && guide.thumb ? site.screenshots[guide.thumb] : null;
  const media = shot
    ? `<span class="guide-thumb" aria-hidden="true"><img src="/images/${shot.small ?? shot.file}" width="${shot.width}" height="${shot.height}" alt="" loading="lazy" decoding="async"${shot.width / shot.height > 2.2 ? ' class="is-wide"' : ""} /></span>`
    : "";
  return `<a class="guide-card${shot ? " has-thumb" : ""}" href="/${guide.slug}/">${media}<span class="guide-card-body"><span class="eyebrow">${guide.category}</span><h3>${esc(guide.title)}</h3><span class="card-link">${stepLabel(guide) || "Read guide"} <span aria-hidden="true">→</span></span></span></a>`;
}

function home() {
  const tour = [
    {
      icon: "play",
      view: "Now Playing",
      title: "A timer starts when your game does.",
      text: "Open a game the way you always do. PlayCounter recognizes it, shows a live session timer and saves the session when you quit. Need a break? Pause the session, or let PlayCounter pause it when you step away. Next attempt? Split the session and start a fresh one without closing the game. PlayCounter can stay in the tray the whole time.",
      shot: "now",
    },
    {
      icon: "camera",
      view: "Screenshots",
      title: "Screenshots that remember the moment.",
      text: "Press your screenshot key in any game, no Steam or Game Bar needed. With HDR on, bright highlights are kept instead of cut off. Mark the moment right over your game: arrows, circles, numbers and stickers like “This way” or “Check later”, plus a caption, all saved inside the picture file. Each picture shows up on the session you took it in.",
      shot: "screenshots",
    },
    {
      icon: "camera",
      view: "Media",
      title: "Your clips, next to the game.",
      text: "Link pictures, video clips or a whole GeForce or OBS folder to a game. Nothing gets copied, and new clips in a linked folder appear on their own. You find them in the game’s details and on the session they belong to.",
      shot: "media",
    },
    {
      icon: "tally",
      view: "Counters",
      title: "Count deaths, bosses, anything.",
      text: "Give each game its own counters. Count with a key, a controller combo or the + button, see the numbers on Now Playing and in the timer on your game, and look back at every session’s count. Missed one? Correct it later in My History.",
      shot: "counters",
    },
    {
      icon: "games",
      view: "My Games",
      title: "One library for every source.",
      text: "Browse your covers, or switch to a grid or list with total hours and sessions. Pin a favorite as a banner, sort by playtime, put games onto shelves and give them a status like In progress or Finished. Dark or light, your choice.",
      shot: "grid",
    },
    {
      icon: "layers",
      view: "Tier list",
      title: "Rank your games from S to F.",
      text: 'Drag your games into tiers, in your own order. Make more lists with their own tiers and games, or fill in one of the <a href="/tierlists/">Official Lists</a>. Share a list as a picture, or with a link from your account: friends can rank the same games and compare.',
      shot: "tier-list",
    },
    {
      icon: "lookBack",
      view: "Memory lane",
      title: "Bring back the games from years ago.",
      text: "Pick the PC or a console, from the NES to the PS5, and the years you played on it. Then go through its best-known games: played or not. What you played lands in My Games. If you remember your hours, add them, or take a typical finish time with one click.",
      shot: "memory-lane",
    },
    {
      icon: "tv",
      view: "Console mode",
      title: "Your games on the TV, from the couch.",
      text: "PlayCounter goes full screen with big covers. With a controller, switch shelves with LB and RB and start a game with A. Mouse and keyboard work too. Turn on “Launch games directly” in Settings, and every game PlayCounter can start shows up here.",
      shot: "console",
    },
    {
      icon: "hourglass",
      view: "How long to beat",
      title: "How long it takes, and how far you are.",
      text: "See how long a game takes for the main story, with extras or to complete everything, and how much is left for you. The times come from IGDB players. Finished? Mark it and add your time on HowLongToBeat with the values ready to copy.",
      shot: "howlongtobeat",
    },
    {
      icon: "history",
      view: "My History",
      title: "See where your hours went.",
      text: "Every session with its date and length. Step through months, weeks or days, or pick any dates: see your total, your streaks, which games you played when and how it compares with the time before.",
      shot: "history",
    },
    {
      icon: "award",
      view: "Game achievements",
      title: "Your achievements from every launcher.",
      text: "See what you unlocked on Steam, Xbox, Epic Games and GOG and your PlayStation trophies, when you got them and what’s still missing. Sort them by unlock date, rarity or name.",
      shot: "game-achievements",
    },
    {
      icon: "trophy",
      view: "Achievements",
      title: "Milestones for the time you put in.",
      text: "Trophies for lifetime hours, monthly goals and per-game ladders unlock as you play. Nothing to set up.",
      shot: "achievements",
    },
    {
      icon: "journal",
      view: "Playthroughs",
      title: "Every run has its own story.",
      text: "Start a new playthrough for New Game+ or a speedrun. Each one has its own playtime, a note for your goals or build, and a timeline of its sessions with their notes, screenshots and clips.",
      shot: "playthroughs",
    },
  ];
  const sources = [
    "Steam",
    "Epic Games",
    "Battle.net",
    "Xbox app",
    "GOG",
    "EA app",
    "Ubisoft Connect",
    "Riot Client",
    "itch.io",
    "Disc installs",
    "Standalone .exe",
    "PC ports & recomps",
    ...site.emulatorGroups.flatMap(({ emulators }) =>
      emulators.map(({ name }) => name),
    ),
  ];
  // Popular games whose own playtime is hard to find; each links to its guide.
  const popularGames = [
    [
      "Minecraft",
      "pickaxe.svg",
      "In-game stats per world",
      "/check-playtime-minecraft/",
    ],
    [
      "Roblox",
      "roblox.svg",
      "Only recent screen time",
      "/check-playtime-roblox/",
    ],
    [
      "Fortnite",
      "fortnite.svg",
      "Epic shows PC time only",
      "/check-playtime-fortnite/",
    ],
    [
      "League of Legends",
      "leagueoflegends.svg",
      "Match history, no total",
      "/check-playtime-riot-games/#league",
    ],
    [
      "VALORANT",
      "valorant.svg",
      "Match history, no total",
      "/check-playtime-riot-games/#valorant",
    ],
    [
      "World of Warcraft",
      "swords.svg",
      "/played per character",
      "/check-playtime-world-of-warcraft/",
    ],
    [
      "WoW Forever",
      "infinity.svg",
      "Apart from Retail and Classic",
      "/track-playtime-wow-forever/",
    ],
    [
      "GTA & Red Dead",
      "rockstargames.svg",
      "Per save or character",
      "/check-playtime-rockstar-launcher/",
    ],
  ];
  const importerCards = site.importers
    .map(
      (item) =>
        `<article class="support-card${item.isNew ? " is-new" : ""}"><div class="support-heading"><span class="provider-logo ${item.id}"><img src="${item.logo}" width="38" height="38" alt="" loading="lazy" /></span><div><h3>${esc(item.name)}${item.isNew ? ' <span class="badge">New</span>' : ""}</h3><span>${item.method}</span></div></div><p class="brings">${item.brings}</p><p>${item.detail}</p><a class="text-link" href="${item.guide}">${item.guideLabel} <span aria-hidden="true">→</span></a></article>`,
    )
    .join("");
  const emulatorGroups = site.emulatorGroups
    .map(
      ({ title, emulators }) =>
        `<section class="emulator-group"><h3>${esc(title)}</h3><ul class="emulator-list">${emulators.map((item) => `<li><span class="provider-logo ${item.id}"><img src="${item.logo}" width="42" height="42" alt="" loading="lazy" /></span><span class="emulator-name"><strong>${esc(item.name)}</strong><span>${esc(item.systems)}</span></span></li>`).join("")}</ul></section>`,
    )
    .join("");
  const account = `<section id="account" class="section account-section"><div class="wrap account-row"><div class="account-copy"><p class="eyebrow">Account · Optional</p><h2>Your library, on every PC.</h2><p class="account-lede">PlayCounter works without an account. To create one, open <strong>Settings → Account</strong> in the app.</p><ul class="account-points"><li><strong>The same on every PC</strong><span>Sign in on another PC and your games, hours and sessions are there. Name your PCs, and My History shows where you played.</span></li><li><strong>A profile to show</strong><span>Your favorites, badges and tier lists on one page, with a player card you can share as a picture.</span></li><li><strong>Soon on your iPhone</strong><span>The PlayCounter app for iPhone is on its way: your library and history on your phone, and the game running on your PC on your lock screen.</span></li><li><strong>No password</strong><span>Use your PlayCounter email address and we’ll send you a sign-in code.</span></li></ul>${signInButton}</div>${screenshot("profile", { sizes: "(min-width: 1260px) 760px, (min-width: 900px) 62vw, calc(100vw - 32px)" })}</div></section>`;
  const selected = [
    "check-playtime-battle-net",
    "check-playtime-world-of-warcraft",
    "adjust-total-playtime",
    "track-playtime-recompiled-games",
    "game-not-detected",
    "check-playtime-on-steam",
  ];
  const body = `<main id="main">
<section class="hero"><div class="hero-atmosphere" aria-hidden="true">${dial}</div><div class="wrap hero-copy"><p class="eyebrow">Free playtime tracker for Windows</p><h1>Every session <span>counts.</span></h1><p class="hero-lede">PlayCounter records how long you play, automatically. Start your games from Steam, Battle.net, Epic, a disc or an emulator: they all land in one library with one clear total each.</p><div class="hero-actions">${download()}<a class="button secondary trailer-link" href="#trailer">${playIcon}Watch the trailer</a></div><p class="download-meta">Free · No account needed · Windows</p>${comingSoon}</div><div class="wrap hero-shot">${trailerPlayer(`<div class="session-chip" data-session-chip hidden aria-hidden="true">${animatedMark("", 52)}<span class="session-chip-body"><span class="session-chip-kicker">Current session</span><span class="session-chip-title">playcounter.app</span></span><span class="session-chip-time"><span>Session time</span><strong data-session-time>0:00</strong></span></div>`)}<p class="hero-caption">PlayCounter ${site.version} · Example data · <span class="milestone"><span aria-hidden="true" class="status-dot"></span>${site.milestone}</span></p>${sessionMarks}</div></section>
<section class="sources wrap" aria-labelledby="sources-title"><h2 id="sources-title" class="sources-title">Wherever your games come from</h2><ul class="source-list">${sources.map((source) => `<li>${source}</li>`).join("")}</ul><p class="sources-note">No importer or special launch setup needed for tracking. <a href="/supported-games/">Which games are recognized?</a></p><div class="popular"><h2 class="sources-title" id="popular-title">Popular games with hidden playtime</h2><p class="popular-note">These games don’t show one clear total. PlayCounter tracks them on your PC, and each guide shows where the game keeps its own numbers.</p><ul class="game-tiles" aria-labelledby="popular-title">${popularGames.map(([name, icon, hook, href]) => `<li><a href="${href}"><span class="game-icon">${gameGlyph(icon)}</span><span class="game-name">${esc(name)}</span><span class="game-hook">${esc(hook)}</span></a></li>`).join("")}</ul></div></section>
<section id="features" class="section"><div class="wrap section-heading"><p class="eyebrow">Inside the app</p><h2>Launch. Play. It’s recorded.</h2><p>A live timer, screenshots and counters while you play. A library, a history, achievements and milestones to come back to.</p></div><div class="wrap tour">${tour.map((item, index) => `<article class="tour-row${index % 2 ? " is-flipped" : ""}"><div class="tour-copy"><p class="view-label">${icon(item.icon)}${item.view}</p><h3>${item.title}</h3><p>${item.text}</p></div>${screenshot(item.shot, { sizes: "(min-width: 1260px) 760px, (min-width: 900px) 62vw, calc(100vw - 32px)" })}</article>`).join("")}</div><p class="wrap section-note">Your recorded sessions, notes and history stay on your PC. Game matching and a few other features use online services. <a href="/datenschutz#en">What the app sends online</a>.</p></section>
<section id="tier-lists" class="section section-tint"><div class="wrap"><div class="section-heading heading-row"><div><p class="eyebrow">Official Lists</p><h2>Rank them. Then compare.</h2><p>Sort the games of a ready-made tier list right in your browser and send your friends the result. They rank the same games and see where you disagree. No account, no install.</p></div><a class="text-link" href="/tierlists/">All ${tierLists.length} lists <span aria-hidden="true">→</span></a></div><div class="guide-grid">${tierLists.slice(0, 3).map(listCard).join("")}</div></div></section>
<section id="imports" class="section"><div class="wrap"><div class="section-heading"><p class="eyebrow">Imports</p><h2>Bring your earlier hours along.</h2><p>Tracking works without any import. Steam, Xbox, Epic, GOG, PlayStation and Nintendo imports are worth it: they bring in the hours those launchers recorded, so your totals start with your real playtime. Battle.net shares no playtime, so its import is optional.</p></div><div class="support-grid">${importerCards}</div><div class="import-explainer"><div><h3>Every other launcher works too</h3><p>Battle.net, EA, Ubisoft, Riot, itch.io and standalone games are tracked as you play, no import needed. To include hours from before, set the game’s total yourself. <a href="/adjust-total-playtime/">How to adjust a total</a>.</p></div><div><h3>How totals add up</h3><p>Each launcher counts once. PlayCounter adds up the imported launcher totals, compares that with the time it tracked itself, starts from the higher number and adds every new session. PlayStation and Nintendo hours are console play, so they are added on top. <a href="/total-playtime-across-all-launchers/#totals">See an example</a>.</p></div></div>${screenshot("playstation")}<p class="section-note">A game you start on your PS5 or PS4 shows up in Now Playing within about a minute. <a href="/check-playtime-ps5/#live">How live PlayStation sessions work <span aria-hidden="true">→</span></a></p></div></section>
<section id="emulators" class="section section-tint"><div class="wrap"><div class="section-heading"><p class="eyebrow">Emulators</p><h2>The game, not just the emulator.</h2><p>Dedicated detection for ${emulatorCount} emulators, from the NES to the PlayStation 4 and the Nintendo Switch, gives each recognized game its own cover, total and sessions.</p></div><div class="emulator-groups">${emulatorGroups}</div>${screenshot("dosbox")}<p class="section-note">Some matches need your review. <a href="/playtime-tracker-for-emulators/">See supported variants, setup and detection details <span aria-hidden="true">→</span></a></p></div></section>
<section id="recompiled" class="section"><div class="wrap"><article class="tour-row"><div class="tour-copy"><p class="view-label">${icon("games")}Recompiled games</p><h2>Recompiled for PC? It counts.</h2><p>Recompiled console games and fan-made PC ports run as normal Windows programs, with no launcher that counts your hours. PlayCounter does. If it doesn’t know yours yet, match it once and it is tracked from then on.</p><p><a class="text-link" href="/track-playtime-recompiled-games/">How to track recompiled games <span aria-hidden="true">→</span></a></p><p><a class="text-link" href="/same-game-console-emulator-pc-port/">One total for console, emulator and PC port <span aria-hidden="true">→</span></a></p></div>${screenshot("recompiled", { sizes: "(min-width: 1260px) 760px, (min-width: 900px) 62vw, calc(100vw - 32px)" })}</article></div></section>
${account}
<section id="start" class="section section-tint"><div class="wrap"><div class="section-heading"><p class="eyebrow">Get started</p><h2>Ready in three steps.</h2></div><ol class="steps"><li><span class="step-number">1</span><h3>Install PlayCounter</h3><p>Download the free Windows app and open it. You don’t need an account.</p></li><li><span class="step-number">2</span><h3>Play as usual</h3><p>Leave PlayCounter running, even in the tray. Start your games the way you always do.</p></li><li><span class="step-number">3</span><h3>Check your hours</h3><p>Now Playing shows the live session. My Games and My History keep your totals and sessions.</p></li></ol><p class="section-note">Game not showing up? <a href="/game-not-detected/">Add it in Discovered</a>. Want the details? <a href="/how-automatic-game-detection-works/">How detection works</a>.</p></div></section>
<section id="guides" class="section wrap"><div class="section-heading heading-row"><div><p class="eyebrow">Step-by-step guides</p><h2>Find your hours. Set them right.</h2></div><a class="text-link" href="/guides/">All guides <span aria-hidden="true">→</span></a></div><div class="guide-grid">${selected
    .map((slug) =>
      guideCard(
        guides.find((guide) => guide.slug === slug),
        { thumb: true },
      ),
    )
    .join("")}</div></section>
<section id="faq" class="section wrap faq-section"><div class="section-heading"><p class="eyebrow">Questions</p><h2>A few things to know.</h2></div><div class="faq-list">${faq.map(([question, answer]) => `<details><summary>${question}</summary><div><p>${answer}</p></div></details>`).join("")}</div></section>
<section id="download" class="download-section"><div class="wrap download-inner"><div class="download-mark"><img class="animated-mark" src="/brands/playcounter-loader-static.svg" data-animate-src="/brands/playcounter-loader.svg#pc-amber-mark" width="132" height="106" alt="" loading="lazy" /></div><div class="download-copy"><p class="eyebrow">PlayCounter for Windows</p><h2>Your next session starts here.</h2><p>Free to use. Desktop source available on GitHub.</p>${comingSoon}</div><div class="download-block">${download()}<p><a href="${site.releases}">${installer()}</a></p><a class="small-link" href="/is-playcounter-safe/">Download and verification details</a></div></div></section>
</main>`;
  const software = {
    "@type": "SoftwareApplication",
    "@id": url("/#software"),
    name: site.name,
    url: url("/"),
    description: site.description,
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Windows",
    softwareVersion: site.version,
    ...(site.releaseDate ? { dateModified: site.releaseDate } : {}),
    downloadUrl: site.download,
    releaseNotes: site.releases,
    screenshot: url(shotUrl("library")),
    image: url(shotUrl("social")),
    author: { "@id": url("/#organization") },
    license: "https://opensource.org/license/mit",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      url: url("/#download"),
    },
    featureList: [
      "Automatic game playtime tracking across launchers",
      "Local session history, game library, notes and playthroughs with a timeline",
      "Steam, Xbox, Epic, GOG, PlayStation and Nintendo playtime imports, Battle.net game import",
      "Live PS5 and PS4 sessions while the app runs",
      "Nintendo Switch playtime, read again about once an hour",
      "Game achievements from Steam, Xbox, Epic and GOG, and PlayStation trophies",
      "How long to beat with your progress and the time left",
      "Screenshots with a hotkey, marked up with arrows, numbers and stickers and a caption, shown on their session, also from HDR games",
      "Pictures, video clips and GeForce or OBS folders linked to a game",
      "Tier lists from S to F, also with your own games and tiers, shared as a picture or link",
      "Counters for deaths, bosses or anything else in each game",
      "Pause and resume a running session, or pause automatically when you step away",
      "Manual playtime totals, missed sessions and a manual timer for console play",
      "Session history and statistics for any dates, with editing, splitting and combining of sessions",
      "Optional tracking of software such as Discord, apart from games",
      "Recompiled games and PC ports tracked like any other game",
      `Per-game detection for ${emulatorCount} emulators: ${emulatorNames()}`,
      `App available in ${site.languages.length} languages`,
      "Achievements, shelves, statuses and light and dark themes",
      "Controller navigation and a full-screen console mode for the TV",
      "Memory lane: go through the best-known games of a platform and its years and add the ones you played",
      "Playtimes can be hidden behind dots, for a stream for example",
    ],
  };
  const trailer = {
    "@type": "VideoObject",
    "@id": url("/#trailer"),
    name: site.trailer.name,
    description: site.trailer.description,
    thumbnailUrl: [url(site.trailer.poster)],
    uploadDate: site.trailer.uploadDate,
    duration: site.trailer.duration,
    contentUrl: url(site.trailer.mp4),
    width: site.trailer.width,
    height: site.trailer.height,
    publisher: { "@id": url("/#organization") },
  };
  return shell({
    title: "Free Automatic Game Playtime Tracker for Windows | PlayCounter",
    description: site.description,
    path: "/",
    body,
    graph: [software, trailer],
    head: `<link rel="preload" href="${site.trailer.poster}" as="image" type="image/webp" fetchpriority="high" />
`,
  });
}

function breadcrumbs(items) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: url(path),
    })),
  };
}

// Numbered steps with a screenshot each. The order is the real sequence of
// clicks in the app, which is why these are numbered.
function steps(list) {
  return `<ol class="visual-steps">${list
    .map(
      (step) =>
        `<li class="visual-step${step.image && site.screenshots[step.image].kind === "crop" && site.screenshots[step.image].width < 660 ? " is-narrow" : ""}"><div class="visual-step-text"><h3>${step.title}</h3>${step.html}</div>${step.image ? screenshot(step.image, { caption: false, sizes: "(min-width: 900px) 720px, calc(100vw - 32px)" }) : ""}</li>`,
    )
    .join("")}</ol>`;
}

function guidePage(guide) {
  const path = `/${guide.slug}/`;
  const glance = guide.glance
    ? `<ol class="glance" aria-label="Quick overview">${guide.glance.map(([label, href]) => `<li><a href="${href}">${label}</a></li>`).join("")}</ol>`
    : "";
  const body = `<main id="main" class="article-wrap"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/guides/">Guides</a><span aria-hidden="true">/</span><span>${guide.category}</span></nav><article><header class="article-header"><p class="eyebrow">${guide.category}</p><h1>${esc(guide.title)}</h1><p class="article-answer">${guide.answer}</p><p class="article-meta">By the <a href="${site.repository}">PlayCounter project</a> · Updated <time datetime="${guideDate(guide)}">${date(guideDate(guide))}</time>${stepLabel(guide) ? ` · ${stepLabel(guide)}` : ""}</p>${glance}</header><nav class="contents" aria-label="On this page"><strong>On this page</strong><ul>${guide.sections.map((section) => `<li><a href="#${section.id}">${section.title}</a></li>`).join("")}</ul></nav><div class="article-body">${guide.sections.map((section) => `<section id="${section.id}"><h2>${section.title}</h2>${section.intro ?? ""}${section.steps ? steps(section.steps) : ""}${section.html ?? ""}${section.screenshot ? screenshot(section.screenshot) : ""}</section>`).join("")}<section class="sources" id="sources"><h2>Sources &amp; further details</h2><ul>${guide.sources.map((source) => `<li><a href="${esc(source.url)}">${esc(source.label)}</a></li>`).join("")}</ul></section></div></article><aside class="article-download" aria-label="Get PlayCounter">${animatedMark("", 64)}<div><h2>Track your next PC session.</h2><p>Automatic tracking, local history and one game library.</p></div>${download()}</aside><section class="related"><h2>Related guides</h2><div class="guide-grid">${guide.related.map((slug) => guideCard(guides.find((item) => item.slug === slug))).join("")}</div><a class="text-link" href="/guides/">All PlayCounter guides <span aria-hidden="true">→</span></a></section></main>`;
  const firstImage =
    guide.thumb ??
    guide.sections.find((section) => section.screenshot)?.screenshot ??
    guide.sections.flatMap((section) => section.steps ?? [])[0]?.image ??
    "library";
  const article = {
    "@type": "Article",
    "@id": url(`${path}#article`),
    headline: guide.title,
    description: guide.description,
    dateModified: guideDate(guide),
    inLanguage: "en",
    author: { "@id": url("/#organization") },
    publisher: { "@id": url("/#organization") },
    mainEntityOfPage: url(path),
    image: url(shotUrl(firstImage)),
  };
  return shell({
    title: `${guide.title} | PlayCounter`,
    description: guide.description,
    path,
    body,
    graph: [
      article,
      breadcrumbs([
        ["Home", "/"],
        ["Guides", "/guides/"],
        [guide.title, path],
      ]),
    ],
  });
}

function guideIndex() {
  const categories = ["Using PlayCounter", "Launcher guides", "Game guides"];
  const body = `<main id="main" class="wrap guide-index"><header class="section-heading"><p class="eyebrow">PlayCounter guides</p><h1>Find your playtime.<br />Get your setup right.</h1><p>Step-by-step instructions with screenshots for checking game hours, importing your games and setting totals on Windows.</p></header><nav class="guide-categories" aria-label="Guide categories">${categories.map((category, index) => `<a href="#category-${index}">${category}</a>`).join("")}</nav>${categories
    .map(
      (category, index) =>
        `<section id="category-${index}" class="guide-category"><h2>${category}</h2><div class="guide-grid">${guides
          .filter((guide) => guide.category === category)
          .map((guide) => guideCard(guide))
          .join("")}</div></section>`,
    )
    .join("")}</main>`;
  return shell({
    title: "Playtime Guides: Games, Launchers & Imports | PlayCounter",
    description:
      "Step-by-step guides with screenshots: check game hours, import Steam, Xbox and Battle.net games, add up WoW /played and set a game’s total playtime.",
    path: "/guides/",
    body,
    graph: [
      breadcrumbs([
        ["Home", "/"],
        ["Guides", "/guides/"],
      ]),
    ],
  });
}

/* The Official Lists: an overview and a page per list, each with its own
   title and picture for link previews (Discord runs no script). The board is
   the script from apps/desktop (pnpm lists:build, into
   landing/tierlists/assets); these pages hold everything around it. */
const listPicture = ({ slug, edition, list }) => ({
  file: `tierlist-${slug}-v${edition}.jpg`,
  width: 1200,
  height: 630,
  alt: `${inEnglish(list.title)}: covers of the games on this list`,
});
const inEnglish = (text) => text.en ?? text;
const gameCount = ({ list }) => `${list.games.length} games`;

// The picture names the list and its question.
function listCard(entry) {
  const picture = listPicture(entry);
  return `<a class="guide-card tierlist-card" href="/tierlists/${entry.slug}/"><img src="/images/${picture.file}" width="${picture.width}" height="${picture.height}" alt="${esc(`${inEnglish(entry.list.title)}: ${inEnglish(entry.list.question)}`)}" loading="lazy" decoding="async" /><span class="tierlist-card-foot"><span>${gameCount(entry)}</span><span class="card-link">Rank them <span aria-hidden="true">→</span></span></span></a>`;
}

function listIndex() {
  return shell({
    title: "Video Game Tier Lists to Fill In and Compare | PlayCounter",
    description:
      "Ready-made tier lists for games: rank them on your phone or PC, share the result as a link or a picture, and compare with friends. Free, no account.",
    path: "/tierlists/",
    social: listPicture(tierLists[0]),
    body: `<main id="main" class="wrap guide-index"><header class="section-heading"><p class="eyebrow">Tier lists</p><h1>Rank them.<br />Then compare.</h1><p>Pick a list, sort the games and send your result to your friends. They rank the same games and see where you disagree. No account needed.</p></header><div class="guide-grid">${tierLists.map(listCard).join("")}</div></main>`,
    graph: [
      breadcrumbs([
        ["Home", "/"],
        ["Tier lists", "/tierlists/"],
      ]),
    ],
  });
}

const boardFiles =
  '<link rel="stylesheet" href="/tierlists/assets/app.css" />\n<script type="module" src="/tierlists/assets/app.js"></script>\n';

function listPage(entry) {
  const { slug, page, list } = entry;
  const path = `/tierlists/${slug}/`;
  const title = inEnglish(list.title);
  const others = tierLists.filter((other) => other.slug !== slug);
  return shell({
    title: page.title,
    description: page.description,
    path,
    social: listPicture(entry),
    head: boardFiles,
    body: `<main id="main" class="wrap tierlist-page"><nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/tierlists/">Tier lists</a></nav><header><h1 data-list-title>${esc(title)}</h1><p class="tierlist-lead" data-list-question>${esc(inEnglish(list.question))}</p></header><div id="tierlist"><p class="tierlist-loading">Loading the board…</p><noscript><p>Ranking the games needs JavaScript. The games are listed below.</p></noscript></div><script type="application/json" id="tierlist-data">${JSON.stringify(list).replaceAll("<", "\\u003c")}</script><section class="tierlist-games" aria-labelledby="tierlist-games"><h2 id="tierlist-games">The games on this list</h2><ul>${list.games.map((game) => `<li>${esc(game.displayName ?? game.name)}${game.year ? ` <span>${game.year}</span>` : ""}</li>`).join("")}</ul></section><section class="related" aria-labelledby="more-tierlists"><h2 id="more-tierlists">More tier lists</h2><div class="guide-grid">${others.map(listCard).join("")}</div></section><aside class="tierlist-app"><p>PlayCounter tracks how long you play, in every launcher, and has a tier list for your own library.</p><a class="text-link" href="/">See what it does <span aria-hidden="true">→</span></a></aside></main>`,
    graph: [
      {
        "@type": "ItemList",
        "@id": url(`${path}#games`),
        name: title,
        description: page.description,
        itemListOrder: "https://schema.org/ItemListUnordered",
        numberOfItems: list.games.length,
        itemListElement: list.games.map((game, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: game.displayName ?? game.name,
        })),
      },
      breadcrumbs([
        ["Home", "/"],
        ["Tier lists", "/tierlists/"],
        [title, path],
      ]),
    ],
  });
}

/* A player's shared list (/l/<token>). There is no finished file for it: the
   small function in website-api fills in what the link shows. %%NAMES%% are
   its placeholders. */
const sharePath = "/l/%%TOKEN%%";

function sharedListPage() {
  return shell({
    title: "%%TITLE%%",
    description: "%%DESCRIPTION%%",
    path: sharePath,
    noindex: true,
    head: boardFiles,
    body: `<main id="main" class="wrap tierlist-page"><header class="tierlist-shared"><p class="eyebrow">A player’s tier list</p><h1 data-list-title dir="auto">%%TITLE%%</h1></header><div id="tierlist"><p class="tierlist-loading">Loading the board…</p><noscript><p>Ranking the games needs JavaScript. The games are listed below.</p></noscript></div><script type="application/json" id="tierlist-data">%%DATA%%</script><section class="tierlist-games" aria-labelledby="tierlist-games"><h2 id="tierlist-games">The games on this list</h2><ul>%%GAMES%%</ul></section><section class="related" aria-labelledby="more-tierlists"><h2 id="more-tierlists">Tier lists by PlayCounter</h2><div class="guide-grid">${tierLists.map(listCard).join("")}</div></section><aside class="tierlist-app"><p>Make your own list in PlayCounter, the free app that tracks how long you play. Paste this page’s address there to start with these games.</p><a class="text-link" href="/">See what it does <span aria-hidden="true">→</span></a></aside></main>`,
  });
}

function noSharedList() {
  return shell({
    title: "Nothing here | PlayCounter",
    description: "This link opens nothing.",
    path: "/l/",
    noindex: true,
    body: `<main id="main" class="wrap not-found">${animatedMark("", 120)}<p class="eyebrow">Shared tier list</p><h1>This link opens nothing.</h1><p>It was turned off or never existed. Ask whoever sent it for a new one, or rank one of our lists.</p><div class="hero-actions"><a class="button" href="/tierlists/">Tier lists</a><a class="button secondary" href="/">PlayCounter home</a></div></main>`,
  });
}

/** What website-api needs, beside landing/. */
export function sharePages() {
  const pages = "../website-api/pages";
  return new Map([
    [`${pages}/list.html`, sharedListPage()],
    [`${pages}/nothing.html`, noSharedList()],
    [
      `${pages}/headers.json`,
      `${JSON.stringify(
        {
          ...globalHeaders,
          "Content-Security-Policy": boardPolicy,
          "X-Robots-Tag": "noindex",
        },
        null,
        2,
      )}\n`,
    ],
  ]);
}

function legalPage(name) {
  const content = readFileSync(
    resolve(root, `scripts/landing/legal/${name}.html`),
    "utf8",
  ).trim();
  const pages = {
    datenschutz: {
      title: "Datenschutzerklärung / Privacy Policy | PlayCounter",
      description:
        "Privacy policy for the PlayCounter website and desktop app: local history, game matching, imports, emulator detection and installation presence.",
    },
    nutzungsbedingungen: {
      title: "Nutzungsbedingungen / Terms of Use | PlayCounter",
      description:
        "Terms of use for the optional PlayCounter account and the community game list.",
    },
    impressum: {
      title: "Impressum / Legal Notice | PlayCounter",
      description:
        "Legal notice, operator and contact information for PlayCounter.",
    },
  };
  return shell({
    ...pages[name],
    path: `/${name}`,
    lang: "de",
    body: `<main id="main" class="article-wrap legal article-body">${content}</main>`,
  });
}

function notFound() {
  return shell({
    title: "Page not found | PlayCounter",
    description:
      "This page is no longer available. Browse the current PlayCounter features and practical playtime guides.",
    path: "/404",
    noindex: true,
    body: `<main id="main" class="wrap not-found">${animatedMark("", 120)}<p class="eyebrow">404 · Page not found</p><h1>This page isn’t here.</h1><p>The clock is still running, though. Find the app on the homepage, or browse the playtime guides.</p><div class="hero-actions"><a class="button" href="/">PlayCounter home</a><a class="button secondary" href="/guides/">Browse guides</a></div></main>`,
  });
}

const globalHeaders = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  "X-Frame-Options": "DENY",
};
const boardPolicy =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://images.igdb.com data: blob:; font-src 'self' data:; connect-src 'self' data: https://images.igdb.com https://api.playcounter.app https://app-playcounter-api-test.azurewebsites.net; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export function buildOutputs() {
  const outputs = new Map([
    ["index.html", home()],
    ["guides/index.html", guideIndex()],
    ["datenschutz.html", legalPage("datenschutz")],
    ["nutzungsbedingungen.html", legalPage("nutzungsbedingungen")],
    ["impressum.html", legalPage("impressum")],
    ["404.html", notFound()],
  ]);
  for (const guide of guides)
    outputs.set(`${guide.slug}/index.html`, guidePage(guide));
  outputs.set("tierlists/index.html", listIndex());
  for (const entry of tierLists)
    outputs.set(`tierlists/${entry.slug}/index.html`, listPage(entry));
  // Every edition stays: a result link names the one it was made with.
  for (const { slug, edition, list } of editions)
    outputs.set(
      `tierlists/${slug}/v${edition}.json`,
      `${JSON.stringify(list)}\n`,
    );
  // The homepage changes with each release, the guide index with each guide.
  const pages = [
    ["/", latestDate(site.reviewed, site.releaseDate)],
    ["/guides/", latestDate(...guides.map(guideDate))],
    ...guides.map((guide) => [`/${guide.slug}/`, guideDate(guide)]),
    ["/tierlists/", latestDate(...tierLists.map(({ page }) => page.updated))],
    ...tierLists.map(({ slug, page }) => [
      `/tierlists/${slug}/`,
      page.updated,
    ]),
    ["/datenschutz", site.reviewed],
    ["/nutzungsbedingungen", site.reviewed],
    ["/impressum", site.reviewed],
  ];
  outputs.set(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(([path, modified]) => `  <url><loc>${url(path)}</loc><lastmod>${modified}</lastmod></url>`).join("\n")}\n</urlset>\n`,
  );
  outputs.set(
    "llms.txt",
    `# PlayCounter\n\n> ${site.description}\n\n- Public Windows release: ${site.version}${site.releaseDate ? `, published ${site.releaseDate}` : ""}. ${site.steamStatus}: ${site.steam}. ${site.linuxStatus}: not released yet. ${site.iphoneStatus}: a companion that shows the library and history of the PlayCounter account, not released yet\n- Free desktop app; no PlayCounter account required. Desktop source is MIT-licensed. The current production API is private.\n- Optional PlayCounter account, made in the app (Settings → Account): the library is the same on every PC of the account, it has a profile with a player card to share, signing in as a guest on someone else's PC leaves nothing behind there, and PCs can be named so My History shows where a session was played. Sign-in is by email code. The website cannot create an account.\n- Automatic tracking follows recognized running games, regardless of launcher. Unknown or ambiguous games can be reviewed locally in Discovered.\n- Imports: Steam (local account files, with playtime), Xbox (optional Microsoft sign-in; playtime availability varies by game), Epic Games (optional Epic sign-in with the playtime Epic recorded, or installed games without sign-in and without playtime), GOG (optional GOG sign-in with the playtime GOG recorded, or installed games without sign-in and without playtime), PlayStation (optional PlayStation sign-in with the PS5 and PS4 playtime Sony recorded; while the app runs, games started on the console appear as live sessions), Nintendo (optional Nintendo Account sign-in with the playtime Nintendo recorded for Nintendo Switch and Switch 2 games; while the app runs, the totals are read again about once an hour; no live sessions) and Battle.net (optional: installed games or account sign-in, game list only, no historical playtime; Battle.net games are tracked without it).\n- Imported and adjusted totals do not recreate sessions. For a matched game, the displayed total starts from the higher of the time PlayCounter tracked and the sum of the imported launcher totals, counting each launcher once; sessions played after the import are added on top, and so is a manual adjustment. PlayStation and Nintendo playtime is console play, so it is added to that total instead.\n- Earlier hours from launchers without a playtime import can be set with Adjust total playtime; a single missed session can be logged with its length and end time. For play away from the PC (a console, another computer), a manual timer on the game counts a session until it is stopped.\n- Game details show achievements from Steam, Xbox, Epic Games and GOG, PlayStation trophies, how long a game takes to beat (times from IGDB players) against the player's own progress, and media: the player's own screenshots, linked pictures, video clips (.mp4, .mkv, .webm) and capture folders such as GeForce or OBS (linked, not copied), and pictures from IGDB.\n- While playing: a live timer on the game, pause and resume (optionally by itself when the player steps away), counters per game (deaths, bosses or anything else; counted with a key, a controller combo or in the app, and editable later on a session in My History), splitting the running session or starting the next playthrough without closing the game, and a screenshot key that saves a picture of the game window to the Pictures folder, shown on the session it was taken in. Pictures can be marked up with arrows, circles, numbers and stickers and get a caption, both saved in the picture file; a second key opens a new picture over the game to mark it up, and a third shows the game's pictures over the game. Screenshots work with HDR on: the HDR picture is converted to a normal JPEG with its highlights compressed instead of cut off. A break reminder can pop up every 30 minutes to 4 hours of play. Pause, counters, screenshots, session notes and Quick add have hotkeys that work inside the game.\n- My History: every session with its date and length; totals for any dates (months, weeks, days or a picked range) compared with the time before; highlights such as the longest session, the best streak and the most played game; charts, a calendar and top games. Sessions can be edited, split and combined, and each session can carry a note.\n- Dedicated per-game detection for ${emulatorCount} emulators: ${emulatorNames()}. RetroArch and Mesen cover several consoles. Recognition depends on exposed game identifiers, files or titles.\n- Recompiled games, decompilations and fan-made PC ports run as normal Windows programs and are tracked like any other game. One that is not recognized yet appears in Discovered and is tracked once the player matches it with its game or adds it under a name of their own. Sessions matched to the same game share one total, whether played in an emulator or as a PC port. PlayCounter does not provide or link games, ROMs or ports.\n- Tier lists: rank games from S to F on the Tier list page, make own lists with their own tiers and games, or fill in the Official Lists in the app or on the website. A list can be shared as a picture, or as a link with a PlayCounter account; others can rank the same games and compare.\n- Library and backlog: covers, grid and list views, search, sorting (most played, last played, recently added, tier, shortest main story, IGDB rating), shelves (also shelves that hide their games), a status per game (In progress, Endless, On hold, Finished, 100% completed, DLC / Updates left, Want to play, Want to replay, Not planned, Dropped), S to F tiers, and custom covers and banners (picked from SteamGridDB, uploaded or pasted). Light and dark themes.\n- Playthroughs and milestones: playthroughs for every game (for example New Game+ or a speedrun), each with its own playtime, note and a timeline of sessions, notes and media, and PlayCounter's own trophies for lifetime hours, monthly quests and a ladder per game.\n- Adding and starting games: launcher installs join the library on their own after a first import; watched folders add games outside any launcher; a game can be added by title or IGDB ID, also from a Quick add hotkey. An optional Play button starts games from PlayCounter with mouse, keyboard or controller, through their launcher or from their file, with startup arguments if needed; a running game can be stopped or force-stopped. Console mode is a full-screen view with big covers for a TV and a controller.\n- Memory lane: pick a console or the PC and the years played on it, then go through its best-known games and mark the ones played; they join the library, with hours if the player remembers them.\n- Playtimes can be hidden behind dots (all of them, or all except the running session), for a stream for example; PlayCounter keeps counting.\n- Software: optionally counts how long apps such as Discord or Spotify run, on a Software page apart from games.\n- Backups: automatic weekly or daily backups on the PC or in a chosen folder, plus export and import to move to another PC.\n- Help & guides inside the app: step-by-step guides that use sample games.\n- Recorded sessions and history stay on the PC. Matching, metadata, updates and pseudonymous installation presence use online services; optional imports have additional data flows.\n- App languages: ${site.languages.join(", ")}.\n\n## Official pages\n\n- [Features, imports and download](${url("/")})\n- [Guides](${url("/guides/")})\n- [Playtime totals](${url("/total-playtime-across-all-launchers/")})\n- [Set a game's total playtime](${url("/adjust-total-playtime/")})\n- [Battle.net and World of Warcraft](${url("/check-playtime-battle-net/")})\n- [Tracking World of Warcraft: Forever](${url("/track-playtime-wow-forever/")})\n- [Epic Games import](${url("/check-playtime-epic-games/")})\n- [GOG import](${url("/check-playtime-gog-galaxy/")})\n- [PS5 playtime and PlayStation import](${url("/check-playtime-ps5/")})\n- [Nintendo Switch playtime and Nintendo import](${url("/check-playtime-nintendo-switch/")})\n- [Tier lists to fill in and compare, without an account](${url("/tierlists/")}): ${tierLists.map(({ list }) => inEnglish(list.title)).join(", ")}\n- [Tracking recompiled games and PC ports](${url("/track-playtime-recompiled-games/")})\n- [One total for console, emulator and PC port](${url("/same-game-console-emulator-pc-port/")})\n- [Which games are recognized](${url("/supported-games/")})\n- [Emulator support](${url("/playtime-tracker-for-emulators/")})\n- [Privacy policy](${url("/datenschutz#en")})\n- [Download verification and source](${url("/is-playcounter-safe/")})\n- [Public desktop source](${site.repository})\n- [Current releases](${site.releases})\n`,
  );
  // Azure treats /path and /path/ as duplicate routes. Emit one rule and let
  // trailingSlash: "auto" normalize file and directory URLs.
  const redirects = Object.entries(mergedPages).flatMap(([slug, destination]) =>
    ["", "/index", "/index.html", ".html"].map((suffix) => ({
      route: `/${slug}${suffix}`,
      redirect: destination,
      statusCode: 301,
    })),
  );
  // SWA's /index.html rules also match the directory itself. Redirect the
  // extensionless alias instead, after SWA's built-in HTML normalization.
  const aliases = [
    "index",
    ...[
      "guides",
      ...guides.map((guide) => guide.slug),
      "tierlists",
      ...tierLists.map(({ slug }) => `tierlists/${slug}`),
    ].map((slug) => `${slug}/index`),
  ];
  const config = {
    trailingSlash: "auto",
    routes: [
      ...["datenschutz", "nutzungsbedingungen", "impressum"].flatMap((name) => [
        { route: `/${name}`, rewrite: `/${name}.html` },
        { route: `/${name}.html`, redirect: `/${name}`, statusCode: 301 },
      ]),
      ...redirects,
      ...aliases.map((alias) => ({
        route: `/${alias}`,
        redirect: alias === "index" ? "/" : `/${alias.slice(0, -6)}/`,
        statusCode: 301,
      })),
      {
        route: "/images/*",
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
      },
      {
        route: "/fonts/*",
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
      },
      {
        route: "/videos/*",
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
      },
      {
        route: "/brands/*",
        headers: { "Cache-Control": "public, max-age=604800" },
      },
      {
        route: "/styles.css",
        headers: { "Cache-Control": "public, max-age=3600, must-revalidate" },
      },
      {
        route: "/site.js",
        headers: { "Cache-Control": "public, max-age=3600, must-revalidate" },
      },
      // The library in a browser (docs/web-library-plan.md), built from
      // apps/desktop by pnpm web:build into landing/me. Its files carry their
      // hash in the name; the page runs only its own scripts, talks only to
      // the API (prod, or test on test.playcounter.app) and is never indexed.
      {
        route: "/me/assets/*",
        headers: { "Cache-Control": "public, max-age=31536000, immutable" },
      },
      {
        route: "/me/*",
        headers: {
          "Content-Security-Policy":
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; font-src 'self' data:; connect-src https://api.playcounter.app https://app-playcounter-api-test.azurewebsites.net; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
          "X-Robots-Tag": "noindex",
        },
      },
      // The Official Lists: the board runs only the site's own scripts, reads
      // covers from IGDB (also as data, for the picture to share) and tells
      // the API two counts. Its script and stylesheet keep their names, so
      // they are asked for anew like the pages.
      {
        route: "/tierlists/*",
        headers: {
          "Content-Security-Policy": boardPolicy,
        },
      },
      { route: "/l/*", rewrite: "/api/share", methods: ["GET", "HEAD"] },
    ],
    responseOverrides: { 404: { rewrite: "/404.html", statusCode: 404 } },
    mimeTypes: { ".mp4": "video/mp4", ".webm": "video/webm" },
    globalHeaders,
    platform: { apiRuntime: "node:22" },
  };
  outputs.set(
    "staticwebapp.config.json",
    `${JSON.stringify(config, null, 2)}\n`,
  );
  outputs.set(
    "robots.txt",
    `User-agent: *\nAllow: /\n\nSitemap: ${url("/sitemap.xml")}\n`,
  );
  outputs.set(
    "styles.css",
    readFileSync(resolve(root, "scripts/landing/styles.css"), "utf8"),
  );
  outputs.set(
    "site.js",
    readFileSync(resolve(root, "scripts/landing/site.js"), "utf8"),
  );
  for (const asset of [
    "playcounter-mark.svg",
    "playcounter-mark-small.svg",
    "playcounter-wordmark-on-dark.svg",
    "playcounter-wordmark-on-light.svg",
    "playcounter-loader.svg",
    "playcounter-loader-static.svg",
    "Bricolage-Grotesque-OFL.txt",
  ]) {
    outputs.set(
      `brands/${asset}`,
      readFileSync(resolve(root, `apps/desktop/public/brand/${asset}`), "utf8"),
    );
  }
  return outputs;
}

export const removedHtml = [...Object.keys(mergedPages), ...retiredPages].map(
  (slug) => `${slug}/index.html`,
);

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const outputs = new Map([...buildOutputs(), ...sharePages()]);
  if (process.argv.includes("--check")) {
    const stale = [...outputs].filter(([path, content]) => {
      try {
        return (
          readFileSync(resolve(root, "landing", path), "utf8").replaceAll(
            "\r\n",
            "\n",
          ) !== content.replaceAll("\r\n", "\n")
        );
      } catch {
        return true;
      }
    });
    if (stale.length)
      throw new Error(
        `Generated landing files are out of date. Run node scripts/landing/build.mjs.\n${stale.map(([path]) => path).join("\n")}`,
      );
    console.log(`Generated output is current (${outputs.size} files).`);
  } else {
    for (const [path, content] of outputs) {
      const destination = resolve(root, "landing", path);
      mkdirSync(dirname(destination), { recursive: true });
      writeFileSync(destination, content);
    }
    console.log(`Built ${outputs.size} static files in landing/ and website-api/.`);
  }
}
