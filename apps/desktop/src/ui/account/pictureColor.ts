import { useEffect, useState } from "react";

/* The profile picture's main color (docs/profile-plan.md, "Color from the
   picture"): the ring around the picture and the title take it. Worked out
   on this PC from the cover drawn small into a canvas. A cover the canvas
   may not read (its host sends no CORS header) keeps the accent. */

/** "r g b" for the dark theme and for the light one. */
export type PictureColor = { dark: string; light: string };

function toHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function toRgb(h: number, s: number, l: number) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [r, g, b].map((value) => Math.round((value + m) * 255)).join(" ");
}

/**
 * The strongest hue of RGBA pixels: the hue band (10°) holding the most
 * colorful pixels, made light enough to read on each theme. Null for a
 * picture without color (grey, black, white).
 */
export function dominantColor(pixels: Uint8ClampedArray): PictureColor | null {
  const bands = Array.from({ length: 36 }, () => ({ weight: 0, hue: 0, sat: 0 }));
  for (let index = 0; index + 3 < pixels.length; index += 4) {
    if (pixels[index + 3] < 128) continue;
    const [h, s, l] = toHsl(pixels[index], pixels[index + 1], pixels[index + 2]);
    if (s < 0.25 || l < 0.15 || l > 0.88) continue;
    const weight = s * s;
    const band = bands[Math.floor(h / 10) % 36];
    band.weight += weight;
    band.hue += h * weight;
    band.sat += s * weight;
  }
  const best = bands.reduce((top, band) => (band.weight > top.weight ? band : top));
  if (best.weight === 0) return null;
  const hue = best.hue / best.weight;
  const sat = Math.min(0.9, Math.max(0.62, best.sat / best.weight));
  return { dark: toRgb(hue, sat, 0.66), light: toRgb(hue, sat, 0.4) };
}

const known = new Map<string, PictureColor | null>();

function readColor(url: string): Promise<PictureColor | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 48;
        canvas.height = 64;
        const context = canvas.getContext("2d");
        if (!context) return resolve(null);
        context.drawImage(image, 0, 0, 48, 64);
        resolve(dominantColor(context.getImageData(0, 0, 48, 64).data));
      } catch {
        // A canvas the picture's host made unreadable.
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

export function usePictureColor(url: string | undefined): PictureColor | null {
  const [color, setColor] = useState(() =>
    url ? (known.get(url) ?? null) : null,
  );
  useEffect(() => {
    if (!url) return setColor(null);
    if (known.has(url)) return setColor(known.get(url) ?? null);
    let current = true;
    void readColor(url).then((value) => {
      known.set(url, value);
      if (current) setColor(value);
    });
    return () => {
      current = false;
    };
  }, [url]);
  return color;
}

/** The CSS variables a profile's colored parts read (styles.css,
 *  .profile-color). */
export function pictureColorStyle(color: PictureColor | null) {
  return color
    ? ({
        "--pa-dark": color.dark,
        "--pa-light": color.light,
      } as Record<string, string>)
    : undefined;
}
