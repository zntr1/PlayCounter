// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listen } from "@tauri-apps/api/event";
import {
  armControllerBridge,
  CONTROLLER_BACK_EVENT,
  CONTROLLER_DETAILS_EVENT,
  disposeControllerBridge,
  initializeControllerBridge,
  selectControllerItem,
} from "./controllerBridge";
import { useAppStore } from "./store";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("./platform", () => ({ currentPlatform: () => "windows" }));

let controllerHandler: (event: {
  payload: { action: string; at: number; scroll?: number };
}) => void;
let frames: FrameRequestCallback[];
let content: HTMLElement;

beforeEach(() => {
  frames = [];
  clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) =>
    frames.push(callback),
  );
  vi.stubGlobal("getComputedStyle", () => ({
    display: "block",
    visibility: "visible",
    opacity: "1",
  }));
  vi.mocked(listen).mockImplementation(async (_event, handler) => {
    controllerHandler = handler as typeof controllerHandler;
    return () => {};
  });
  document.body.innerHTML = `
    <aside>
      <button id="nav-now" data-controller-item="navigation">Now Playing</button>
      <button id="nav-games" data-controller-item="navigation">My Games</button>
    </aside>
    <main data-tour="content" data-controller-content="true" aria-busy="true" tabindex="-1"></main>
  `;
  content = document.querySelector("main")!;
  for (const element of document.querySelectorAll<HTMLElement>("button, main"))
    element.scrollIntoView = vi.fn();
  document
    .querySelector("#nav-games")!
    .addEventListener("click", () =>
      useAppStore.getState().setActiveView("games"),
    );
  useAppStore.setState(useAppStore.getInitialState(), true);
  useAppStore.setState((state) => ({
    activeView: "now",
    settings: {
      ...state.settings,
      gameLaunchingEnabled: true,
      controllerNavigationEnabled: true,
    },
  }));
  initializeControllerBridge();
  armControllerBridge();
});

