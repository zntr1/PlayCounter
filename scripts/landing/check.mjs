import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve, relative } from "node:path";
import { buildOutputs, guides, removedHtml, root } from "./build.mjs";
import { site, mergedPages, retiredPages } from "./site.mjs";
import { editions, fingerprint, published } from "./tierlists.mjs";
import { sharePage } from "../../website-api/page.js";

const directory = resolve(root, "landing");
const outputs = buildOutputs();
const expectedHtml = [...outputs.keys()].filter((path) =>
  path.endsWith(".html"),
);
// landing/me is the library in a browser, built from apps/desktop (pnpm
// web:build), not a page of this site.
const actualHtml = readdirSync(directory, { recursive: true })
  .filter((path) => path.endsWith(".html"))
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => !path.startsWith("me/"));
assert.deepEqual(
  actualHtml.sort(),
  expectedHtml.sort(),
  "HTML inventory differs from the reviewed page list",
);
for (const path of removedHtml)
  assert(
    !existsSync(resolve(directory, path)),
    `Retired content still exists: ${path}`,
  );

const decode = (value) =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'");
const attribute = (tag, name) =>
  decode(tag.match(new RegExp(`\\b${name}="([^"]*)"`, "i"))?.[1] ?? "");
const tags = (html, name) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map(
    (match) => match[0],
  );
const metadata = (html, key) =>
  tags(html, "meta").find(
    (tag) =>
      attribute(tag, "name") === key || attribute(tag, "property") === key,
  );
const content = (html, key) => attribute(metadata(html, key) ?? "", "content");
const canonicalPath = (path) =>
  path === "index.html"
    ? "/"
    : path.endsWith("/index.html")
      ? `/${path.slice(0, -10)}`
      : `/${path.slice(0, -5)}`;
const files = new Map(expectedHtml.map((path) => [canonicalPath(path), path]));
const titles = new Set();
const descriptions = new Set();
const incoming = new Map();
// The web library has its own build, so the local file checks skip /me/.
const signIn = /<a\b[^>]*\bhref="\/me\/"/;
let checkedLinks = 0;

