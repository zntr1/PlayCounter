/* The automatic banner: a wall of the player's own covers, sharp and turned
   a little (docs/profile-redesign-mockups.html). Drawn once into a picture,
   so the shell can run it on behind the title bar like any banner art. */

/** The picture's size and its tiles, in pixels; the angle in degrees. */
export const WALL = {
  width: 2400,
  height: 900,
  tileWidth: 150,
  tileHeight: 200,
  gap: 16,
  angle: -7,
} as const;

/** A tile in the turned grid, whose middle is the picture's middle. */
export type WallTile = {
  row: number;
  column: number;
  x: number;
  y: number;
  cover: string;
};

/** The same library shuffles the same way every time. */
function shuffled(items: readonly string[]) {
  let seed = items.length * 7919 + 23;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const list = [...items];
  for (let index = list.length - 1; index > 0; index--) {
    const other = Math.floor(next() * (index + 1));
    [list[index], list[other]] = [list[other], list[index]];
  }
  return list;
}

/**
 * Where each cover goes: rows of tiles, large enough to cover the whole
 * picture once turned. Each cover once while there are enough of them; a
 * small library repeats its covers, never next to or above the same one.
 * Null without any cover.
 */
export function wallPlan(
  covers: readonly string[],
): { tiles: WallTile[] } | null {
  // Sorted first: playing changes the library's order, not its wall.
  const distinct = shuffled([...new Set(covers.filter(Boolean))].sort());
  if (distinct.length === 0) return null;
  const turn = (Math.abs(WALL.angle) * Math.PI) / 180;
  // The picture's outline, seen from the turned grid, plus a tile around it.
  const spanX = WALL.width * Math.cos(turn) + WALL.height * Math.sin(turn);
  const spanY = WALL.width * Math.sin(turn) + WALL.height * Math.cos(turn);
  const stepX = WALL.tileWidth + WALL.gap;
  const stepY = WALL.tileHeight + WALL.gap;
  const columns = Math.ceil(spanX / stepX) + 1;
  const rows = Math.ceil(spanY / stepY) + 1;
  // Moving each row on by one more cover keeps a cover off the one above.
  const rowStep =
    distinct.length > 1 && columns % distinct.length === 0
      ? columns + 1
      : columns;
  const left = -(columns * stepX - WALL.gap) / 2;
  const top = -(rows * stepY - WALL.gap) / 2;
  const tiles: WallTile[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      tiles.push({
        row,
        column,
        x: left + column * stepX,
        y: top + row * stepY,
        cover: distinct[(row * rowStep + column) % distinct.length],
      });
  return { tiles };
}

/** A cover the canvas may read: hosts that allow it (IGDB, Steam, the
 *  app's own files) load; others are left out of the wall. */
function loadCover(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = window.setTimeout(() => resolve(null), 8000);
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    image.src = url;
  });
}

/** Draws `image` into the box like `object-fit: cover`. */
function drawCovering(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.max(
    width / image.naturalWidth,
    height / image.naturalHeight,
  );
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  context.drawImage(
    image,
    (image.naturalWidth - sourceWidth) / 2,
    (image.naturalHeight - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    x,
    y,
    width,
    height,
  );
}

/**
 * The wall as a picture (an object URL), or null when nothing could be
 * drawn: no covers, no canvas, or no cover the canvas may read.
 */
export async function buildCoverWall(
  covers: readonly string[],
): Promise<string | null> {
  const plan = wallPlan(covers);
  if (!plan || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = WALL.width;
  canvas.height = WALL.height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const wanted = [...new Set(plan.tiles.map((tile) => tile.cover))];
  const loaded = new Map<string, HTMLImageElement>();
  await Promise.all(
    wanted.map(async (url) => {
      const image = await loadCover(url);
      if (image?.naturalWidth) loaded.set(url, image);
    }),
  );
  if (loaded.size === 0) return null;
  // A cover that did not load takes the next one that did.
  const usable = [...loaded.values()];
  context.fillStyle = "rgb(13 13 14)";
  context.fillRect(0, 0, WALL.width, WALL.height);
  context.save();
  context.translate(WALL.width / 2, WALL.height / 2);
  context.rotate((WALL.angle * Math.PI) / 180);
  // A little darker and calmer than the covers, as in the mockup: the
  // player's name and figures lie on it.
  context.filter = "saturate(0.9) brightness(0.74)";
  const radius = WALL.tileWidth * 0.06;
  plan.tiles.forEach((tile, index) => {
    const image = loaded.get(tile.cover) ?? usable[index % usable.length];
    context.save();
    context.beginPath();
    context.roundRect(tile.x, tile.y, WALL.tileWidth, WALL.tileHeight, radius);
    context.clip();
    drawCovering(
      context,
      image,
      tile.x,
      tile.y,
      WALL.tileWidth,
      WALL.tileHeight,
    );
    context.restore();
  });
  context.restore();
  try {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
    return blob ? URL.createObjectURL(blob) : null;
  } catch {
    // A cover read against its host's will taints the canvas.
    return null;
  }
}
