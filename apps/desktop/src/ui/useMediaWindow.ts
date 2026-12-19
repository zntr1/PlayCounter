import { useLayoutEffect, useRef, useState } from "react";

type MediaWindow = {
  start: number;
  end: number;
  before: number;
  after: number;
};

const firstPage = 12;

/** Keep the surrounding page as the scroll container. Reserve complete rows
 * above and below the window so that filters, keyboard navigation and the
 * IGDB section retain their ordinary places in the page. */
export function useMediaWindow(count: number, horizontal = false) {
  const ref = useRef<HTMLUListElement>(null);
  const [range, setRange] = useState<MediaWindow>({
    start: 0,
    end: firstPage,
    before: 0,
    after: 0,
  });

  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || count <= firstPage) return;
    let viewport = list.parentElement;
    while (
      viewport &&
      !/auto|scroll/.test(getComputedStyle(viewport).overflowY)
    ) {
      viewport = viewport.parentElement;
    }
    function measure() {
      if (!list?.firstElementChild) return;
      const item = list.firstElementChild.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      const css = getComputedStyle(list);
      // Rectangles are measured on screen. Padding, gaps and scrollLeft
      // use the list's local CSS pixels, including at a custom UI scale.
      const scale = bounds.width / parseFloat(css.width);
      const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
      const columns = horizontal
        ? 1
        : css.gridTemplateColumns.split(" ").length;
      const gap = parseFloat(horizontal ? css.columnGap : css.rowGap) || 0;
      const stride = (horizontal ? item.width : item.height) / zoom + gap;
      if (stride <= gap) return;
      const outer = viewport?.getBoundingClientRect();
      const offset = horizontal
        ? list.scrollLeft
        : (Math.max(0, outer?.top ?? 0) - bounds.top) / zoom;
      const size = horizontal
        ? list.clientWidth
        : (Math.min(window.innerHeight, outer?.bottom ?? window.innerHeight) -
            Math.max(0, outer?.top ?? 0)) /
          zoom;
      const rows = Math.ceil(count / columns);
      const first = Math.max(
        0,
        Math.min(rows - 1, Math.floor(offset / stride) - 2),
      );
      const last = Math.min(
        rows,
        Math.max(first + 1, Math.ceil((offset + size) / stride) + 2),
      );
      const next = {
        start: first * columns,
        end: Math.min(count, last * columns),
        before: first * stride,
        after: (rows - last) * stride,
      };
      setRange((old) =>
        old.start === next.start &&
        old.end === next.end &&
        old.before === next.before &&
        old.after === next.after
          ? old
          : next,
      );
    }
    measure();
    const resize =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    resize?.observe(list);
    if (viewport) resize?.observe(viewport);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      resize?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [count, horizontal]);

  const { start, end, before, after } =
    count <= firstPage || range.start >= count
      ? { start: 0, end: firstPage, before: 0, after: 0 }
      : range;
  const style = horizontal
    ? { overflowAnchor: "none" as const }
    : {
        paddingTop: before,
        paddingBottom: after,
        overflowAnchor: "none" as const,
      };
  // Horizontal padding would enlarge the scrollport itself and make the
  // next measurement think every picture fits. Space the end items instead.
  const stripItemStyle = (index: number) => ({
    marginInlineStart: index === start && before ? before : undefined,
    marginInlineEnd: index === end - 1 && after ? after : undefined,
  });
  return { ref, style, start, end, stripItemStyle };
}
