/**
 * Turns a vertical mouse-wheel turn into horizontal scrolling when the pointer
 * rests over a strip that only scrolls sideways (tabs, screenshot strips,
 * wide charts). Containers that also scroll vertically keep normal wheel
 * scrolling unless the wheel already scrolls horizontally or Shift is held.
 */
const HORIZONTAL_OVERFLOW = /auto|scroll|overlay/;
const VERTICAL_OVERFLOW = /auto|scroll|overlay/;

function isScrollableX(element: HTMLElement): boolean {
  if (element.scrollWidth <= element.clientWidth + 1) return false;
  return HORIZONTAL_OVERFLOW.test(getComputedStyle(element).overflowX);
}

function isScrollableY(element: HTMLElement): boolean {
  if (element.scrollHeight <= element.clientHeight + 1) return false;
  return VERTICAL_OVERFLOW.test(getComputedStyle(element).overflowY);
}

function deltaInPixels(event: WheelEvent, container: HTMLElement): number {
  const unit =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 16
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? container.clientWidth || window.innerWidth
        : 1;
  return event.deltaY * unit;
}

function findHorizontalScrollTarget(start: EventTarget | null): HTMLElement | null {
  let node = start instanceof Element ? start : null;
  while (node && node !== document.documentElement && node !== document.body) {
    if (node instanceof HTMLElement) {
      const canX = isScrollableX(node);
      const canY = isScrollableY(node);
      if (canY && !canX) return null;
      if (canX && !canY) return node;
    }
    node = node.parentElement;
  }
  return null;
}

function scrollHorizontallyOnWheel(event: WheelEvent) {
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.deltaY === 0 ||
    Math.abs(event.deltaX) >= Math.abs(event.deltaY)
  ) {
    return;
  }

  const target = findHorizontalScrollTarget(event.target);
  if (!target) return;

  const delta = deltaInPixels(event, target);
  if (delta === 0) return;

  const maxScrollLeft = target.scrollWidth - target.clientWidth;
  if (maxScrollLeft <= 0) return;

  const atStart = target.scrollLeft <= 0;
  const atEnd = target.scrollLeft >= maxScrollLeft - 1;
  if ((delta < 0 && atStart) || (delta > 0 && atEnd)) return;

  event.preventDefault();
  target.scrollLeft = Math.max(0, Math.min(maxScrollLeft, target.scrollLeft + delta));
}

export function installHorizontalWheelScroll(target: Document = document) {
  const listener = (event: WheelEvent) => scrollHorizontallyOnWheel(event);
  target.addEventListener("wheel", listener, {
    passive: false,
  });
  return () => {
    target.removeEventListener("wheel", listener);
  };
}

const dispose = installHorizontalWheelScroll();

if (import.meta.hot) {
  import.meta.hot.dispose(dispose);
}
