import type { ShowcaseBlock } from "@playcounter/core/account/profile";

/* The showcase fills every row (docs/profile-redesign-mockups.html, A): a
   row holds as many blocks as fit, the favorite game takes two places, and a
   block never stands alone after a row of three. A block alone otherwise
   takes the whole width. A block the player set to "Full width" always has
   its row to itself (docs/profile-showcase-size-mockups.html). */

/** A block's place is 480 px wide, with 16 px between places: at most three
 *  in the page's 1,680 px, so the covers in them are not small. */
const PLACE = 480;
export const GAP = 16;

/** How many blocks fit in a row of this width; at least one. */
export function showcasePlaces(width: number) {
  return Math.max(1, Math.floor((width + GAP) / (PLACE + GAP)));
}

/** How many covers a row of this width shows: as many as fill it with none
 *  wider than `max`, and at least `least`. */
export function coversThatFit(
  width: number,
  max: number,
  gap: number,
  least = 1,
) {
  return Math.max(least, Math.ceil((width + gap) / (max + gap)));
}

/** The blocks in rows of `places` places; `wide` ones take a whole row. */
export function showcaseRows(
  blocks: readonly ShowcaseBlock[],
  places: number,
  wide: readonly ShowcaseBlock[] = [],
): ShowcaseBlock[][] {
  const size = (block: ShowcaseBlock) =>
    wide.includes(block) ? places : block === "favorite" && places >= 2 ? 2 : 1;
  const rows: ShowcaseBlock[][] = [];
  let row: ShowcaseBlock[] = [];
  let used = 0;
  for (const block of blocks) {
    if (row.length && used + size(block) > places) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(block);
    used += size(block);
  }
  if (row.length) rows.push(row);
  const last = rows.at(-1);
  const before = rows.at(-2);
  if (
    last &&
    before &&
    last.length === 1 &&
    before.length >= 3 &&
    !wide.includes(last[0])
  )
    last.unshift(before.pop()!);
  return rows;
}
