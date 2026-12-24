/* The page of a player's shared list, playcounter.app/l/<token>. Discord and
   the like run no script, so title and number of games have to be in the
   answer itself. The pages around it are made by scripts/landing/build.mjs;
   what the link shows comes from the API. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

const file = (name) => readFileSync(join(__dirname, "pages", name), "utf8");
const listPage = file("list.html");
const nothingPage = file("nothing.html");
// The headers of staticwebapp.config.json don't reach a function's answer.
const headers = JSON.parse(file("headers.json"));

const apiOf = (host) =>
  process.env.VITE_PLAYCOUNTER_API_URL ||
  (host === "test.playcounter.app"
    ? "https://app-playcounter-api-test.azurewebsites.net"
    : "https://api.playcounter.app");

const escaped = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function fill(token, share) {
  const list = share?.list;
  const count = list?.games.length;
  const games = count === 1 ? "1 game" : `${count} games`;
  const values = {
    TOKEN: token,
    TITLE: escaped(list?.title ?? "A shared tier list"),
    DESCRIPTION: !list
      ? "Somebody shared a tier list. Rank the games yourself and compare."
      : share.places
        ? `A tier list with ${games}. Rank them yourself and compare.`
        : `${games} to rank. Put them into tiers and compare with your friends.`,
    GAMES: (list?.games ?? [])
      .map(
        ({ name, year }) =>
          `<li>${escaped(name)}${year ? ` <span>${Number(year)}</span>` : ""}</li>`,
      )
      .join(""),
    DATA: share ? JSON.stringify(share).replaceAll("<", "\\u003c") : "",
  };
  // In one go: a title can't bring a placeholder of its own.
  return listPage.replace(/%%([A-Z]+)%%/g, (_, name) => values[name]);
}

const answer = (status, body) => ({
  status,
  headers: {
    ...headers,
    "Content-Type": "text/html; charset=utf-8",
    // A link that was turned off has to be gone at once.
    "Cache-Control": "no-store",
  },
  body,
});

/** One neutral page for a link that is off, blocked or never was. When the API
 *  doesn't answer, the page comes without the list and asks again itself. */
async function sharePage(address, request = fetch) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return answer(404, nothingPage);
  }
  const token = /^\/l\/([a-km-np-z2-9]{20})\/?$/.exec(url.pathname)?.[1];
  if (!token) return answer(404, nothingPage);
  let share = null;
  try {
    const response = await request(
      `${apiOf(url.hostname)}/api/shares/${token}`,
      { signal: AbortSignal.timeout(6_000) },
    );
    if (response.status === 404) return answer(404, nothingPage);
    if (response.ok) share = await response.json();
  } catch {
    // The page asks itself.
  }
  return answer(200, fill(token, share));
}

module.exports = { sharePage };
