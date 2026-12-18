import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/* Covers and banners fade in through a CSS variable. An animation of
   `opacity`, `transform` or `scale` itself puts every picture, and whatever is
   drawn over it, on GPU layers of their own: on integrated graphics My Games
   took about 700 MB that way instead of 160 (2026-12-14). */
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

it.each(["img-fade-in", "hero-art-in"])(
  "%s animates only variables, so pictures need no GPU layer",
  (name) => {
    const body = css.match(
      new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`),
    )?.[1];
    const properties = [...(body ?? "").matchAll(/([\w-]+):/g)].map(
      (match) => match[1],
    );
    expect(properties.length).toBeGreaterThan(0);
    expect(properties.filter((name) => !name.startsWith("--"))).toEqual([]);
  },
);