for (const path of expectedHtml) {
  const html = readFileSync(resolve(directory, path), "utf8");
  const canonical = canonicalPath(path);
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  assert(title && !titles.has(title), `Missing or duplicate title: ${path}`);
  titles.add(title);
  const description = content(html, "description");
  assert(
    description && !descriptions.has(description),
    `Missing or duplicate description: ${path}`,
  );
  descriptions.add(description);
  assert.equal(
    (html.match(/<h1(?:\s|>)/g) ?? []).length,
    1,
    `Expected one main heading: ${path}`,
  );
  assert(html.includes('<main id="main"'), `Missing main landmark: ${path}`);
  assert.match(
    html.match(/<div class="nav-actions">.*?<\/div>/s)?.[0] ?? "",
    signIn,
    `Missing desktop sign-in link: ${path}`,
  );
  assert.match(
    html.match(/<nav aria-label="Mobile">.*?<\/nav>/s)?.[0] ?? "",
    signIn,
    `Missing mobile sign-in link: ${path}`,
  );
  if (path === "index.html")
    assert.match(
      html.match(/<section id="account".*?<\/section>/s)?.[0] ?? "",
      signIn,
      "Missing homepage account sign-in link",
    );
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, new Set(ids).size, `Duplicate fragment ID: ${path}`);
  const noindex = content(html, "robots").includes("noindex");
  assert.equal(
    noindex,
    path === "404.html",
    `Unexpected indexing directive: ${path}`,
  );
  if (!noindex) {
    const link = tags(html, "link").find(
      (tag) => attribute(tag, "rel") === "canonical",
    );
    assert.equal(
      attribute(link ?? "", "href"),
      `${site.origin}${canonical}`,
      `Wrong canonical: ${path}`,
    );
    assert.equal(
      content(html, "og:url"),
      `${site.origin}${canonical}`,
      `Wrong Open Graph URL: ${path}`,
    );
    const blocks = [
      ...html.matchAll(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
      ),
    ];
    assert(blocks.length, `Missing structured data: ${path}`);
    for (const [, json] of blocks) {
      const data = JSON.parse(json);
      assert.equal(data["@context"], "https://schema.org");
      assert(
        data["@graph"].every((node) => node["@type"] !== "FAQPage"),
        "Retired FAQ rich-result markup returned",
      );
      for (const node of data["@graph"]) {
        if (node["@type"] === "SoftwareApplication") {
          assert.equal(node.softwareVersion, site.version);
          assert.equal(node.downloadUrl, site.download);
          assert.equal(node.offers.price, "0");
        }
      }
    }
  }
  assert.equal(content(html, "og:title"), decode(title));
  assert.equal(content(html, "og:description"), description);
  assert.equal(content(html, "twitter:description"), description);
  for (const property of ["og:image", "twitter:image"]) {
    const image = new URL(content(html, property));
    assert.equal(image.origin, site.origin);
    assert(
      existsSync(resolve(directory, `.${image.pathname}`)),
      `Missing social image: ${path}`,
    );
  }
  for (const img of tags(html, "img")) {
    assert(/\balt="/.test(img), `Image has no alt attribute: ${path}`);
    assert(
      +attribute(img, "width") > 0 && +attribute(img, "height") > 0,
      `Missing image dimensions: ${path}`,
    );
  }
  // Videos: the poster, every source and the preview loop site.js swaps in.
  for (const tag of [
    ...tags(html, "video"),
    ...tags(html, "source"),
    ...tags(html, "div").filter((div) => div.includes("data-preview-")),
  ]) {
    for (const name of [
      "src",
      "poster",
      "data-preview-webm",
      "data-preview-mp4",
    ]) {
      const value = attribute(tag, name);
      if (!value) continue;
      assert(
        value.startsWith("/videos/") &&
          existsSync(resolve(directory, `.${value}`)),
        `Missing video file ${value} in ${path}`,
      );
    }
  }
  for (const tag of [
    ...tags(html, "a"),
    ...tags(html, "link"),
    ...tags(html, "img"),
    ...tags(html, "script"),
  ]) {
    const value = attribute(tag, "href") || attribute(tag, "src");
    if (!value || /^(mailto:|data:)/.test(value)) continue;
    const target = new URL(value, `${site.origin}${canonical}`);
    if (target.origin !== site.origin) {
      if (
        tag.startsWith("<script") ||
        tag.startsWith("<img") ||
        tag.startsWith("<link")
      )
        assert.fail(`Unexpected external resource: ${value}`);
      assert.equal(
        target.protocol,
        "https:",
        `Insecure external link: ${value}`,
      );
      continue;
    }
    assert(
      !value.includes(".html"),
      `Internal link uses HTML alias: ${value} in ${path}`,
    );
    // The library in a browser: pnpm web:build writes landing/me, after this
    // check has run. Its routes are in staticwebapp.config.json.
    if (target.pathname === "/me/") continue;
    // The board of the Official Lists: pnpm lists:build writes it later too.
    if (/^\/tierlists\/assets\/app\.(js|css)$/.test(target.pathname)) continue;
    const targetPage = files.get(target.pathname);
    const targetFile = targetPage ?? target.pathname.slice(1);
    const absolute = resolve(directory, targetFile);
    assert(
      !relative(directory, absolute).startsWith(".."),
      `Link escapes landing directory: ${value}`,
    );
    assert(existsSync(absolute), `Broken local link ${value} in ${path}`);
    if (target.hash && targetPage) {
      const targetHtml = readFileSync(absolute, "utf8");
      assert(
        targetHtml.includes(`id="${decodeURIComponent(target.hash.slice(1))}"`),
        `Broken fragment ${value} in ${path}`,
      );
    }
    if (targetPage && targetPage !== path && tag.startsWith("<a"))
      incoming.set(targetPage, (incoming.get(targetPage) ?? 0) + 1);
    checkedLinks++;
  }
  assert(
    !/v1-0-6|factor of two|most tools fail|cracked games|FAQPage/i.test(html),
    `Obsolete content found: ${path}`,
  );
}
for (const path of expectedHtml.filter((path) => path !== "404.html"))
  assert(incoming.has(path), `Orphaned page: ${path}`);
for (const guide of guides) {
  assert(guide.sources.length > 0, `Guide lacks sources: ${guide.slug}`);
  assert.equal(
    new Set(guide.sections.map((section) => section.id)).size,
    guide.sections.length,
  );
}
// Result links name a list's games and tiers by their place, so a published
// edition keeps both. A changed selection is a new edition.
assert.deepEqual(
  Object.fromEntries(
    editions.map((entry) => [
      `${entry.slug}.v${entry.edition}`,
      fingerprint(entry),
    ]),
  ),
  published,
  "The games or tiers of a published tier list changed, or an edition is missing in tierlists/published.json (scripts/landing/README.md)",
);
const sitemap = readFileSync(resolve(directory, "sitemap.xml"), "utf8");
const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((match) => match[1])
  .sort();
