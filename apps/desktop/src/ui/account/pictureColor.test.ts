import { describe, expect, it } from "vitest";
import { dominantColor } from "./pictureColor";

// docs/profile-plan.md, "Color from the picture".

const pixels = (...colors: [number, number, number, number][]) =>
  new Uint8ClampedArray(colors.flatMap(([r, g, b, count]) =>
    Array.from({ length: count }, () => [r, g, b, 255]).flat(),
  ));

const channels = (rgb: string) => rgb.split(" ").map(Number);

describe("the picture's color", () => {
  it("takes the hue most colorful pixels share, not the dark background", () => {
    // Hades: mostly near-black, a large red-orange part, some blue.
    const color = dominantColor(
      pixels([12, 10, 10, 600], [210, 70, 40, 300], [40, 80, 200, 80]),
    )!;
    const [r, g, b] = channels(color.dark);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it("is light on the dark theme and darker on the light theme", () => {
    const color = dominantColor(pixels([40, 80, 200, 100]))!;
    const sum = (rgb: string) => channels(rgb).reduce((a, b) => a + b, 0);
    expect(sum(color.dark)).toBeGreaterThan(sum(color.light));
  });

  it("is none for a picture without color", () => {
    expect(
      dominantColor(pixels([20, 20, 20, 100], [200, 200, 200, 100])),
    ).toBeNull();
    expect(dominantColor(new Uint8ClampedArray())).toBeNull();
  });
});
