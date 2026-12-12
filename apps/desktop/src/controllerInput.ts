import type { MyGamesCardSize } from "@playcounter/core/ui/myGamesPresentation";

export type ControllerAction =
  | "reveal"
  | "toggleLibraryView"
  | "up"
  | "down"
  | "left"
  | "right"
  | "scroll"
  | "confirm"
  | "back"
  | "toggleFullscreen"
  | "stopGame"
  | "openDetails"
  | "previousTab"
  | "nextTab";

export type ControllerItemRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export function nextControllerIndex(
  rects: readonly ControllerItemRect[],
  current: number,
  action: Extract<ControllerAction, "up" | "down" | "left" | "right">,
  // Cards: with nothing to the side, Left and Right go on to the card before
  // or after in reading order. Settings controls stay put instead.
  { readingOrder = true }: { readingOrder?: boolean } = {},
) {
  if (rects.length === 0) return -1;
  if (current < 0 || current >= rects.length) return 0;
  const origin = center(rects[current]);
  let best = current;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let index = 0; index < rects.length; index += 1) {
    if (index === current) continue;
    const candidate = center(rects[index]);
    const dx = candidate.x - origin.x;
    const dy = candidate.y - origin.y;
    const inDirection =
      (action === "left" && dx < -1) ||
      (action === "right" && dx > 1) ||
      (action === "up" && dy < -1) ||
      (action === "down" && dy > 1);
    if (!inDirection) continue;
    const primary =
      action === "left" || action === "right" ? Math.abs(dx) : Math.abs(dy);
    const cross =
      action === "left" || action === "right" ? Math.abs(dy) : Math.abs(dx);
    // Keep navigation inside a natural directional cone. Without this, a
    // control in the header can steal Right from the final card in a row just
    // because it is technically a few pixels farther right.
    if (cross > primary * 1.75 + 80) continue;
    const score = primary + cross * 2.5;
    if (score < bestScore) {
      best = index;
      bestScore = score;
    }
  }
  if (!readingOrder) return best;
  if (best === current && action === "right" && current < rects.length - 1) {
    return current + 1;
  }
  if (best === current && action === "left" && current > 0) {
    return current - 1;
  }
  return best;
}

// View / Create cycles My Games through these. The list stays out: on a TV
// it shows too little, and from the list the button starts at Standard.
const CONTROLLER_LIBRARY_VIEWS: readonly MyGamesCardSize[] = [
  "grid",
  "large",
  "covers",
];

export function nextControllerLibraryView(view: MyGamesCardSize) {
  const index = CONTROLLER_LIBRARY_VIEWS.indexOf(view);
  return CONTROLLER_LIBRARY_VIEWS[
    (index + 1) % CONTROLLER_LIBRARY_VIEWS.length
  ]!;
}

export function isLeftmostVisualItem(
  rects: readonly ControllerItemRect[],
  current: number,
) {
  if (current < 0 || current >= rects.length) return false;
  const origin = rects[current];
  const originCenter = center(origin);
  return !rects.some((candidate, index) => {
    if (index === current) return false;
    const overlap =
      Math.min(origin.top + origin.height, candidate.top + candidate.height) -
      Math.max(origin.top, candidate.top);
    const sameRow = overlap > Math.min(origin.height, candidate.height) * 0.35;
    return sameRow && center(candidate).x < originCenter.x - 1;
  });
}

// A card clipped by only a few pixels at the viewport edge still counts as
// the top visible row rather than skipping to the row below it.
const VISIBLE_EDGE_TOLERANCE_PX = 16;

export function isControllerItemVisible(
  item: ControllerItemRect,
  container: ControllerItemRect,
) {
  if (container.height <= 0 || item.height <= 0) return true;
  const viewTop = container.top;
  const viewBottom = container.top + container.height;
  const itemTop = item.top;
  const itemBottom = item.top + item.height;
  const overlap = Math.min(itemBottom, viewBottom) - Math.max(itemTop, viewTop);
  if (overlap <= 0) return false;
  return overlap >= Math.min(item.height, container.height) * 0.5;
}

export function firstVisibleControllerIndex(
  rects: readonly ControllerItemRect[],
  container: ControllerItemRect,
) {
  if (rects.length === 0) return -1;
  if (container.height <= 0) return 0;
  if (!rects.some((rect) => rect.height > 0)) return 0;

  const viewTop = container.top;
  const viewBottom = container.top + container.height;

  // 1. First item fully inside the scroll viewport (with a small edge tolerance).
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]!;
    if (rect.height <= 0) continue;
    const tolerance = Math.min(VISIBLE_EDGE_TOLERANCE_PX, rect.height * 0.1);
    const bottom = rect.top + rect.height;
    if (rect.top >= viewTop - tolerance && bottom <= viewBottom + tolerance) {
      return index;
    }
  }

  // 2. First item at least half visible (e.g. a short window or mid-row scroll).
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]!;
    if (rect.height <= 0) continue;
    if (isControllerItemVisible(rect, container)) {
      return index;
    }
  }

  // 3. Any item overlapping the viewport at all (largest overlap wins; ties
  //    keep the first item in reading order, i.e. leftmost on that row).
  let bestOverlapIndex = -1;
  let bestOverlap = 0;
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]!;
    if (rect.height <= 0) continue;
    const overlap =
      Math.min(rect.top + rect.height, viewBottom) -
      Math.max(rect.top, viewTop);
    if (overlap > bestOverlap + 1) {
      bestOverlap = overlap;
      bestOverlapIndex = index;
    }
  }
  if (bestOverlapIndex >= 0) return bestOverlapIndex;

  // 4. Nothing overlaps the viewport: pick the first item of the closest row.
  let nearestIndex = 0;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]!;
    if (rect.height <= 0) continue;
    const bottom = rect.top + rect.height;
    const distance =
      bottom <= viewTop ? viewTop - bottom : rect.top - viewBottom;
    if (distance < nearestDistance - 1) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  }
  return nearestIndex;
}

function center(rect: ControllerItemRect) {
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}
