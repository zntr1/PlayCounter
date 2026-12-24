import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/* The Official Lists (playcounter.app/tierlists/), one file per list and
   edition: tierlists/<list>.v<edition>.json. README.md says how to add or
   change one. The board on the page is built from apps/desktop. */

const directory = resolve(dirname(fileURLToPath(import.meta.url)), "tierlists");

export const editions = readdirSync(directory)
  .filter((file) => /^[a-z0-9-]+\.v\d+\.json$/.test(file))
  .map((file) => {
    const entry = JSON.parse(readFileSync(resolve(directory, file), "utf8"));
    const { id, edition } = entry.list.origin;
    if (file !== `${id}.v${edition}.json`)
      throw new Error(`${file} holds edition ${edition} of ${id}`);
    return { ...entry, slug: id, edition };
  });

/** Every list in its newest edition, in the order the overview shows. */
export const tierLists = editions
  .filter(
    (entry) =>
      !editions.some(
        (other) => other.slug === entry.slug && other.edition > entry.edition,
      ),
  )
  .sort((left, right) => left.order - right.order);

/** What result links name by its place: the games and the tiers. */
export const fingerprint = ({ list }) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        list.tiers.map((tier) => tier.id),
        list.games.map((game) => game.igdbId),
      ]),
    )
    .digest("hex")
    .slice(0, 16);

/** The fingerprint of every published edition. */
export const published = JSON.parse(
  readFileSync(resolve(directory, "published.json"), "utf8"),
);
