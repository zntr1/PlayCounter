import type { ShowcaseBlock } from "@playcounter/core/account/profile";

/* The showcase fills every row (docs/profile-redesign-mockups.html, A): a
   row holds as many blocks as fit, the favorite game takes two places, and a
   block never stands alone after a row of three. A block alone otherwise
   takes the whole width. */

/** A block's place is 380 px wide, with 16 px between places. */
const PLACE = 380;
const GAP = 16;

/** How many blocks fit in a row of this width; at least one. */
export function showcasePlaces(width: number) {
  return Math.max(1, Math.floor((width + GAP) / (PLACE + GAP)));
}

/** The blocks in rows of `places` places. */
export function showcaseRows(
  blocks: readonly ShowcaseBlock[],
  places: number,
): ShowcaseBlock[][] {
  const size = (block: ShowcaseBlock) =>
    block === "favorite" && places >= 2 ? 2 : 1;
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
  if (last && before && last.length === 1 && before.length >= 3)
    last.unshift(before.pop()!);
  return rows;
}