assert.deepEqual(
  locations,
  [...files.keys()]
    .filter((path) => path !== "/404")
    .map((path) => `${site.origin}${path}`)
    .sort(),
  "Sitemap does not match canonical pages",
);
const config = JSON.parse(
  readFileSync(resolve(directory, "staticwebapp.config.json"), "utf8"),
);
// Azure rejects routes that differ only by trailing slashes during deployment.
const normalizedRoutes = new Map();
for (const { route } of config.routes) {
  const normalized = route.replace(/\/+$/, "") || "/";
  assert(
    !normalizedRoutes.has(normalized),
    `Duplicate Azure route: ${route} conflicts with ${normalizedRoutes.get(normalized)} (trailing slashes do not distinguish routes)`,
  );
  normalizedRoutes.set(normalized, route);
}
assert.equal(config.trailingSlash, "auto");
assert(
  !config.navigationFallback,
  "Unknown URLs must not return the homepage with HTTP 200",
);
assert.equal(config.responseOverrides["404"].statusCode, 404);
assert.equal(config.responseOverrides["404"].rewrite, "/404.html");
for (const name of ["datenschutz", "nutzungsbedingungen", "impressum"]) {
  const canonical = config.routes.find((route) => route.route === `/${name}`);
  assert.equal(
    canonical?.rewrite,
    `/${name}.html`,
    `Missing legal-page rewrite: ${name}`,
  );
  const alias = config.routes.find((route) => route.route === `/${name}.html`);
  assert.equal(alias?.statusCode, 301);
  assert.equal(alias.redirect, `/${name}`);
}
for (const [slug, destination] of Object.entries(mergedPages)) {
  for (const suffix of ["", "/index", "/index.html", ".html"]) {
    const route = config.routes.find(
      (item) => item.route === `/${slug}${suffix}`,
    );
    assert.equal(route?.statusCode, 301);
    assert.equal(route.redirect, destination);
  }
}
for (const slug of retiredPages)
  assert(
    !config.routes.some((route) => route.route.startsWith(`/${slug}`)),
    `Unrelated redirect for removed page: ${slug}`,
  );
assert(
  !config.routes.some((route) => route.route === "/index.html"),
  "SWA index.html rules also match / and can create a redirect loop",
);
assert.equal(
  config.routes.find((route) => route.route === "/index")?.redirect,
  "/",
);
// A player's shared list: what the function in website-api answers.
{
  const token = "abcdefghijkmnpqrstuv";
  const address = `${site.origin}/l/${token}`;
  const share = {
    kind: "tier-list",
    form: "result",
    list: {
      title: `</title><script>alert(1)</script> "%%DATA%%" $& 'x'`,
      tiers: [{ id: "1", name: "</script><b>S", color: "#fda4af" }],
      games: [{ igdbId: 1, name: "Doom <3", year: 1993 }],
    },
    places: [[0]],
  };
  const asked = [];
  const api = (status, body) => async (url) => {
    asked.push(url);
    return new Response(JSON.stringify(body), { status });
  };
  const page = await sharePage(`${address}?fbclid=1`, api(200, share));
  assert.equal(page.status, 200);
  assert.equal(asked.at(-1), `https://api.playcounter.app/api/shares/${token}`);
  assert.equal(content(page.body, "og:title"), share.list.title.replaceAll("<", "&lt;").replaceAll(">", "&gt;"));
  assert.match(content(page.body, "og:description"), /with 1 game\./);
  assert.equal(content(page.body, "og:url"), address);
  assert(existsSync(resolve(directory, `.${new URL(content(page.body, "og:image")).pathname}`)));
  assert(!page.body.includes("<script>alert") && !page.body.includes("<b>S"));
  assert(!page.body.includes("%%TOKEN") && !page.body.includes("%%GAMES"));
  assert.deepEqual(
    JSON.parse(page.body.match(/id="tierlist-data">([\s\S]*?)<\/script>/)[1]),
    share,
  );
  assert.match(page.body, /<li>Doom &lt;3 <span>1993<\/span><\/li>/);
  for (const [name, value] of [
    ["Cache-Control", "no-store"],
    ["X-Robots-Tag", "noindex"],
    ["X-Frame-Options", "DENY"],
    ["Content-Security-Policy", config.routes.find(({ route }) => route === "/tierlists/*").headers["Content-Security-Policy"]],
  ])
    assert.equal(page.headers[name], value, `Shared list without ${name}`);

  // Off, blocked and unknown look the same, and nothing else reaches the API.
  const gone = await sharePage(address, api(404, {}));
  assert.equal(gone.status, 404);
  const before = asked.length;
  for (const wrong of [`${site.origin}/l/nope`, `${site.origin}/api/share`, `${address}/x`, null, ""])
    assert.deepEqual(await sharePage(wrong, api(200, share)), gone);
  assert.equal(asked.length, before);
  assert(!gone.body.includes(token));

  // The test site asks the test API. Without an answer the page asks itself.
  const failed = await sharePage(`https://test.playcounter.app/l/${token}`, async (url) => {
    asked.push(url);
    throw new TypeError("offline");
  });
  assert.match(asked.at(-1), /^https:\/\/app-playcounter-api-test\./);
  assert.equal(failed.status, 200);
  assert.match(failed.body, /id="tierlist-data"><\/script>/);

  const route = config.routes.find(({ route }) => route === "/l/*");
  assert.equal(route.rewrite, "/api/share");
}
console.log(
  `Landing checks passed: ${files.size - 1} canonical pages, ${guides.length} sourced guides, ${checkedLinks} local links/assets, ${normalizedRoutes.size} unique Azure routes, metadata, schema, sitemap and retirement rules.`,
);
