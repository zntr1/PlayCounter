import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { MyGamesCardSize } from "@playcounter/core/ui/myGamesPresentation";

// The sentinel in useLibraryRenderWindow grows the list. A second observer
// lets already visited rows release their images, controls and subscriptions.
// Share it across the grid, but update only the cards crossing the margin.
export function createCardObserver() {
  const callbacks = new Map<Element, (near: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  return (card: HTMLElement, onChange: (near: boolean) => void) => {
    if (typeof IntersectionObserver === "undefined") return;
    observer ??= new IntersectionObserver(
      (entries) => {
        // The menu or dialog can belong to a card leaving the viewport.
        // They are portals, so looking under the card wouldn't find them.
        const overlay = document.querySelector(
          '[role="dialog"], [role="menu"]',
        );
        for (const entry of entries) {
          if (overlay && !entry.isIntersecting) continue;
          callbacks.get(entry.target)?.(entry.isIntersecting);
        }
      },
      {
        root: card.closest("[data-controller-content]"),
        rootMargin: "1200px 0px",
      },
    );
    callbacks.set(card, onChange);
    observer.observe(card);
    return () => {
      callbacks.delete(card);
      observer?.unobserve(card);
      if (!callbacks.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}

function placeholderSize(card: HTMLElement, view: MyGamesCardSize) {
  // Computed sizes are in the content's own CSS pixels, even with app zoom.
  const style = getComputedStyle(card);
  const height = parseFloat(style.height);
  const width = parseFloat(style.width);
  if (!height || !width) return null; // My Games is hidden.
  if (view === "list") return { height };
  // The cover scales at 3:4 as the sidebar or columns resize. Preserve the
  // measured remainder (including any extra prompts and the row's stretch).
  const extra = height - (width * 4) / 3;
  return { paddingTop: `calc(400% / 3 + ${extra}px)` };
}

export function useLibraryCardWindow(
  observe: ReturnType<typeof createCardObserver>,
  view: MyGamesCardSize,
  demo: boolean,
) {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState<{
    view: MyGamesCardSize;
    style: CSSProperties;
  } | null>(null);
  const placeholder = size?.view === view ? size.style : null;
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card || demo) return;
    return observe(card, (near) => {
      if (near) {
        if (placeholder) setSize(null);
        return;
      }
      if (placeholder) return;
      // The card owns its launch timer. A focused card is also the starting
      // point for the next controller or keyboard action.
      if (
        card.contains(document.activeElement) ||
        card.matches(
          '[aria-busy="true"], [data-controller-selected="true"], [data-controller-running="true"], [data-library-drag-source]',
        )
      )
        return;
      const style = placeholderSize(card, view);
      if (style) setSize({ view, style });
    });
  }, [demo, observe, placeholder, view]);
  return { ref, placeholder };
}
