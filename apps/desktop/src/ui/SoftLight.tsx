import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { cn } from "./cn";

/** The light is painted this many times smaller and stretched. */
const SHRINK = 12;

/** A picture as soft light: blurred once, small, on a canvas. A CSS blur
 *  over a full-size picture is worked out again in every frame of a fade
 *  over it. The canvas has `data-painted` once there is something to see:
 *  "at-once" for a picture the webview already had. */
export function SoftLight({
  src,
  blur,
  colors,
  spread = 0,
  top = 0.5,
  className,
  style,
  onLoad,
  onError,
}: {
  src: string;
  /** In CSS px, as in `filter: blur()`. */
  blur: number;
  /** CSS filters for the colors. */
  colors: string;
  /** The room the light gets around the picture, in CSS px; the element's
   *  own size has to include it. */
  spread?: number;
  /** Which part shows when the picture is too tall: 0 the top, 1 the bottom. */
  top?: number;
  className?: string;
  style?: CSSProperties;
  onLoad?: () => void;
  onError?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const report = useRef({ onLoad, onError });
  report.current = { onLoad, onError };
  useLayoutEffect(() => {
    let current = true;
    const image = new Image();
    image.src = src;
    const show = (how: "" | "at-once") => {
      if (!ref.current) return;
      paint(ref.current, image, { blur, colors, spread, top });
      ref.current.dataset.painted = how;
    };
    const atOnce = image.complete && image.naturalWidth > 0;
    if (atOnce) show("at-once");
    // Unpacked off the main thread; drawing it before would wait for it.
    image.decode().then(
      () => {
        if (!current) return;
        if (!atOnce) show("");
        report.current.onLoad?.();
      },
      () => {
        if (current) report.current.onError?.();
      },
    );
    return () => {
      current = false;
    };
  }, [src, blur, colors, spread, top]);
  return (
    <canvas
      ref={ref}
      aria-hidden
      data-src={src}
      className={cn(className)}
      style={style}
    />
  );
}

function paint(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  light: { blur: number; colors: string; spread: number; top: number },
) {
  canvas.width = Math.max(1, Math.round(canvas.clientWidth / SHRINK));
  canvas.height = Math.max(1, Math.round(canvas.clientHeight / SHRINK));
  // In main memory: a canvas this small needs no GPU layer of its own.
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  const edge = light.spread / SHRINK;
  const width = canvas.width - edge * 2;
  const height = canvas.height - edge * 2;
  // As object-fit: cover.
  const scale = Math.max(
    width / image.naturalWidth,
    height / image.naturalHeight,
  );
  const cutWidth = width / scale;
  const cutHeight = height / scale;
  context.imageSmoothingQuality = "high";
  context.filter = `blur(${light.blur / SHRINK}px) ${light.colors}`;
  context.drawImage(
    image,
    (image.naturalWidth - cutWidth) * 0.5,
    (image.naturalHeight - cutHeight) * light.top,
    cutWidth,
    cutHeight,
    edge,
    edge,
    width,
    height,
  );
}