afterEach(() => {
  disposeControllerBridge();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function frame() {
  for (const callback of frames.splice(0)) callback(performance.now());
}

function input(action: string) {
  controllerHandler({ payload: { action, at: Date.now() } });
}

// The right stick's tilt as the pad sends it: -1 up to 1 down, 0 let go.
function tilt(scroll: number) {
  controllerHandler({ payload: { action: "scroll", at: Date.now(), scroll } });
}

// Runs one animation frame at a given time; the clock follows.
let clock = 0;
function frameAt(time: number) {
  clock = time;
  for (const callback of frames.splice(0)) callback(time);
}

function finishLoading() {
  content.innerHTML =
    '<article data-controller-item="game-card" tabindex="-1">A game</article>';
  (content.firstElementChild as HTMLElement).scrollIntoView = vi.fn();
  content.setAttribute("aria-busy", "false");
  frame();
  return content.firstElementChild;
}

it.each(["reveal", "navigation"])(
  "waits for deferred library content before focusing it via %s",
  (entry) => {
    if (entry === "reveal") input("reveal");
    else {
      document.querySelector<HTMLElement>("#nav-games")!.focus();
      input("confirm");
    }
    expect(useAppStore.getState().activeView).toBe("games");
    const focused = document.activeElement;
    // The view can take more than the old four-frame retry limit to mount.
    for (let index = 0; index < 8; index++) frame();
    expect(document.activeElement).toBe(focused);
    expect(
      content.querySelector('[data-controller-selected="true"]'),
    ).toBeNull();
    const card = finishLoading();
    expect(document.activeElement).toBe(card);
    expect(card?.getAttribute("data-controller-selected")).toBe("true");
  },
);

it("does not move focus back after the user leaves a loading library", () => {
  input("reveal");
  frame();
  useAppStore.getState().setActiveView("now");
  const navigation = document.querySelector<HTMLElement>("#nav-now")!;
  navigation.focus();
  finishLoading();
  expect(document.activeElement).toBe(navigation);
  expect(frames).toHaveLength(0);
});

it("prefers focusing the running game card when reveal brings My Games forward", () => {
  content.innerHTML = `
    <article id="card-idle" data-controller-item="game-card" tabindex="-1">Idle</article>
    <article id="card-running" data-controller-item="game-card" data-controller-running="true" tabindex="-1">Running</article>
  `;
  for (const card of content.querySelectorAll<HTMLElement>("article")) {
    card.scrollIntoView = vi.fn();
  }
  content.setAttribute("aria-busy", "false");
  input("reveal");
  frame();
  expect(document.activeElement).toBe(document.querySelector("#card-running"));
});

function showLibrary() {
  useAppStore.setState((state) => ({
    activeView: "games",
    settings: { ...state.settings, controllerNavigationEnabled: false },
  }));
  content.innerHTML = `
    <input id="search" type="search" data-controller-item="library-option" />
    <button id="select" data-controller-item="library-option">Select games</button>
    <article id="card-a" data-controller-item="game-card" tabindex="-1">
      <button data-controller-launch="game" hidden></button>A
    </article>
    <article id="card-b" data-controller-item="game-card" tabindex="-1">
      <button data-controller-launch="game" hidden></button>B
    </article>
  `;
  content.setAttribute("aria-busy", "false");
  for (const element of content.querySelectorAll<HTMLElement>("*"))
    element.scrollIntoView = vi.fn();
  // Two cards side by side in one row.
  for (const [id, left] of [
    ["card-a", 0],
    ["card-b", 200],
  ] as const)
    content.querySelector<HTMLElement>(`#${id}`)!.getBoundingClientRect = () =>
      ({ top: 100, left, width: 180, height: 240 }) as DOMRect;
  const launch = (card: string) =>
    content.querySelector<HTMLButtonElement>(
      `#${card} [data-controller-launch]`,
    )!;
  const launches = { a: vi.fn(), b: vi.fn() };
  launch("card-a").addEventListener("click", launches.a);
  launch("card-b").addEventListener("click", launches.b);
  return launches;
}

function press(key: string) {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

it("moves between library cards with the arrow keys and launches with Enter or Space", () => {
  const launches = showLibrary();
  press("ArrowRight");
  expect(document.activeElement?.id).toBe("card-a");
  expect(document.activeElement?.getAttribute("data-controller-selected")).toBe(
    "true",
  );
  expect(press("ArrowRight").defaultPrevented).toBe(true);
  expect(document.activeElement?.id).toBe("card-b");
  press("Enter");
  expect(launches.b).toHaveBeenCalledTimes(1);
  press("ArrowLeft");
  press(" ");
  expect(launches.a).toHaveBeenCalledTimes(1);
});

it("leaves arrow keys alone while typing in a text field", () => {
  showLibrary();
  const search = document.querySelector<HTMLElement>("#search")!;
  search.focus();
  expect(press("ArrowRight").defaultPrevented).toBe(false);
  expect(press("Enter").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(search);
});

it("ignores library keys outside the library and when launching is off", () => {
  const launches = showLibrary();
  useAppStore.getState().setActiveView("now");
  expect(press("ArrowRight").defaultPrevented).toBe(false);
  useAppStore.getState().setActiveView("games");
  useAppStore.setState((state) => ({
    settings: { ...state.settings, gameLaunchingEnabled: false },
  }));
  expect(press("ArrowRight").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(document.body);
  expect(launches.a).not.toHaveBeenCalled();
});

it("does not launch with Enter when no card is selected", () => {
  const launches = showLibrary();
  expect(press("Enter").defaultPrevented).toBe(false);
  expect(launches.a).not.toHaveBeenCalled();
});

it("keeps arrow keys working after Space opens another view from the sidebar", () => {
  showLibrary();
  const [nowNav, gamesNav] = ["#nav-now", "#nav-games"].map(
    (id) => document.querySelector<HTMLElement>(id)!,
  );
  nowNav.getBoundingClientRect = () =>
    ({ top: 0, left: 0, width: 160, height: 40 }) as DOMRect;
  gamesNav.getBoundingClientRect = () =>
    ({ top: 50, left: 0, width: 160, height: 40 }) as DOMRect;
  gamesNav.setAttribute("data-controller-active-view", "true");
  nowNav.addEventListener("click", () => {
    useAppStore.getState().setActiveView("now");
    gamesNav.removeAttribute("data-controller-active-view");
    nowNav.setAttribute("data-controller-active-view", "true");
    content.innerHTML = "<p>Now playing</p>";
  });

  press("ArrowRight");
  press("ArrowLeft");
  expect(document.activeElement).toBe(gamesNav);
  press("ArrowUp");
  expect(document.activeElement).toBe(nowNav);
  press(" ");
  frame();
  expect(useAppStore.getState().activeView).toBe("now");
  expect(document.activeElement).toBe(content);
  expect(
    document.querySelector('[data-controller-selected="true"]'),
  ).toBeNull();

  // Up and Down scroll the view natively; Left goes back to the sidebar.
  expect(press("ArrowDown").defaultPrevented).toBe(false);
  press("ArrowLeft");
  expect(document.activeElement).toBe(nowNav);
  expect(nowNav.getAttribute("data-controller-selected")).toBe("true");
  press("ArrowDown");
  expect(document.activeElement).toBe(gamesNav);
});

it("leaves other views' arrow keys alone when nothing is selected", () => {
  useAppStore.getState().setActiveView("now");
  expect(press("ArrowDown").defaultPrevented).toBe(false);
  expect(press("ArrowLeft").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(document.body);
});

it("drops the ring when focus moves away or the mouse is pressed", () => {
  showLibrary();
  press("ArrowRight");
  const card = document.querySelector<HTMLElement>("#card-a")!;
  expect(card.getAttribute("data-controller-selected")).toBe("true");
  document.querySelector<HTMLElement>("#search")!.focus();
  expect(card.hasAttribute("data-controller-selected")).toBe(false);

  card.focus();
  press("ArrowRight");
  const next = document.querySelector<HTMLElement>("#card-b")!;
  expect(next.getAttribute("data-controller-selected")).toBe("true");
  document.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  expect(next.hasAttribute("data-controller-selected")).toBe(false);
});

it("keeps the arrow keys and the controller off the controls above the cards", () => {
  showLibrary();
  press("ArrowRight");
  const card = document.querySelector<HTMLElement>("#card-a")!;
  expect(press("ArrowUp").defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(card);

  const select = document.querySelector<HTMLElement>("#select")!;
  select.focus();
  expect(press("ArrowDown").defaultPrevented).toBe(false);
  expect(press("Enter").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(select);

  // The controller stays on the cards too.
  useAppStore.setState((state) => ({
    settings: { ...state.settings, controllerNavigationEnabled: true },
  }));
  card.focus();
  input("up");
  expect(document.activeElement).toBe(card);
  input("right");
  input("left");
  expect(document.activeElement?.id).toBe("card-a");
});

it("keeps the controller on the cards until B takes it to the sidebar; the arrow keys still go left to it", () => {
  showLibrary();
  enableController();
  const gamesNav = document.querySelector<HTMLElement>("#nav-games")!;
  gamesNav.setAttribute("data-controller-active-view", "true");
  const card = document.querySelector<HTMLElement>("#card-a")!;
  card.focus();

  input("left");
  expect(document.activeElement).toBe(card);
  input("back");
  expect(document.activeElement).toBe(gamesNav);

  card.focus();
  press("ArrowLeft");
  expect(document.activeElement).toBe(gamesNav);
});

it("walks My History's sessions with the controller: A filters by the game, B drops the filter, then goes to the sidebar", () => {
  enableController();
  useAppStore.getState().setActiveView("history");
  const nav = document.querySelector<HTMLElement>("#nav-now")!;
  nav.setAttribute("data-controller-active-view", "true");
  content.setAttribute("aria-busy", "false");
  content.innerHTML = ["hades", "celeste"]
    .map(
      (game) => `<article id="row-${game}" data-controller-item="history-session" tabindex="0">
        <button id="filter-${game}" data-controller-launch="filter" hidden></button>${game}
      </article>`,
    )
    .join("");
  place({ "row-hades": [0, 100, 600, 60], "row-celeste": [0, 170, 600, 60] });
  let filter: string | null = null;
  for (const game of ["hades", "celeste"])
    document
      .getElementById(`filter-${game}`)!
      .addEventListener("click", () => (filter = game));
  const backs = vi.fn();
  window.addEventListener(CONTROLLER_BACK_EVENT, (event) => {
    backs();
    if (filter === null) return;
    event.preventDefault();
    filter = null;
  });
  const row = (game: string) => document.getElementById(`row-${game}`)!;
  nav.focus();

  input("right");
  expect(document.activeElement).toBe(row("hades"));
  input("down");
  expect(document.activeElement).toBe(row("celeste"));
  // Left and Right don't hop to another session, nor to the sidebar.
  input("left");
  expect(document.activeElement).toBe(row("celeste"));

  input("confirm");
  expect(filter).toBe("celeste");
  expect(row("celeste").getAttribute("data-controller-selected")).toBe("true");

  // B drops the filter first; the ring stays on the session.
  input("back");
  expect(filter).toBeNull();
  expect(document.activeElement).toBe(row("celeste"));
  expect(row("celeste").getAttribute("data-controller-selected")).toBe("true");
  // Without a filter B goes back to the sidebar.
  input("back");
  expect(document.activeElement).toBe(nav);
  expect(backs).toHaveBeenCalledTimes(2);

  // The keyboard keeps the rows' own arrow keys.
  row("hades").focus();
  expect(press("ArrowDown").defaultPrevented).toBe(false);
});

it("follows a pressed control that the view swaps for another one with the same key", async () => {
  enableController();
  useAppStore.getState().setActiveView("history");
  document
    .querySelector("#nav-now")!
    .setAttribute("data-controller-active-view", "true");
  content.setAttribute("aria-busy", "false");
  content.innerHTML = `<div id="chips">
    <button id="chip-all" data-controller-item="history-filter" data-controller-key="range-all">All</button>
    <button id="chip-month" data-controller-item="history-filter" data-controller-key="range-month">Month</button>
  </div>`;
  place({ "chip-all": [0, 40, 60, 32], "chip-month": [70, 40, 80, 32] });
  // Like React: the picked chip becomes a stepper after the click.
  document.getElementById("chip-month")!.addEventListener("click", () =>
    queueMicrotask(() => {
      document.getElementById("chip-month")!.outerHTML = `<span>
        <button id="month-previous">‹</button>
        <button id="month-label" data-controller-item="history-filter" data-controller-key="range-month">November</button>
        <button id="month-next">›</button>
      </span>`;
      place({
        "month-previous": [70, 40, 28, 32],
        "month-label": [100, 40, 90, 32],
        "month-next": [192, 40, 28, 32],
      });
    }),
  );
  const nav = document.querySelector<HTMLElement>("#nav-now")!;
  nav.focus();

  input("right");
  expect(document.activeElement?.id).toBe("chip-all");
  input("right");
  expect(document.activeElement?.id).toBe("chip-month");
  input("confirm");
  await Promise.resolve();
  frame();
  expect(document.activeElement?.id).toBe("month-label");
  expect(
    document.getElementById("month-label")!.getAttribute("data-controller-selected"),
  ).toBe("true");
  // The stepper's arrows are the mouse's: Left goes on to the next chip.
  input("left");
  expect(document.activeElement?.id).toBe("chip-all");
});

it("keeps the controller on the sidebar when A opens a view without cards, and Right enters it to scroll", () => {
  const nowNav = document.querySelector<HTMLElement>("#nav-now")!;
  nowNav.addEventListener("click", () => {
    useAppStore.getState().setActiveView("now");
    nowNav.setAttribute("data-controller-active-view", "true");
    content.innerHTML =
      '<button id="now-action" data-controller-item="library-option">Stop tracking</button>';
    content.setAttribute("aria-busy", "false");
  });
  useAppStore.getState().setActiveView("games");
  nowNav.focus();

  input("confirm");
  frame();
  expect(useAppStore.getState().activeView).toBe("now");
  expect(document.activeElement).toBe(nowNav);
  expect(nowNav.getAttribute("data-controller-selected")).toBe("true");

  // Right enters the view itself, so the right stick scrolls it.
  const scrollBy = vi.fn();
  content.scrollBy = scrollBy;
  input("right");
  expect(document.activeElement).toBe(content);
  expect(
    document.querySelector('[data-controller-selected="true"]'),
  ).toBeNull();
  tilt(1);
  frameAt(0);
  frameAt(10);
  expect(scrollBy).toHaveBeenCalledWith({ top: 20, behavior: "auto" });

  input("left");
  expect(document.activeElement).toBe(nowNav);
});

it("scrolls the view's content with the right stick while the ring is on the sidebar", () => {
  enableController();
  const aside = document.querySelector<HTMLElement>("aside")!;
  // The sidebar scrolls on its own too, but the stick never moves it.
  aside.setAttribute("data-controller-scroll", "");
  const sidebarScroll = vi.fn();
  const contentScroll = vi.fn();
  aside.scrollBy = sidebarScroll;
  content.scrollBy = contentScroll;
  const nav = document.querySelector<HTMLElement>("#nav-now")!;
  nav.focus();

  tilt(1);
  frameAt(0);
  frameAt(10);
  tilt(-1);
  frameAt(20);
  expect(contentScroll.mock.calls).toEqual([
    [{ top: 20, behavior: "auto" }],
    [{ top: -20, behavior: "auto" }],
  ]);
  expect(sidebarScroll).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(nav);
});

it("scrolls a little every frame while the right stick is tilted, faster the further it is tilted", () => {
  enableController();
  const scrollBy = vi.fn();
  content.scrollBy = scrollBy;
  document.querySelector<HTMLElement>("#nav-now")!.focus();

  // Full tilt: 2000 px a second, 20 px in a 10 ms frame (a 100 Hz monitor).
  tilt(1);
  frameAt(0);
  for (const time of [10, 20, 30]) frameAt(time);
  expect(scrollBy.mock.calls.map(([options]) => options.top)).toEqual([
    20, 20, 20,
  ]);

  // Half tilt is much slower: 200 + 1800 * 0.25 = 650 px a second.
  scrollBy.mockClear();
  tilt(0.5);
  for (const time of [40, 50, 60, 70]) frameAt(time);
  const moved = scrollBy.mock.calls.reduce((sum, [o]) => sum + o.top, 0);
  expect(moved).toBe(26);
});

it("stops scrolling when the right stick is let go", () => {
  enableController();
  const scrollBy = vi.fn();
  content.scrollBy = scrollBy;
  document.querySelector<HTMLElement>("#nav-now")!.focus();

  tilt(1);
  frameAt(0);
  frameAt(10);
  tilt(0);
  frameAt(20);
  frameAt(30);
  expect(scrollBy).toHaveBeenCalledTimes(1);
  expect(frames).toHaveLength(0);
});

it("stops scrolling by itself when the pad's reads stop coming", () => {
  enableController();
  const scrollBy = vi.fn();
  content.scrollBy = scrollBy;
  document.querySelector<HTMLElement>("#nav-now")!.focus();

  // The window lost focus while the stick was held: no "let go" arrives.
  tilt(1);
  frameAt(0);
  for (let time = 10; time <= 300; time += 10) frameAt(time);
  const moves = scrollBy.mock.calls.length;
  expect(moves).toBeLessThanOrEqual(15);
  expect(frames).toHaveLength(0);
});

it.each(["controller", "keyboard"])(
  "walks from My Games into its source tabs and opens one with the %s",
  (mode) => {
    const launches = showLibrary();
    const aside = document.querySelector("aside")!;
    aside.insertAdjacentHTML(
      "beforeend",
      `<div role="tablist">
        <button id="tab-all" data-controller-item="library-tab" aria-selected="true">All</button>
        <button id="tab-steam" data-controller-item="library-tab">Steam</button>
      </div>`,
    );
    const sidebar = ["#nav-now", "#nav-games", "#tab-all", "#tab-steam"].map(
      (id) => document.querySelector<HTMLElement>(id)!,
    );
    sidebar.forEach((item, index) => {
      item.scrollIntoView = vi.fn();
      item.getBoundingClientRect = () =>
        ({ top: index * 50, left: 0, width: 160, height: 40 }) as DOMRect;
    });
    const [, gamesNav, allTab, steamTab] = sidebar;
    const steamOpened = vi.fn();
    steamTab.addEventListener("click", steamOpened);
    const move = (action: "up" | "down" | "confirm") => {
      if (mode === "controller") input(action);
      else
        press({ up: "ArrowUp", down: "ArrowDown", confirm: "Enter" }[action]);
    };
    if (mode === "controller")
      useAppStore.setState((state) => ({
        settings: { ...state.settings, controllerNavigationEnabled: true },
      }));

    gamesNav.focus();
    move("down");
    expect(document.activeElement).toBe(allTab);
    expect(allTab.getAttribute("data-controller-selected")).toBe("true");
    move("down");
    expect(document.activeElement).toBe(steamTab);
    move("up");
    move("up");
    expect(document.activeElement).toBe(gamesNav);

    move("down");
    move("down");
    move("confirm");
    frame();
    expect(steamOpened).toHaveBeenCalledTimes(1);
    expect(launches.a).not.toHaveBeenCalled();
    expect(document.activeElement?.id).toBe("card-a");
  },
);

it.each(["controller", "keyboard"])(
  "reaches My Games's sources toggle with Right, toggles it in place, and continues to cards with the %s",
  (mode) => {
    showLibrary();
    const aside = document.querySelector("aside")!;
    aside.innerHTML = `
      <div>
        <button id="nav-now" data-controller-item="navigation">Now Playing</button>
      </div>
      <div>
        <button id="nav-games" data-controller-item="navigation">My Games</button>
        <button id="toggle-sources" data-controller-item="sidebar-toggle" aria-expanded="true">Hide sources</button>
        <div role="tablist">
          <button id="tab-all" data-controller-item="library-tab" aria-selected="true">All</button>
        </div>
      </div>
      <div>
        <button id="nav-history" data-controller-item="navigation">My History</button>
      </div>
    `;
    const [nowNav, gamesNav, toggle, allTab, historyNav] = [
      "#nav-now",
      "#nav-games",
      "#toggle-sources",
      "#tab-all",
      "#nav-history",
    ].map((id) => document.querySelector<HTMLElement>(id)!);
    [nowNav, gamesNav, allTab, historyNav].forEach((item, index) => {
      item.scrollIntoView = vi.fn();
      item.getBoundingClientRect = () =>
        ({ top: index * 50, left: 0, width: 160, height: 40 }) as DOMRect;
    });
    toggle.scrollIntoView = vi.fn();
    toggle.getBoundingClientRect = () =>
      ({ top: 54, left: 124, width: 32, height: 32 }) as DOMRect;
    const toggled = vi.fn(() => {
      const tablist = aside.querySelector<HTMLElement>('[role="tablist"]');
      if (tablist) tablist.hidden = !tablist.hidden;
    });
    toggle.addEventListener("click", toggled);
    const move = (action: "up" | "down" | "left" | "right" | "confirm") => {
      if (mode === "controller") input(action);
      else
        press(
          {
            up: "ArrowUp",
            down: "ArrowDown",
            left: "ArrowLeft",
            right: "ArrowRight",
            confirm: "Enter",
          }[action],
        );
    };
    if (mode === "controller")
      useAppStore.setState((state) => ({
        settings: { ...state.settings, controllerNavigationEnabled: true },
      }));

    // Up/Down walk past the fold toggle without landing on it.
    nowNav.focus();
    move("down");
    expect(document.activeElement).toBe(gamesNav);
    move("down");
    expect(document.activeElement).toBe(allTab);
    move("up");
    expect(document.activeElement).toBe(gamesNav);

    // Right from My Games selects the fold toggle; Left returns to My Games.
    move("right");
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("data-controller-selected")).toBe("true");
    move("left");
    expect(document.activeElement).toBe(gamesNav);

    // Confirm on the toggle folds the sources and keeps focus on the toggle.
    move("right");
    move("confirm");
    frame();
    expect(toggled).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("data-controller-selected")).toBe("true");

    // Down from the toggle moves to the row below My Games (now My History).
    move("down");
    expect(document.activeElement).toBe(historyNav);

    // Up from the toggle moves to the row above My Games (Now Playing).
    move("up");
    expect(document.activeElement).toBe(gamesNav);
    move("right");
    expect(document.activeElement).toBe(toggle);
    move("up");
    expect(document.activeElement).toBe(nowNav);

    // A second Right from the toggle enters the cards.
    move("down");
    move("right");
    expect(document.activeElement).toBe(toggle);
    move("right");
    expect(document.activeElement?.id).toBe("card-a");

    // Controller B on the toggle steps back to My Games without leaving the sidebar.
    if (mode === "controller") {
      gamesNav.focus();
      input("right");
      expect(document.activeElement).toBe(toggle);
      input("back");
      expect(document.activeElement).toBe(gamesNav);
      input("back");
      expect(document.activeElement).toBe(gamesNav);
    }
  },
);

it("reaches every control inside an open dialog", () => {
  showLibrary();
  useAppStore.setState((state) => ({
    settings: { ...state.settings, controllerNavigationEnabled: true },
  }));
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div role="dialog" aria-modal="true">
      <button id="dialog-cancel" data-controller-item="library-option">Cancel</button>
      <button id="dialog-ok" data-controller-item="library-option">OK</button>
    </div>`,
  );
  const ok = document.querySelector<HTMLElement>("#dialog-ok")!;
  ok.scrollIntoView = vi.fn();
  const clicked = vi.fn();
  ok.addEventListener("click", clicked);
  document.querySelector<HTMLElement>("#dialog-cancel")!.scrollIntoView =
    vi.fn();
  document.querySelector<HTMLElement>("#dialog-cancel")!.focus();

  input("right");
  expect(document.activeElement).toBe(ok);
  input("confirm");
  expect(clicked).toHaveBeenCalledTimes(1);
});

it("lets go of the selected card and its ring on Escape", () => {
  showLibrary();
  press("ArrowRight");
  const card = document.querySelector<HTMLElement>("#card-a")!;
  expect(card.getAttribute("data-controller-selected")).toBe("true");
  expect(press("Escape").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(document.body);
  expect(card.hasAttribute("data-controller-selected")).toBe(false);

  // Escape in a text field stays with the field.
  const search = document.querySelector<HTMLElement>("#search")!;
  search.focus();
  press("Escape");
  expect(document.activeElement).toBe(search);
});

it("closes the game on the selected running card with X / Square, never elsewhere", () => {
  showLibrary();
  useAppStore.setState((state) => ({
    settings: { ...state.settings, controllerNavigationEnabled: true },
  }));
  const stop = document.createElement("button");
  stop.setAttribute("data-controller-stop", "");
  const stopped = vi.fn();
  stop.addEventListener("click", stopped);
  document.querySelector("#card-b")!.append(stop);

  input("right");
  expect(document.activeElement?.id).toBe("card-a");
  input("stopGame");
  expect(stopped).not.toHaveBeenCalled();

  input("right");
  expect(document.activeElement?.id).toBe("card-b");
  input("stopGame");
  expect(stopped).toHaveBeenCalledTimes(1);

  document.body.insertAdjacentHTML(
    "beforeend",
    '<div role="dialog" aria-modal="true"></div>',
  );
  input("stopGame");
  expect(stopped).toHaveBeenCalledTimes(1);
});

it("moves the ring to a dialog's new safe button only while a controller drives the app", () => {
  document.body.insertAdjacentHTML(
    "beforeend",
    '<div role="dialog" aria-modal="true"><button id="safe" data-controller-item="dialog-action">Cancel</button></div>',
  );
  const safe = document.querySelector<HTMLElement>("#safe")!;
  safe.scrollIntoView = vi.fn();

  selectControllerItem(safe);
  expect(document.activeElement).toBe(safe);
  expect(safe.hasAttribute("data-controller-selected")).toBe(false);

  safe.blur();
  document.documentElement.setAttribute("data-controller-mode", "true");
  selectControllerItem(safe);
  expect(document.activeElement).toBe(safe);
  expect(safe.getAttribute("data-controller-selected")).toBe("true");
  document.documentElement.removeAttribute("data-controller-mode");
});

function enableController() {
  useAppStore.setState((state) => ({
    settings: { ...state.settings, controllerNavigationEnabled: true },
  }));
}

/** A tab row like Achievements, My History and Details have: a click
 *  selects the tab. */
function tabRow(container: Element, ids: string[], autofocus = false) {
  container.insertAdjacentHTML(
    "beforeend",
    `<div role="tablist">${ids
      .map(
        (id, index) =>
          `<button role="tab" id="${id}" aria-selected="${index === 0}"${
            autofocus && index === 0 ? " data-autofocus" : ""
          }>${id}</button>`,
      )
      .join("")}</div>`,
  );
  const tabs = ids.map((id) => document.getElementById(id)!);
  for (const tab of tabs) {
    tab.scrollIntoView = vi.fn();
    tab.addEventListener("click", () => {
      for (const other of tabs)
        other.setAttribute("aria-selected", String(other === tab));
    });
  }
  return tabs;
}

function openTab(tabs: HTMLElement[]) {
  return tabs.find((tab) => tab.getAttribute("aria-selected") === "true")?.id;
}

function modal() {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  document.body.append(dialog);
  return dialog;
}

it("opens the selected card's Details with Y / Triangle, never from the sidebar or a dialog", () => {
  showLibrary();
  enableController();
  const opened = { a: vi.fn(), b: vi.fn() };
  document
    .querySelector("#card-a")!
    .addEventListener(CONTROLLER_DETAILS_EVENT, opened.a);
  const cardB = document.querySelector("#card-b")!;
  cardB.addEventListener(CONTROLLER_DETAILS_EVENT, opened.b);
  // Details opens as a dialog with its tab row on top.
  let detailsTabs: HTMLElement[] = [];
  cardB.addEventListener(CONTROLLER_DETAILS_EVENT, () => {
    detailsTabs = tabRow(modal(), ["details-general", "details-files"], true);
  });

  document.querySelector<HTMLElement>("#nav-games")!.focus();
  input("openDetails");
  expect(opened.a).not.toHaveBeenCalled();
  expect(opened.b).not.toHaveBeenCalled();

  input("right");
  input("right");
  expect(document.activeElement?.id).toBe("card-b");
  input("openDetails");
  expect(opened.b).toHaveBeenCalledTimes(1);
  expect(opened.a).not.toHaveBeenCalled();
  // The ring moves onto Details' open tab.
  frame();
  expect(document.activeElement).toBe(detailsTabs[0]);
  expect(detailsTabs[0].getAttribute("data-controller-selected")).toBe("true");

  input("openDetails");
  expect(opened.b).toHaveBeenCalledTimes(1);
});

it("switches the view's tabs with LB / RB, round like the arrow keys, and leaves the ring where it is", () => {
  enableController();
  useAppStore.getState().setActiveView("history");
  content.setAttribute("aria-busy", "false");
  const tabs = tabRow(content, ["sessions", "insights", "games"]);
  const nav = document.querySelector<HTMLElement>("#nav-now")!;
  nav.focus();

  input("nextTab");
  expect(openTab(tabs)).toBe("insights");
  input("nextTab");
  input("nextTab");
  expect(openTab(tabs)).toBe("sessions");
  input("previousTab");
  expect(openTab(tabs)).toBe("games");
  expect(document.activeElement).toBe(nav);
});

it("switches the open dialog's tabs, not the view's, and the ring follows the tab", () => {
  enableController();
  useAppStore.getState().setActiveView("achievements");
  content.setAttribute("aria-busy", "false");
  const viewTabs = tabRow(content, ["milestones", "ladders"]);
  const dialogTabs = tabRow(modal(), ["general", "files", "notes"]);
  dialogTabs[0].focus();

  input("nextTab");
  expect(openTab(dialogTabs)).toBe("files");
  expect(openTab(viewTabs)).toBe("milestones");
  expect(document.activeElement).toBe(dialogTabs[1]);
  expect(dialogTabs[1].getAttribute("data-controller-selected")).toBe("true");
  input("previousTab");
  input("previousTab");
  expect(openTab(dialogTabs)).toBe("notes");
});

/** A Details-like dialog: its tab row, the open tab first, and two pictures
 *  the controller walks. A on a picture opens a viewer over it that pages
 *  with its Previous / Next buttons; Escape closes the viewer and, a frame
 *  later, hands focus back to the picture (like useDialogFocus). */
function picturesDialog() {
  enableController();
  useAppStore.getState().setActiveView("games");
  content.setAttribute("aria-busy", "false");
  const details = modal();
  const tabs = tabRow(details, ["general", "screenshots"], true);
  details.insertAdjacentHTML(
    "beforeend",
    `<button id="shot-1" data-controller-item="screenshot">1</button>
     <button id="shot-2" data-controller-item="screenshot">2</button>`,
  );
  place({
    general: [0, 0, 80, 30],
    screenshots: [90, 0, 80, 30],
    "shot-1": [0, 50, 200, 110],
    "shot-2": [210, 50, 200, 110],
  });
  const byId = (id: string) => document.getElementById(id)!;
  const paged: string[] = [];
  const opened = vi.fn();
  const openViewer = (from: HTMLElement) => {
    opened(from.id);
    const viewer = modal();
    viewer.setAttribute("data-controller-pager", "");
    viewer.innerHTML = `
      <button id="viewer-close" data-autofocus>Close</button>
      <button id="viewer-previous" data-controller-previous>Previous</button>
      <button id="viewer-next" data-controller-next>Next</button>`;
    for (const id of ["viewer-previous", "viewer-next"])
      byId(id).addEventListener("click", () => paged.push(id));
    byId("viewer-close").focus();
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      window.removeEventListener("keydown", close);
      viewer.remove();
      requestAnimationFrame(() => from.focus());
    };
    window.addEventListener("keydown", close);
  };
  for (const id of ["shot-1", "shot-2"])
    byId(id).addEventListener("click", () => openViewer(byId(id)));
  return { tabs, byId, paged, opened };
}

it("walks a dialog's pictures from its open tab, and A on the tab opens none of them", () => {
  const { tabs, byId, opened } = picturesDialog();
  // The ring on the open tab, like after Y opened Details.
  tabs[0].focus();
  input("nextTab");
  input("previousTab");
  expect(tabs[0].getAttribute("data-controller-selected")).toBe("true");

  input("confirm");
  frame();
  expect(opened).not.toHaveBeenCalled();
  expect(tabs[0].getAttribute("data-controller-selected")).toBe("true");

  input("down");
  expect(document.activeElement).toBe(byId("shot-1"));
  input("right");
  expect(document.activeElement).toBe(byId("shot-2"));
  input("left");
  expect(document.activeElement).toBe(byId("shot-1"));
});

it("moves the ring from a dialog's picture to the tab LB / RB opens, since the picture goes with its tab", () => {
  const { tabs, byId } = picturesDialog();
  input("down");
  expect(document.activeElement).toBe(byId("shot-1"));

  input("nextTab");
  expect(openTab(tabs)).toBe("screenshots");
  expect(document.activeElement).toBe(tabs[1]);
  expect(tabs[1].getAttribute("data-controller-selected")).toBe("true");
  expect(byId("shot-1").hasAttribute("data-controller-selected")).toBe(false);
});

it("opens a picture with A, pages it with Left / Right, and B comes back to the picture", () => {
  const { byId, paged, opened } = picturesDialog();
  input("down");
  input("right");
  input("confirm");
  frame();
  expect(opened).toHaveBeenCalledWith("shot-2");
  // No ring in the viewer, and none left on the dialog behind it.
  expect(document.querySelector('[data-controller-selected="true"]')).toBeNull();

  input("right");
  input("right");
  input("left");
  expect(paged).toEqual(["viewer-next", "viewer-next", "viewer-previous"]);

  input("back");
  frame();
  frame();
  expect(document.activeElement).toBe(byId("shot-2"));
  expect(byId("shot-2").getAttribute("data-controller-selected")).toBe("true");
});

function showSettings() {
  enableController();
  useAppStore.getState().setActiveView("settings");
  const nav = document.querySelector<HTMLElement>("#nav-now")!;
  nav.setAttribute("data-controller-active-view", "true");
  content.innerHTML = `
    <div id="settings" data-controller-controls>
      <nav id="settings-menu" data-controller-menu>
        <input id="settings-search" type="search" />
        <button id="menu-general" data-controller-page>General</button>
        <button id="menu-play" data-controller-page aria-current="page">Play</button>
      </nav>
      <div>
        <input id="switch-a" type="checkbox" />
        <button id="seg-off" aria-pressed="true">Off</button>
        <button id="seg-on" aria-pressed="false">On</button>
        <select id="reminder">
          <option value="off">Off</option>
          <option value="30" disabled>30 min</option>
          <option value="60">60 min</option>
        </select>
        <input id="switch-off" type="checkbox" disabled />
        <button id="reset">Reset</button>
      </div>
    </div>
  `;
  content.setAttribute("aria-busy", "false");
  // A wide window: the menu is a column left of the page.
  place({
    settings: [0, -50, 700, 300],
    "settings-menu": [0, -50, 160, 140],
    "settings-search": [0, -50, 160, 38],
    "menu-general": [0, 0, 160, 38],
    "menu-play": [0, 50, 160, 38],
    "switch-a": [600, 0, 40, 24],
    "seg-off": [500, 60, 60, 30],
    "seg-on": [570, 60, 60, 30],
    reminder: [520, 110, 120, 30],
    "switch-off": [600, 160, 40, 24],
    reset: [560, 210, 80, 30],
  });
  const byId = (id: string) => document.getElementById(id)!;
  return { nav, byId };
}

function place(at: Record<string, [number, number, number, number]>) {
  for (const [id, [left, top, width, height]] of Object.entries(at)) {
    const element = document.getElementById(id)!;
    element.scrollIntoView = vi.fn();
    element.getBoundingClientRect = () =>
      ({ left, top, width, height }) as DOMRect;
  }
}

it("goes down from the settings menu into the page when a narrow window puts the menu above it", () => {
  const { byId } = showSettings();
  place({
    settings: [0, 0, 700, 300],
    "settings-menu": [0, 0, 700, 40],
    "settings-search": [0, 0, 700, 38],
    "menu-general": [0, 40, 100, 38],
    "menu-play": [110, 40, 100, 38],
    "switch-a": [600, 100, 40, 24],
    "seg-off": [0, 150, 60, 30],
    "seg-on": [70, 150, 60, 30],
    reminder: [0, 200, 120, 30],
    "switch-off": [600, 250, 40, 24],
    reset: [0, 280, 80, 30],
  });
  byId("menu-play").focus();

  input("down");
  expect(document.activeElement).toBe(byId("seg-on"));
  input("left");
  expect(document.activeElement).toBe(byId("seg-off"));
  // Neither Left at the page's edge nor Up at its top goes back into the
  // menu above it: only B does.
  input("left");
  expect(document.activeElement).toBe(byId("seg-off"));
  for (let step = 0; step < 3; step++) input("up");
  expect(byId("settings-menu").contains(document.activeElement)).toBe(false);
  input("back");
  expect(document.activeElement).toBe(byId("menu-play"));
});

it("walks the settings menu and page with the controller and works their switches and buttons", () => {
  const { nav, byId } = showSettings();
  const segOn = vi.fn();
  byId("seg-on").addEventListener("click", segOn);
  nav.focus();

  // Right enters at the open page's menu item, then the page beside it.
  input("right");
  expect(document.activeElement).toBe(byId("menu-play"));
  expect(byId("menu-play").getAttribute("data-controller-selected")).toBe(
    "true",
  );
  input("up");
  expect(document.activeElement).toBe(byId("menu-general"));
  input("down");
  input("right");
  expect(document.activeElement).toBe(byId("seg-off"));
  input("right");
  input("confirm");
  expect(segOn).toHaveBeenCalledTimes(1);

  input("up");
  expect(document.activeElement).toBe(byId("switch-a"));
  input("confirm");
  expect((byId("switch-a") as HTMLInputElement).checked).toBe(true);
  // Nothing right of a switch: it stays, it doesn't jump to the next row.
  input("right");
  expect(document.activeElement).toBe(byId("switch-a"));

  // A switch that is off is skipped.
  input("down");
  input("down");
  expect(document.activeElement).toBe(byId("reminder"));
  input("down");
  expect(document.activeElement).toBe(byId("reset"));

  // No direction leaves the page: only B, for the open page's menu item.
  // Left from the menu goes on to the sidebar.
  input("left");
  expect(document.activeElement).toBe(byId("reset"));
  input("back");
  expect(document.activeElement).toBe(byId("menu-play"));
  input("left");
  expect(document.activeElement).toBe(nav);
});

it("skips what a pad can't finish: guides and Windows file and folder windows", () => {
  const { byId } = showSettings();
  byId("reset").insertAdjacentHTML(
    "beforebegin",
    '<button id="open-folder" data-controller-ignore="">Open folder</button>',
  );
  place({ "open-folder": [560, 185, 80, 30] });
  byId("reminder").focus();

  input("down");
  expect(document.activeElement).toBe(byId("reset"));
  input("up");
  expect(document.activeElement).not.toBe(byId("open-folder"));
});

/** A Reset-like question over Settings: Cancel (the safe answer, focused
 *  first) and Reset in its footer, a close button in its head. Either
 *  answer or Escape closes it, and a frame later focus goes back to the
 *  button that opened it (like useDialogFocus). */
function questionDialog(from: HTMLElement) {
  const dialog = modal();
  dialog.innerHTML = `
    <button id="dialog-close">Close</button>
    <p>Reset settings?</p>
    <div data-modal-footer>
      <button id="dialog-cancel" data-autofocus>Cancel</button>
      <button id="dialog-reset">Reset</button>
    </div>`;
  place({
    "dialog-close": [600, 100, 30, 30],
    "dialog-cancel": [300, 400, 100, 36],
    "dialog-reset": [410, 400, 100, 36],
  });
  const answered = vi.fn();
  const close = () => {
    dialog.remove();
    window.removeEventListener("keydown", onKey);
    requestAnimationFrame(() => from.focus());
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
  };
  window.addEventListener("keydown", onKey);
  for (const answer of ["cancel", "reset"])
    document
      .getElementById(`dialog-${answer}`)!
      .addEventListener("click", () => {
        answered(answer);
        close();
      });
  return answered;
}

it("answers a dialog's question with the controller: Left / Right pick a footer button, A presses it, the ring goes back", () => {
  const { byId } = showSettings();
  let answered = vi.fn();
  byId("reset").addEventListener("click", () => {
    answered = questionDialog(byId("reset"));
  });
  byId("reset").focus();

  input("confirm");
  frame();
  expect(document.activeElement).toBe(byId("dialog-cancel"));
  input("right");
  expect(document.activeElement).toBe(byId("dialog-reset"));
  expect(byId("dialog-reset").getAttribute("data-controller-selected")).toBe(
    "true",
  );
  input("left");
  expect(document.activeElement).toBe(byId("dialog-cancel"));
  input("right");
  input("confirm");
  expect(answered).toHaveBeenCalledWith("reset");
  frame();
  expect(document.activeElement).toBe(byId("reset"));
  expect(byId("reset").getAttribute("data-controller-selected")).toBe("true");

  // B closes it without an answer, and the ring goes back too.
  input("confirm");
  frame();
  input("back");
  expect(answered).not.toHaveBeenCalled();
  frame();
  expect(document.activeElement).toBe(byId("reset"));
  expect(byId("reset").getAttribute("data-controller-selected")).toBe("true");
});

it("rings what gets focus back after B, even when the dialog takes several frames to close", () => {
  const { byId } = showSettings();
  byId("reset").addEventListener("click", () => {
    const dialog = modal();
    dialog.innerHTML = `<div data-modal-footer><button id="slow-cancel" data-autofocus>Cancel</button></div>`;
    place({ "slow-cancel": [300, 400, 100, 36] });
    // A heavy view: closing takes three frames, focus comes back on the
    // fourth (useDialogFocus).
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      window.removeEventListener("keydown", onKey);
      const later = (frames: number, run: () => void) =>
        requestAnimationFrame(() =>
          frames > 1 ? later(frames - 1, run) : run(),
        );
      later(3, () => {
        dialog.remove();
        requestAnimationFrame(() => byId("reset").focus());
      });
    };
    window.addEventListener("keydown", onKey);
  });
  byId("reset").focus();
  input("confirm");
  frame();
  expect(document.activeElement).toBe(byId("slow-cancel"));

  input("back");
  for (let step = 0; step < 6; step++) frame();
  expect(document.activeElement).toBe(byId("reset"));
  expect(byId("reset").getAttribute("data-controller-selected")).toBe("true");
});

it("changes a settings dropdown with Left and Right, skipping choices that are off", () => {
  const { byId } = showSettings();
  const select = byId("reminder") as HTMLSelectElement;
  const changed = vi.fn();
  select.addEventListener("change", () => changed(select.value));
  select.focus();

  input("right");
  expect(select.value).toBe("60");
  expect(changed).toHaveBeenLastCalledWith("60");
  input("left");
  expect(select.value).toBe("off");
  expect(changed).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(select);
});

it("moves into the page with A on a settings menu item, past the page's guide link", async () => {
  enableController();
  useAppStore.getState().setActiveView("settings");
  content.setAttribute("aria-busy", "false");
  content.innerHTML = `
    <div data-controller-controls>
      <nav data-controller-menu>
        <button id="menu-general" data-controller-page aria-current="page">General</button>
        <button id="menu-play" data-controller-page>Play</button>
      </nav>
      <div id="page"></div>
    </div>
  `;
  const page = content.querySelector<HTMLElement>("#page")!;
  const showPage = (name: string) => {
    page.innerHTML = `
      <header><button id="${name}-guide">Show me how</button></header>
      <div data-row="${name}-a"><input id="${name}-switch" type="checkbox" /></div>
      <div data-row="${name}-b"><button id="${name}-button">Reset</button></div>
    `;
    for (const element of content.querySelectorAll<HTMLElement>("*"))
      element.scrollIntoView = vi.fn();
  };
  showPage("general");
  const menu = ["#menu-general", "#menu-play"].map(
    (id) => content.querySelector<HTMLElement>(id)!,
  );
  menu[1].addEventListener("click", () => {
    menu[0].removeAttribute("aria-current");
    menu[1].setAttribute("aria-current", "page");
    // Like React: the new page comes after the click.
    queueMicrotask(() => showPage("play"));
  });

  menu[1].focus();
  input("confirm");
  // React renders in a microtask, the next frame comes after it.
  await Promise.resolve();
  frame();
  const target = document.getElementById("play-switch");
  expect(document.activeElement).toBe(target);
  expect(target?.getAttribute("data-controller-selected")).toBe("true");

  // A on the page that is open already goes straight into it.
  menu[1].focus();
  input("confirm");
  await Promise.resolve();
  frame();
  expect(document.activeElement).toBe(document.getElementById("play-switch"));
});

it("goes back with B from deep in a settings page to its menu item, then to the sidebar, where B does nothing", () => {
  const { nav, byId } = showSettings();
  byId("reset").focus();

  input("back");
  expect(document.activeElement).toBe(byId("menu-play"));
  expect(byId("menu-play").getAttribute("data-controller-selected")).toBe(
    "true",
  );
  input("back");
  expect(document.activeElement).toBe(nav);
  // On the sidebar there is nothing further back: the ring stays.
  input("back");
  expect(document.activeElement).toBe(nav);
  expect(nav.getAttribute("data-controller-selected")).toBe("true");
});

it("walks the settings pages round with LB / RB, the ring on the new page's menu item", () => {
  const { nav, byId } = showSettings();
  const pages = [byId("menu-general"), byId("menu-play")];
  for (const page of pages) {
    page.addEventListener("click", () => {
      for (const other of pages)
        if (other === page) other.setAttribute("aria-current", "page");
        else other.removeAttribute("aria-current");
      // The open page's controls go, the new page's come.
      document.getElementById("switch-a")?.remove();
    });
  }
  byId("switch-a").focus();

  // Play is the last page: RB goes round to General.
  input("nextTab");
  expect(pages[0].getAttribute("aria-current")).toBe("page");
  expect(document.activeElement).toBe(pages[0]);
  expect(pages[0].getAttribute("data-controller-selected")).toBe("true");
  input("previousTab");
  expect(pages[1].getAttribute("aria-current")).toBe("page");
  expect(document.activeElement).toBe(pages[1]);

  // From the sidebar the page changes, the ring stays on the sidebar.
  nav.focus();
  input("nextTab");
  expect(pages[0].getAttribute("aria-current")).toBe("page");
  expect(document.activeElement).toBe(nav);
});

it("stays on the language dropdown when the new language builds the page anew", () => {
  enableController();
  useAppStore.getState().setActiveView("settings");
  content.setAttribute("aria-busy", "false");
  // Like App: a new language remounts the page, every element is new.
  let build = 0;
  const render = (language: string) => {
    build += 1;
    content.innerHTML = `
      <div data-controller-controls>
        <nav data-controller-menu>
          <button id="menu-general" aria-current="page">General</button>
        </nav>
        <div data-row="theme"><input type="checkbox" /></div>
        <div data-row="language">
          <span>Language</span>
          <select id="language-${build}">
            <option value="system">System</option>
            <option value="en">English</option>
            <option value="de">Deutsch</option>
          </select>
        </div>
      </div>
    `;
    for (const element of content.querySelectorAll<HTMLElement>("*"))
      element.scrollIntoView = vi.fn();
    const select = content.querySelector<HTMLSelectElement>("select")!;
    select.value = language;
    select.addEventListener("change", () => render(select.value));
    return select;
  };
  render("system").focus();

  input("right");
  frame();
  const rebuilt = content.querySelector<HTMLSelectElement>("select")!;
  expect(rebuilt.id).toBe("language-2");
  expect(rebuilt.value).toBe("en");
  expect(document.activeElement).toBe(rebuilt);
  expect(rebuilt.getAttribute("data-controller-selected")).toBe("true");

  // Right goes straight on to the next language.
  input("right");
  frame();
  expect(content.querySelector("select")!.value).toBe("de");
  expect(document.activeElement?.id).toBe("language-3");
});

it("leaves the settings controls to the keyboard's own keys", () => {
  const { nav, byId } = showSettings();
  byId("switch-a").focus();
  expect(press("ArrowDown").defaultPrevented).toBe(false);
  expect(document.activeElement).toBe(byId("switch-a"));

  // From the sidebar, Right still enters the view to scroll it.
  nav.focus();
  press("ArrowRight");
  expect(document.activeElement).toBe(content);
});

/* docs/console-mode-plan.md, "Controller": while console mode covers the app
   and no dialog is on top, the pad drives console mode, not the page under
   it. A dialog on top works as everywhere else. */
it("hands every pad action to console mode while it is open, and none to the page under it", async () => {
  const { openConsoleMode, closeConsoleMode } =
    await import("./consoleMode/consoleModeState");
  const { CONSOLE_INPUT_EVENT } = await import("./controllerBridge");
  const card = finishLoading() as HTMLElement;
  const received: string[] = [];
  const listener = (event: Event) =>
    received.push((event as CustomEvent<{ action: string }>).detail.action);
  window.addEventListener(CONSOLE_INPUT_EVENT, listener);
  await openConsoleMode();
  try {
    for (const action of [
      "right",
      "confirm",
      "openDetails",
      "nextTab",
      "back",
      "toggleFullscreen",
    ])
      input(action);

    expect(received).toEqual([
      "right",
      "confirm",
      "openDetails",
      "nextTab",
      "back",
      "toggleFullscreen",
    ]);
    expect(card.hasAttribute("data-controller-selected")).toBe(false);
    expect(useAppStore.getState().activeView).toBe("now");
  } finally {
    window.removeEventListener(CONSOLE_INPUT_EVENT, listener);
    await closeConsoleMode();
  }
});

it("lets B close a dialog on top of console mode, as everywhere else", async () => {
  const { openConsoleMode, closeConsoleMode } =
    await import("./consoleMode/consoleModeState");
  const { CONSOLE_INPUT_EVENT } = await import("./controllerBridge");
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.innerHTML =
    '<button id="leave" data-controller-item="dialog">Leave</button>';
  document.body.appendChild(dialog);
  // Dialogs close on Escape; the bridge sends it to the window.
  const escapes = vi.fn();
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") escapes();
  };
  window.addEventListener("keydown", onKey);
  const received = vi.fn();
  window.addEventListener(CONSOLE_INPUT_EVENT, received);
  await openConsoleMode();
  try {
    document.querySelector<HTMLElement>("#leave")!.scrollIntoView = vi.fn();
    document.querySelector<HTMLElement>("#leave")!.focus();
    input("back");

    expect(escapes).toHaveBeenCalledTimes(1);
    expect(received).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(CONSOLE_INPUT_EVENT, received);
    window.removeEventListener("keydown", onKey);
    await closeConsoleMode();
  }
});

/* docs/console-mode-plan.md: the pad's Menu / Options button opens console
   mode (in fullscreen) instead of plain fullscreen. F11 and the title bar
   button stay plain fullscreen. */
it("opens console mode with the Menu button from the normal app", async () => {
  const { consoleModeOpen, closeConsoleMode } =
    await import("./consoleMode/consoleModeState");
  try {
    input("toggleFullscreen");
    await Promise.resolve();
    expect(consoleModeOpen()).toBe(true);
  } finally {
    await closeConsoleMode();
  }
});

it("leaves the Menu button alone while a dialog is open: B closes the dialog first", async () => {
  const { consoleModeOpen } = await import("./consoleMode/consoleModeState");
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  document.body.appendChild(dialog);

  input("toggleFullscreen");
  await Promise.resolve();

  expect(consoleModeOpen()).toBe(false);
});

/** Four rows of two game cards inside a scrollable viewport whose card rects
 *  follow `scrollTop`, just like a real My Games grid. */
function scrollableLibrary() {
  enableController();
  useAppStore.getState().setActiveView("games");
  content.setAttribute("aria-busy", "false");
  const ids = [
    "r1-c1",
    "r1-c2",
    "r2-c1",
    "r2-c2",
    "r3-c1",
    "r3-c2",
    "r4-c1",
    "r4-c2",
  ];
  content.innerHTML = ids
    .map(
      (id) =>
        `<article id="${id}" data-controller-item="game-card" tabindex="-1">${id}</article>`,
    )
    .join("");
  const viewportTop = 60;
  const viewportHeight = 520;
  content.getBoundingClientRect = () =>
    ({
      left: 200,
      top: viewportTop,
      width: 800,
      height: viewportHeight,
    }) as DOMRect;
  let scrollTop = 0;
  content.scrollBy = (options?: ScrollToOptions | number) => {
    const delta = typeof options === "number" ? 0 : (options?.top ?? 0);
    scrollTop = Math.max(0, scrollTop + delta);
  };
  ids.forEach((id, index) => {
    const row = Math.floor(index / 2);
    const col = index % 2;
    const card = document.getElementById(id)!;
    card.scrollIntoView = vi.fn();
    card.getBoundingClientRect = () =>
      ({
        left: 220 + col * 220,
        top: viewportTop + 40 + row * 260 - scrollTop,
        width: 180,
        height: 240,
      }) as DOMRect;
  });
  return {
    byId: (id: string) => document.getElementById(id)!,
    setScrollTop: (value: number) => {
      scrollTop = value;
    },
  };
}

it("selects the visible scrolled row in My Games when pressing Right from the sidebar or nothing", () => {
  const { byId, setScrollTop } = scrollableLibrary();
  const gamesNav = document.querySelector<HTMLElement>("#nav-games")!;
  gamesNav.setAttribute("data-controller-active-view", "true");
  gamesNav.focus();

  // Scroll down so Row 1 and Row 2 are above the viewport and Row 3 is on screen.
  setScrollTop(520);
  input("right");
  expect(document.activeElement).toBe(byId("r3-c1"));
  expect(byId("r3-c1").getAttribute("data-controller-selected")).toBe("true");
  expect(byId("r1-c1").scrollIntoView).not.toHaveBeenCalled();

  // With nothing focused after scrolling down further, Right lands on Row 4.
  byId("r3-c1").blur();
  setScrollTop(780);
  input("right");
  expect(document.activeElement).toBe(byId("r4-c1"));

  // Keyboard ArrowRight from nothing focused also lands on the visible row.
  byId("r4-c1").blur();
  setScrollTop(520);
  press("ArrowRight");
  expect(document.activeElement).toBe(byId("r3-c1"));
});

it("selects the visible scrolled row instead of jumping back to row 1 when the focused card scrolled off-screen", () => {
  const { byId, setScrollTop } = scrollableLibrary();
  // Start focused on the first card in Row 1, as when entering My Games.
  byId("r1-c1").focus();

  // Scroll down 520 px with the right stick (260 ms at 2000 px/s) until Row 1
  // and Row 2 are above the viewport and Row 3 is the top visible row.
  tilt(1);
  frameAt(0);
  for (let time = 20; time <= 260; time += 20) {
    tilt(1);
    frameAt(time);
  }
  tilt(0);
  input("right");
  expect(document.activeElement).toBe(byId("r3-c1"));
  expect(byId("r1-c2").scrollIntoView).not.toHaveBeenCalled();

  // Once on the visible row, Right moves normally to the next card in Row 3.
  input("right");
  expect(document.activeElement).toBe(byId("r3-c2"));

  // Scrolling back up so Row 3 is off-screen below and Row 1 is visible again.
  setScrollTop(0);
  input("down");
  expect(document.activeElement).toBe(byId("r1-c1"));

  // Scrolling only slightly so the focused card is still visible keeps normal movement.
  setScrollTop(60);
  input("right");
  expect(document.activeElement).toBe(byId("r1-c2"));
});

it("selects the visible session in My History after scrolling down", () => {
  enableController();
  useAppStore.getState().setActiveView("history");
  const nav = document.querySelector<HTMLElement>("#nav-now")!;
  nav.setAttribute("data-controller-active-view", "true");
  content.setAttribute("aria-busy", "false");
  content.innerHTML = ["s1", "s2", "s3", "s4"]
    .map(
      (id) =>
        `<article id="${id}" data-controller-item="history-session" tabindex="0">${id}</article>`,
    )
    .join("");
  content.getBoundingClientRect = () =>
    ({ left: 200, top: 60, width: 800, height: 200 }) as DOMRect;
  let scrollTop = 240;
  ["s1", "s2", "s3", "s4"].forEach((id, index) => {
    const row = document.getElementById(id)!;
    row.scrollIntoView = vi.fn();
    row.getBoundingClientRect = () =>
      ({
        left: 200,
        top: 60 + index * 120 - scrollTop,
        width: 600,
        height: 100,
      }) as DOMRect;
  });

  nav.focus();
  input("right");
  expect(document.activeElement?.id).toBe("s3");

  // Focused on s1, then scrolled down past s1 and s2: Down lands on s3.
  document.getElementById("s1")!.focus();
  scrollTop = 240;
  input("down");
  expect(document.activeElement?.id).toBe("s3");
});
