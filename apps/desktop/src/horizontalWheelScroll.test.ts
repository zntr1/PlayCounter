// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { installHorizontalWheelScroll } from "./horizontalWheelScroll";

function setMetrics(
  element: HTMLElement,
  {
    clientWidth = 0,
    scrollWidth = 0,
    clientHeight = 0,
    scrollHeight = 0,
    scrollLeft = 0,
    scrollTop = 0,
  }: Partial<{
    clientWidth: number;
    scrollWidth: number;
    clientHeight: number;
    scrollHeight: number;
    scrollLeft: number;
    scrollTop: number;
  }>,
) {
  Object.defineProperty(element, "clientWidth", {
    configurable: true,
    value: clientWidth,
  });
  Object.defineProperty(element, "scrollWidth", {
    configurable: true,
    value: scrollWidth,
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    value: clientHeight,
  });
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    value: scrollHeight,
  });
  element.scrollLeft = scrollLeft;
  element.scrollTop = scrollTop;
}

function wheel(
  target: EventTarget,
  init: WheelEventInit = {},
): WheelEvent {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  // happy-dom's WheelEvent constructor drops modifier key flags.
  for (const key of ["shiftKey", "ctrlKey", "metaKey", "altKey"] as const) {
    if (init[key] !== undefined) {
      Object.defineProperty(event, key, {
        configurable: true,
        value: init[key],
      });
    }
  }
  target.dispatchEvent(event);
  return event;
}

describe("horizontalWheelScroll", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("scrolls a horizontally scrollable tab strip on vertical wheel", () => {
    const strip = document.createElement("div");
    strip.style.overflowX = "auto";
    strip.style.overflowY = "visible";
    setMetrics(strip, { clientWidth: 200, scrollWidth: 500, scrollLeft: 100 });
    const tab = document.createElement("button");
    strip.appendChild(tab);
    document.body.appendChild(strip);

    const event = wheel(tab, { deltaY: 120 });

    expect(event.defaultPrevented).toBe(true);
    expect(strip.scrollLeft).toBe(220);
  });

  it("converts line-mode wheel deltas to pixels", () => {
    const strip = document.createElement("div");
    strip.style.overflowX = "auto";
    setMetrics(strip, { clientWidth: 200, scrollWidth: 500, scrollLeft: 0 });
    document.body.appendChild(strip);

    const event = wheel(strip, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE });

    expect(event.defaultPrevented).toBe(true);
    expect(strip.scrollLeft).toBe(48);
  });

  it("clamps scrollLeft to bounds and lets the parent scroll once at the edge", () => {
    const strip = document.createElement("div");
    strip.style.overflowX = "auto";
    setMetrics(strip, { clientWidth: 200, scrollWidth: 400, scrollLeft: 180 });
    document.body.appendChild(strip);

    const first = wheel(strip, { deltaY: 100 });
    expect(first.defaultPrevented).toBe(true);
    expect(strip.scrollLeft).toBe(200);

    const atEnd = wheel(strip, { deltaY: 100 });
    expect(atEnd.defaultPrevented).toBe(false);
    expect(strip.scrollLeft).toBe(200);

    const back = wheel(strip, { deltaY: -50 });
    expect(back.defaultPrevented).toBe(true);
    expect(strip.scrollLeft).toBe(150);
  });

  it("leaves vertically scrollable containers to normal scrolling", () => {
    const outer = document.createElement("div");
    outer.style.overflowX = "auto";
    setMetrics(outer, { clientWidth: 200, scrollWidth: 500, scrollLeft: 0 });
    const inner = document.createElement("div");
    inner.style.overflowY = "auto";
    setMetrics(inner, { clientHeight: 200, scrollHeight: 600 });
    outer.appendChild(inner);
    document.body.appendChild(outer);

    const event = wheel(inner, { deltaY: 100 });

    expect(event.defaultPrevented).toBe(false);
    expect(outer.scrollLeft).toBe(0);
  });

  it("leaves containers that can scroll in both directions untouched", () => {
    const box = document.createElement("div");
    box.style.overflowX = "auto";
    box.style.overflowY = "auto";
    setMetrics(box, {
      clientWidth: 200,
      scrollWidth: 500,
      clientHeight: 200,
      scrollHeight: 500,
      scrollLeft: 0,
    });
    document.body.appendChild(box);

    const event = wheel(box, { deltaY: 100 });

    expect(event.defaultPrevented).toBe(false);
    expect(box.scrollLeft).toBe(0);
  });

  it("ignores shift+wheel, ctrl+wheel, horizontal wheels, and already-handled events", () => {
    const strip = document.createElement("div");
    strip.style.overflowX = "auto";
    setMetrics(strip, { clientWidth: 200, scrollWidth: 500, scrollLeft: 100 });
    document.body.appendChild(strip);

    expect(wheel(strip, { deltaY: 100, shiftKey: true }).defaultPrevented).toBe(false);
    expect(wheel(strip, { deltaY: 100, ctrlKey: true }).defaultPrevented).toBe(false);
    expect(wheel(strip, { deltaX: 120, deltaY: 20 }).defaultPrevented).toBe(false);

    strip.addEventListener("wheel", (e) => e.preventDefault(), { once: true });
    wheel(strip, { deltaY: 100 });
    expect(strip.scrollLeft).toBe(100);
  });

  it("skips a horizontal strip that does not overflow", () => {
    const strip = document.createElement("div");
    strip.style.overflowX = "auto";
    setMetrics(strip, { clientWidth: 400, scrollWidth: 400, scrollLeft: 0 });
    document.body.appendChild(strip);

    const event = wheel(strip, { deltaY: 100 });

    expect(event.defaultPrevented).toBe(false);
  });

  it("installs cleanly and removes its listener on dispose", () => {
    const dispose = installHorizontalWheelScroll();
    dispose();
    const strip = document.createElement("div");
    strip.style.overflowX = "auto";
    setMetrics(strip, { clientWidth: 200, scrollWidth: 500, scrollLeft: 0 });
    document.body.appendChild(strip);

    // Module-level listener is still installed once, not duplicated.
    wheel(strip, { deltaY: 100 });
    expect(strip.scrollLeft).toBe(100);
  });
});
