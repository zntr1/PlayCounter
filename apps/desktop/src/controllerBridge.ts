import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  consoleModeOpen,
  openConsoleMode,
} from "./consoleMode/consoleModeState";
import { currentPlatform } from "./platform";
import { returnToRunningGame } from "./returnToGame";
import { useAppStore } from "./store";
import {
  firstVisibleControllerIndex,
  isControllerItemVisible,
  isLeftmostVisualItem,
  nextControllerIndex,
  type ControllerAction,
  type ControllerItemRect,
} from "./controllerInput";
import { setControllerKind, type ControllerKind } from "./controllerKind";

type ControllerEvent = {
  action: ControllerAction;
  at: number;
  kind?: ControllerKind;
  /** With "scroll": the right stick's tilt, -1 (up) to 1 (down), 0 let go. */
  scroll?: number;
  /** With "reveal": true when PlayCounter was already visible and focused. */
  alreadyInFront?: boolean;
};

export const CONTROLLER_MODE_EVENT = "playcounter:controller-mode";
export const CONTROLLER_LIBRARY_VIEW_EVENT =
  "playcounter:controller-library-view";
/** Sent to the selected game card: Y / Triangle asks for its Details. */
export const CONTROLLER_DETAILS_EVENT = "playcounter:controller-details";
/** Sent to the window when B would leave the view: a view with something to
 *  undo first (My History's game filter) cancels the event and does that. */
export const CONTROLLER_BACK_EVENT = "playcounter:controller-back";
/** Sent to the window instead of navigating while console mode covers the
 *  app and no dialog is on top: console mode reads the pad itself. */
export const CONSOLE_INPUT_EVENT = "playcounter:console-input";

type ControllerBridgeState = {
  armed: boolean;
  disposed: boolean;
  /** What the watcher was started for: "navigation|counting", or false. */
  watching: string | false;
  teardown: Array<() => void>;
};

let bridge: ControllerBridgeState | null = null;

function controllerSupported() {
  try {
    return currentPlatform() === "windows";
  } catch {
    return false;
  }
}

async function setWatcher(
  state: ControllerBridgeState,
  flags: { navigation: boolean; counting: boolean; screenshot: boolean },
  readPads = shouldReadPads(state),
) {
  // Reading pads for auto pause alone sends no actions: the watcher only
  // notes when a pad last moved (play_activity asks for it).
  const enabled =
    flags.navigation || flags.counting || flags.screenshot || readPads;
  const watching = enabled
    ? `${flags.navigation}|${flags.counting}|${flags.screenshot}`
    : false;
  if (state.disposed || bridge !== state || state.watching === watching) return;
  state.watching = watching;
  try {
    // Starting again replaces a watcher started for other settings.
    if (enabled) await invoke("controller_watch_start", flags);
    else await invoke("controller_watch_stop");
  } catch (error) {
    state.watching = false;
    console.warn("controller watcher command failed", error);
  }
}

function shouldWatch(state: ControllerBridgeState) {
  const settings = useAppStore.getState().settings;
  return (
    state.armed &&
    settings.gameLaunchingEnabled === true &&
    settings.controllerNavigationEnabled === true
  );
}

/** Counting with the controller works on its own, also with navigation off
 *  (docs/counters-plan.md). */
function shouldCount(state: ControllerBridgeState) {
  return (
    state.armed &&
    useAppStore.getState().settings.controllerCountingEnabled === true
  );
}

/** The screenshot combo works on its own too
 *  (docs/controller-screenshot-plan.md). */
function shouldTakeScreenshots(state: ControllerBridgeState) {
  return (
    state.armed &&
    useAppStore.getState().settings.controllerScreenshotEnabled === true
  );
}

/** Auto pause counts controller input as input while a game runs on this
 *  PC (docs/auto-pause-plan.md). */
function shouldReadPads(state: ControllerBridgeState) {
  const { settings, activeSessions } = useAppStore.getState();
  return (
    state.armed &&
    settings.autoPauseEnabled === true &&
    activeSessions.some((session) => !session.timer && !session.console)
  );
}

function syncWatcher(state: ControllerBridgeState) {
  const navigation = shouldWatch(state);
  if (!navigation) {
    clearControllerSelection();
    emitControllerMode(false);
  }
  void setWatcher(state, {
    navigation,
    counting: shouldCount(state),
    screenshot: shouldTakeScreenshots(state),
  });
}

function emitControllerMode(active: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(CONTROLLER_MODE_EVENT, { detail: { active } }),
  );
}

export function deactivateControllerMode() {
  clearControllerSelection();
  emitControllerMode(false);
}

function track(
  state: ControllerBridgeState,
  registration: Promise<UnlistenFn>,
) {
  let unlisten: UnlistenFn | null = null;
  let cancelled = false;
  void registration.then(
    (handler) => {
      if (cancelled) handler();
      else unlisten = handler;
    },
    (error) => console.warn("controller listener failed", error),
  );
  state.teardown.push(() => {
    cancelled = true;
    unlisten?.();
    unlisten = null;
  });
}

// The keyboard and the controller walk only the cards and the sidebar: its
// views, the library's source tabs under My Games, and My Games's fold toggle.
// The controls above the cards keep their own keyboard behavior. Inside a
// dialog every item is reachable, and so are the buttons of its footer
// (Modal's answers, like Cancel and Reset), since that is the only way to
// answer it. The controller also walks every control of a
// [data-controller-controls] region (Settings); the keyboard leaves those to
// Tab and their own keys.
const SIDEBAR_ROLES = new Set(["navigation", "library-tab", "sidebar-toggle"]);
const NAVIGABLE_ROLES = new Set(["game-card", ...SIDEBAR_ROLES]);
// My History's sessions (A filters by the game, B drops the filter) and its
// range chips: the pad walks them. The keyboard keeps the rows' own arrow
// keys and Tab for the chips.
const PAD_ROLES = new Set(["history-session", "history-filter"]);
const CONTROLS = [
  "button",
  "select",
  "a[href]",
  'input[type="checkbox"]',
  'input[type="radio"]',
];
const CONTROL_SELECTOR = CONTROLS.map(
  (control) => "[data-controller-controls] " + control,
).join(", ");
const DIALOG_ITEM_SELECTOR = [
  "[data-controller-item]",
  ...CONTROLS.map((control) => "[data-modal-footer] " + control),
].join(", ");

function isSidebarItem(item: Element) {
  return SIDEBAR_ROLES.has(item.getAttribute("data-controller-item") ?? "");
}

function isSidebarToggle(item: Element) {
  return item.getAttribute("data-controller-item") === "sidebar-toggle";
}

function sidebarToggleFor(item: HTMLElement, sidebarItems: HTMLElement[]) {
  if (item.getAttribute("data-controller-item") !== "navigation")
    return undefined;
  return sidebarItems.find(
    (candidate) =>
      isSidebarToggle(candidate) &&
      candidate.parentElement === item.parentElement,
  );
}

function sidebarToggleOwner(toggle: HTMLElement, sidebarItems: HTMLElement[]) {
  if (!isSidebarToggle(toggle)) return undefined;
  return sidebarItems.find(
    (candidate) =>
      candidate.getAttribute("data-controller-item") === "navigation" &&
      candidate.parentElement === toggle.parentElement,
  );
}

function isControl(item: Element) {
  return (
    !item.hasAttribute("data-controller-item") &&
    item.closest("[data-controller-controls]") !== null
  );
}

function isNavigableItem(item: Element, keyboard = false) {
  const role = item.getAttribute("data-controller-item") ?? "";
  return (
    NAVIGABLE_ROLES.has(role) ||
    (!keyboard && (PAD_ROLES.has(role) || isControl(item)))
  );
}

function topDialog() {
  return [
    ...document.querySelectorAll<HTMLElement>(
      '[role="dialog"][aria-modal="true"]',
    ),
  ].at(-1);
}

function isShown(item: HTMLElement, root: Document | HTMLElement) {
  if (item.offsetParent === null) return false;
  for (
    let current: HTMLElement | null = item;
    current;
    current = current.parentElement
  ) {
    const style = getComputedStyle(current);
    if (
      current.hidden ||
      current.getAttribute("aria-hidden") === "true" ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) < 0.05
    ) {
      return false;
    }
    if (current === root) break;
  }
  return true;
}

function controllerItems(keyboard = false) {
  if (typeof document === "undefined") return [];
  const root: Document | HTMLElement = topDialog() ?? document;
  const selector =
    root !== document
      ? DIALOG_ITEM_SELECTOR
      : keyboard
        ? "[data-controller-item]"
        : "[data-controller-item], " + CONTROL_SELECTOR;
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(
    (item, index, items) => {
      if (items.indexOf(item) !== index || item.offsetParent === null)
        return false;
      if (root === document && !isNavigableItem(item, keyboard)) return false;
      // [data-controller-ignore]: what a pad can't finish, like a guide or a
      // button that opens a Windows file or folder window.
      if (
        item.hasAttribute("disabled") ||
        item.getAttribute("aria-disabled") === "true" ||
        item.matches("[data-controller-launch]") ||
        item.closest("[data-controller-ignore]")
      ) {
        return false;
      }
      const card = item.closest<HTMLElement>(
        '[data-controller-item="game-card"]',
      );
      if (card && card !== item) return false;
      return isShown(item, root);
    },
  );
}

function clearControllerSelection() {
  if (typeof document === "undefined") return;
  for (const item of document.querySelectorAll<HTMLElement>(
    '[data-controller-selected="true"]',
  )) {
    item.removeAttribute("data-controller-selected");
  }
}

function focusItem(item: HTMLElement | undefined) {
  if (!item) return;
  clearControllerSelection();
  item.setAttribute("data-controller-selected", "true");
  item.scrollIntoView({
    block:
      item.getAttribute("data-controller-item") === "game-card"
        ? "center"
        : "nearest",
    inline: "nearest",
  });
  item.focus({ preventScroll: true });
}

function focusFirstItemWhenReady(
  state: ControllerBridgeState,
  attempt = 0,
  preferRunning = false,
) {
  if (
    bridge !== state ||
    state.disposed ||
    !shouldWatch(state) ||
    useAppStore.getState().activeView !== "games"
  )
    return;
  // The sidebar can paint before the deferred library has mounted. Wait for
  // that commit instead of selecting a navigation button from the loading view.
  if (
    typeof document !== "undefined" &&
    document.querySelector('[data-controller-content][aria-busy="true"]')
  ) {
    globalThis.requestAnimationFrame?.(() =>
      focusFirstItemWhenReady(state, 0, preferRunning),
    );
    return;
  }
  const items = controllerItems();
  const first = preferredControllerItem(items, preferRunning);
  if (first) {
    focusItem(first);
    return;
  }
  if (attempt >= 4 || !globalThis.requestAnimationFrame) return;
  globalThis.requestAnimationFrame(() =>
    focusFirstItemWhenReady(state, attempt + 1, preferRunning),
  );
}

function focusViewContentWhenReady(
  keyboard: boolean,
  view = useAppStore.getState().activeView,
) {
  if (!globalThis.requestAnimationFrame) return;
  globalThis.requestAnimationFrame(() => {
    // Not gated on the controller setting: the keyboard opens views too.
    if (
      useAppStore.getState().activeView !== view ||
      !bridge ||
      bridge.disposed
    )
      return;
    const content = document.querySelector<HTMLElement>(
      '[data-controller-content="true"]',
    );
    if (!content) return;
    if (content.getAttribute("aria-busy") === "true") {
      focusViewContentWhenReady(keyboard, view);
      return;
    }
    const contentItems = controllerItems(keyboard).filter((item) =>
      content.contains(item),
    );
    const preferred = preferredControllerItem(contentItems);
    if (preferred) {
      focusItem(preferred);
      return;
    }
    // With nothing to select, the controller stays where it is. The keyboard
    // moves into the view so the arrow keys scroll it.
    if (!keyboard) return;
    clearControllerSelection();
    content.focus({ preventScroll: true });
  });
}

function scrollContainerFor(item: HTMLElement | undefined) {
  if (!item) return null;
  const container = item.closest<HTMLElement>(
    "[data-controller-scroll], [data-controller-content]",
  );
  if (!container || container.closest("aside")) return null;
  return container;
}

function isItemVisibleInScrollContainer(item: HTMLElement) {
  const container = scrollContainerFor(item);
  if (!container) return true;
  return isControllerItemVisible(
    item.getBoundingClientRect(),
    container.getBoundingClientRect(),
  );
}

function firstVisibleItem(items: HTMLElement[]) {
  if (items.length === 0) return undefined;
  const container = scrollContainerFor(items[0]);
  if (!container) return items[0];
  const index = firstVisibleControllerIndex(
    items.map((item) => item.getBoundingClientRect()),
    container.getBoundingClientRect(),
  );
  return items[index] ?? items[0];
}

function preferredControllerItem(items: HTMLElement[], preferRunning = false) {
  if (preferRunning) {
    const running = items.find(
      (item) =>
        item.getAttribute("data-controller-item") === "game-card" &&
        item.getAttribute("data-controller-running") === "true",
    );
    if (running) return running;
  }
  const gameCards = items.filter(
    (item) => item.getAttribute("data-controller-item") === "game-card",
  );
  if (gameCards.length > 0) return firstVisibleItem(gameCards);
  // Settings: the menu item of the page that is open.
  const openSettingsPage = items.find(
    (item) => isControl(item) && item.getAttribute("aria-current") === "page",
  );
  if (openSettingsPage) return openSettingsPage;
  const contentItems = items.filter((item) =>
    item.closest('[data-tour="content"]'),
  );
  if (contentItems.length > 0) return firstVisibleItem(contentItems);
  return items[0];
}

function activeNavigationItem() {
  return document.querySelector<HTMLElement>(
    '[data-controller-active-view="true"]',
  );
}

function focusActiveNavigationItem() {
  const active = activeNavigationItem();
  if (active) focusItem(active);
}

function moveWithinItems(
  items: HTMLElement[],
  selected: HTMLElement,
  action: Extract<ControllerAction, "up" | "down" | "left" | "right">,
  readingOrder = true,
) {
  const current = items.indexOf(selected);
  if (current < 0) return;
  const rects: ControllerItemRect[] = items.map((item) =>
    item.getBoundingClientRect(),
  );
  focusItem(
    items[nextControllerIndex(rects, current, action, { readingOrder })],
  );
}

// Settings: in a wide window the menu is a column beside the open page. Up
// and Down stay in their column, Right goes from the menu into the page. In a
// narrow one the menu is a row above the page and Down goes into it. No
// direction leads out of the page again: B goes back to its menu item (in
// with A, out with B). Left from the menu goes to the sidebar. On a dropdown
// Left and Right change its value: a pad can't work its list.
function moveAmongControls(
  items: HTMLElement[],
  selected: HTMLElement,
  action: Extract<ControllerAction, "up" | "down" | "left" | "right">,
) {
  if (
    selected instanceof HTMLSelectElement &&
    (action === "left" || action === "right")
  ) {
    stepSelect(selected, action === "right" ? 1 : -1);
    return;
  }
  const controls = items.filter(isControl);
  const region = selected.closest<HTMLElement>("[data-controller-controls]");
  const menu =
    region?.querySelector<HTMLElement>("[data-controller-menu]") ?? null;
  const inMenu = menu?.contains(selected) ?? false;
  const pageControls = controls.filter((item) => !menu?.contains(item));
  if (action === "right") {
    moveWithinItems(inMenu ? controls : pageControls, selected, action, false);
    return;
  }
  const menuBeside =
    region !== null &&
    menu !== null &&
    menu.getBoundingClientRect().width <
      region.getBoundingClientRect().width / 2;
  const column = !inMenu
    ? pageControls
    : menuBeside
      ? controls.filter((item) => menu.contains(item))
      : controls;
  if (action === "left") {
    const rects: ControllerItemRect[] = column.map((item) =>
      item.getBoundingClientRect(),
    );
    if (isLeftmostVisualItem(rects, column.indexOf(selected))) {
      if (inMenu) focusActiveNavigationItem();
      return;
    }
  }
  moveWithinItems(column, selected, action, false);
}

function stepSelect(select: HTMLSelectElement, step: 1 | -1) {
  for (
    let index = select.selectedIndex + step;
    index >= 0 && index < select.options.length;
    index += step
  ) {
    const option = select.options[index]!;
    if (option.disabled || option.hidden) continue;
    const followRebuilt = rememberControlPlace(select);
    select.selectedIndex = index;
    // React's onChange listens for this event.
    select.dispatchEvent(new Event("change", { bubbles: true }));
    followRebuilt();
    return;
  }
}

// A change can build the page anew: a new language remounts it. The ring
// then moves to the control in the same place of the same settings row, so
// the next press goes on from there. Taken before the change, called after.
function rememberControlPlace(control: HTMLElement) {
  const row = control.closest("[data-row]");
  const rowId = row?.getAttribute("data-row");
  if (!row || !rowId) return () => {};
  const rowControls = (element: Element) =>
    controllerItems().filter(
      (item) => isControl(item) && element.contains(item),
    );
  const place = rowControls(row).indexOf(control);
  const follow = (attempt: number) => {
    globalThis.requestAnimationFrame?.(() => {
      if (control.isConnected) {
        if (attempt < 2) follow(attempt + 1);
        return;
      }
      // Something else took focus meanwhile: leave it there.
      if (document.activeElement && document.activeElement !== document.body)
        return;
      const rebuilt = [...document.querySelectorAll("[data-row]")].find(
        (element) => element.getAttribute("data-row") === rowId,
      );
      const replacement = rebuilt ? rowControls(rebuilt)[place] : undefined;
      if (replacement) focusItem(replacement);
    });
  };
  return () => follow(0);
}

function activateItem(item: HTMLElement | undefined, keyboard: boolean) {
  if (!item) return;
  const role = item.getAttribute("data-controller-item");
  if (role === "sidebar-toggle") {
    item.click();
    return;
  }
  if (isSidebarItem(item) || role === "view-link") {
    item.click();
    // The controller stays on the sidebar, except in My Games (and its source
    // tabs) where the cards are what it moves through.
    if (
      keyboard ||
      role === "view-link" ||
      useAppStore.getState().activeView === "games"
    ) {
      focusViewContentWhenReady(keyboard);
    }
    return;
  }
  // A settings menu item opens its page and moves into it.
  if (item.matches("[data-controller-menu] [data-controller-page]")) {
    const region = item.closest("[data-controller-controls]");
    item.click();
    focusPageWhenReady(region);
    return;
  }
  const launchControl = item.matches("[data-controller-launch]")
    ? item
    : item.querySelector<HTMLElement>("[data-controller-launch]");
  if (launchControl) {
    launchControl.click();
    focusOpenedDialogWhenReady();
    return;
  }
  if (item instanceof HTMLSelectElement && "showPicker" in item) {
    try {
      item.showPicker();
      return;
    } catch {
      // Fall back to the regular click below.
    }
  }
  const followRebuilt = isControl(item) ? rememberControlPlace(item) : () => {};
  const dialog = topDialog();
  item.click();
  focusOpenedDialogWhenReady();
  // An answer that closes its dialog: the ring follows focus back.
  if (dialog?.contains(item)) ringFocusWhenBack(dialog);
  followRebuilt();
  followKey(item);
}

// A control the view swaps for another one when it is pressed (a range chip
// in My History becomes a stepper): the ring follows its
// data-controller-key to the new element.
function followKey(item: HTMLElement, attempt = 0) {
  const key = item.getAttribute("data-controller-key");
  if (!key) return;
  globalThis.requestAnimationFrame?.(() => {
    if (item.isConnected) {
      if (attempt < 2) followKey(item, attempt + 1);
      return;
    }
    const next = [
      ...document.querySelectorAll<HTMLElement>("[data-controller-key]"),
    ].find((element) => element.getAttribute("data-controller-key") === key);
    if (next) focusItem(next);
  });
}

// The first control of the open settings page's first row, once the page
// has rendered. The guide link in the page's head stays out: A on it would
// start a guide.
function focusPageWhenReady(region: Element | null, attempt = 0) {
  globalThis.requestAnimationFrame?.(() => {
    if (!region?.isConnected) return;
    const menu = region.querySelector("[data-controller-menu]");
    const first = controllerItems().find(
      (item) =>
        isControl(item) &&
        region.contains(item) &&
        !menu?.contains(item) &&
        item.closest("[data-row]") !== null,
    );
    if (first) focusItem(first);
    else if (attempt < 2) focusPageWhenReady(region, attempt + 1);
  });
}

/** For a dialog that swaps its buttons: selects the one it names, so A /
 *  Cross never lands on a button the player did not pick. */
export function selectControllerItem(item: HTMLElement | null | undefined) {
  if (!item) return;
  if (document.documentElement.getAttribute("data-controller-mode") === "true")
    focusItem(item);
  else item.focus();
}

function selectedGameCard() {
  return document.querySelector<HTMLElement>(
    '[data-controller-item="game-card"][data-controller-selected="true"]',
  );
}

// Y / Triangle opens Details of the selected card. In a dialog the button
// does nothing.
function openSelectedDetails() {
  if (topDialog()) return;
  const card = selectedGameCard();
  if (!card) return;
  card.dispatchEvent(new CustomEvent(CONTROLLER_DETAILS_EVENT));
  focusOpenedDialogWhenReady();
}

// LB / RB (L1 / R1) open the tab before or after the open one, round like
// the arrow keys: in the open dialog, else in the view. A ring on the tab
// row moves along. In a dialog the ring always goes to the new tab: a ring
// in the old tab's content (a picture in Details) would go with it.
function switchTab(step: 1 | -1) {
  const dialog = topDialog();
  const scope =
    dialog ??
    document.querySelector<HTMLElement>('[data-controller-content="true"]');
  if (!scope) return;
  const tablist = [
    ...scope.querySelectorAll<HTMLElement>('[role="tablist"]'),
  ].find((list) => isShown(list, scope));
  if (tablist) {
    stepThrough(
      [...tablist.querySelectorAll<HTMLElement>('[role="tab"]')],
      scope,
      (tab) => tab.getAttribute("aria-selected") === "true",
      step,
      dialog !== undefined || tablist.contains(document.activeElement),
    );
    return;
  }
  // Settings has no tabs: LB / RB walk its pages. A ring anywhere in
  // Settings moves to the new page's menu item, since the page it was on
  // goes away.
  const region = dialog
    ? null
    : scope.querySelector<HTMLElement>("[data-controller-controls]");
  if (!region) return;
  stepThrough(
    menuPages(region),
    scope,
    (page) => page.getAttribute("aria-current") === "page",
    step,
    region.contains(document.activeElement),
  );
}

function stepThrough(
  items: HTMLElement[],
  scope: HTMLElement,
  isOpen: (item: HTMLElement) => boolean,
  step: 1 | -1,
  ringFollows: boolean,
) {
  const shown = items.filter(
    (item) =>
      isShown(item, scope) &&
      !item.hasAttribute("disabled") &&
      item.getAttribute("aria-disabled") !== "true",
  );
  if (shown.length < 2) return;
  const current = shown.findIndex(isOpen);
  const next =
    current < 0
      ? shown[step > 0 ? 0 : shown.length - 1]
      : shown[(current + step + shown.length) % shown.length];
  next?.click();
  if (ringFollows) focusItem(next);
}

/** Settings' menu items, one per page. */
function menuPages(region: Element) {
  return [
    ...region.querySelectorAll<HTMLElement>(
      "[data-controller-menu] [data-controller-page]",
    ),
  ];
}

/** The menu item of the settings page that is open. */
function openPageItem(region: Element | null) {
  return region
    ? menuPages(region).find(
        (page) => page.getAttribute("aria-current") === "page",
      )
    : undefined;
}

// X / Square asks to close the game on the selected card. Only a running
// card has a stop control; in a dialog the button does nothing.
function stopSelectedGame() {
  if (topDialog()) return;
  const stopControl = selectedGameCard()?.querySelector<HTMLButtonElement>(
    "[data-controller-stop]",
  );
  if (!stopControl || stopControl.disabled) return;
  stopControl.click();
  focusOpenedDialogWhenReady();
}

// The ring goes into the dialog on top, also when it opened over another,
// like the screenshot viewer over Details. A dialog that pages
// ([data-controller-pager], the viewer) gets no ring: Left / Right turn its
// pages, B closes it.
function focusOpenedDialogWhenReady(attempt = 0) {
  if (!globalThis.requestAnimationFrame) return;
  globalThis.requestAnimationFrame(() => {
    const dialog = topDialog();
    if (dialog?.hasAttribute("data-controller-pager")) {
      clearControllerSelection();
    } else if (dialog) {
      const items = controllerItems();
      const preferred =
        dialog.querySelector<HTMLElement>("[data-autofocus]") ??
        preferredControllerItem(items);
      focusItem(preferred);
    } else if (attempt < 2) {
      focusOpenedDialogWhenReady(attempt + 1);
    }
  });
}

// A dialog that B or an answer closed hands focus back once it is gone
// (useDialogFocus), which in a heavy view like My Games can take several
// frames. When focus lands on something the controller walks, like the card
// Details was opened from or the Settings button that asked, the ring goes
// with it. Up to about a second; a ring set meanwhile (the player moved on,
// another dialog opened) ends the wait.
function ringFocusWhenBack(closing: HTMLElement | undefined, attempt = 0) {
  globalThis.requestAnimationFrame?.(() => {
    if (document.querySelector('[data-controller-selected="true"]')) return;
    const focused = document.activeElement;
    if (
      !closing?.isConnected &&
      focused instanceof HTMLElement &&
      controllerItems().includes(focused)
    ) {
      focusItem(focused);
    } else if (attempt < 60) {
      ringFocusWhenBack(closing, attempt + 1);
    }
  });
}

// The right stick scrolls what the player looks at: the open dialog, or the
// view's content, also while the ring is on the sidebar, so My History
// scrolls right after it is picked there. A scroll region the ring sits in
// (a pane of a dialog) goes first; the sidebar's own never does.
function stickScrollTarget() {
  if (typeof document === "undefined") return null;
  const focused = document.activeElement as HTMLElement | null;
  const modal = [
    ...document.querySelectorAll<HTMLElement>(
      '[role="dialog"][aria-modal="true"]',
    ),
  ].at(-1);
  const ownRegion = focused?.closest("aside")
    ? null
    : focused?.closest<HTMLElement>("[data-controller-scroll]");
  return (
    ownRegion ??
    modal?.querySelector<HTMLElement>("[data-controller-scroll]") ??
    document.querySelector<HTMLElement>('[data-tour="content"]')
  );
}

// The pad sends the stick's tilt with every read while it is tilted, and 0
// once when it is let go. The view moves a little every frame, so scrolling
// is as smooth as the monitor shows it, and a light tilt scrolls slowly.
// Without a fresh read for a while (the window lost focus, the watcher
// stopped) it stops by itself.
const STICK_SCROLL_MIN_SPEED = 200; // px per second, just past the dead zone
const STICK_SCROLL_MAX_SPEED = 2000; // px per second, at full tilt
const STICK_SCROLL_STALE_MS = 150;
const STICK_SCROLL_MAX_FRAME_MS = 50;
const stickScroll = {
  tilt: 0,
  readAt: 0,
  frameAt: 0,
  carry: 0,
  running: false,
  /** Counts up on every start and stop: a frame of an older loop ends it. */
  loop: 0,
};

function stickScrollSpeed(tilt: number) {
  if (tilt === 0) return 0;
  const amount = Math.min(1, Math.abs(tilt));
  return (
    Math.sign(tilt) *
    (STICK_SCROLL_MIN_SPEED +
      (STICK_SCROLL_MAX_SPEED - STICK_SCROLL_MIN_SPEED) * amount * amount)
  );
}

function setStickScroll(tilt: number) {
  stickScroll.tilt = Number.isFinite(tilt) ? tilt : 0;
  stickScroll.readAt = performance.now();
  if (
    stickScroll.tilt === 0 ||
    stickScroll.running ||
    !globalThis.requestAnimationFrame
  )
    return;
  stickScroll.running = true;
  stickScroll.frameAt = stickScroll.readAt;
  stickScroll.carry = 0;
  const loop = ++stickScroll.loop;
  globalThis.requestAnimationFrame((now) => stickScrollFrame(loop, now));
}

function stopStickScroll() {
  stickScroll.tilt = 0;
  stickScroll.running = false;
  stickScroll.loop += 1;
}

function stickScrollFrame(loop: number, now: number) {
  if (loop !== stickScroll.loop) return;
  if (
    stickScroll.tilt === 0 ||
    now - stickScroll.readAt > STICK_SCROLL_STALE_MS
  ) {
    stopStickScroll();
    return;
  }
  // A frame after a busy moment moves no further than a short one would.
  const elapsed = Math.min(
    Math.max(0, now - stickScroll.frameAt),
    STICK_SCROLL_MAX_FRAME_MS,
  );
  stickScroll.frameAt = now;
  stickScroll.carry += (stickScrollSpeed(stickScroll.tilt) * elapsed) / 1000;
  const step = Math.trunc(stickScroll.carry);
  if (step !== 0) {
    stickScroll.carry -= step;
    stickScrollTarget()?.scrollBy({ top: step, behavior: "auto" });
  }
  globalThis.requestAnimationFrame((time) => stickScrollFrame(loop, time));
}

function handleControllerEvent(
  state: ControllerBridgeState,
  event: ControllerEvent,
) {
  if (bridge !== state || state.disposed || !state.armed || !shouldWatch(state))
    return;
  setControllerKind(event.kind ?? "xbox");
  emitControllerMode(true);
  // Holding View + RB while PlayCounter is already in front jumps straight back
  // to the running PC game, whether in Console Mode or any normal view.
  if (event.action === "reveal" && event.alreadyInFront) {
    const running = useAppStore
      .getState()
      .activeSessions.find((session) => !session.timer && !session.console);
    if (running) {
      void returnToRunningGame(running.id, running.gameName);
      return;
    }
  }
  if (consoleModeOpen() && !topDialog()) {
    window.dispatchEvent(
      new CustomEvent(CONSOLE_INPUT_EVENT, {
        detail: { action: event.action },
      }),
    );
    return;
  }
  // Menu / Options opens console mode, in fullscreen; F11 and the title bar
  // button stay plain fullscreen. A dialog or a guide on top keeps it.
  if (event.action === "toggleFullscreen") {
    if (topDialog() || useAppStore.getState().activeTour) return;
    void openConsoleMode().catch((error) =>
      console.warn("console mode failed", error),
    );
    return;
  }
  if (useAppStore.getState().activeTour) return;
  if (event.action === "scroll") {
    setStickScroll(event.scroll ?? 0);
    return;
  }

  if (event.action === "reveal") {
    useAppStore.getState().setActiveView("games");
    globalThis.requestAnimationFrame?.(() =>
      focusFirstItemWhenReady(state, 0, true),
    );
    return;
  }

  if (event.action === "toggleLibraryView") {
    if (useAppStore.getState().activeView === "games") {
      window.dispatchEvent(new CustomEvent(CONTROLLER_LIBRARY_VIEW_EVENT));
    }
    return;
  }

  if (event.action === "stopGame") {
    stopSelectedGame();
    return;
  }

  if (event.action === "openDetails") {
    openSelectedDetails();
    return;
  }

  if (event.action === "previousTab" || event.action === "nextTab") {
    switchTab(event.action === "nextTab" ? 1 : -1);
    return;
  }

  // A dialog that pages, like the screenshot viewer: Left and Right turn
  // its pages.
  if (event.action === "left" || event.action === "right") {
    const pager = topDialog()?.querySelector<HTMLElement>(
      event.action === "left"
        ? "[data-controller-previous]"
        : "[data-controller-next]",
    );
    if (pager) {
      pager.click();
      return;
    }
  }

  if (event.action === "back") {
    if (!topDialog()) {
      // On the sidebar there is nothing further back: B steps off a row's fold
      // toggle back to its row, and otherwise leaves the ring where it is.
      if (document.activeElement?.closest?.("aside")) {
        const owner =
          document.activeElement instanceof HTMLElement
            ? sidebarToggleOwner(document.activeElement, controllerItems())
            : undefined;
        if (owner) focusItem(owner);
        return;
      }
      // The view takes B first when it has something to undo, like My
      // History's game filter; the ring stays where it is.
      const back = new CustomEvent(CONTROLLER_BACK_EVENT, { cancelable: true });
      window.dispatchEvent(back);
      if (back.defaultPrevented) return;
    }
    clearControllerSelection();
    const closing = topDialog();
    if (closing) {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      ringFocusWhenBack(closing);
      return;
    }
    // Deep in a settings page, B goes to its menu item first.
    const focused = document.activeElement;
    const region =
      focused instanceof HTMLElement && isControl(focused)
        ? focused.closest("[data-controller-controls]")
        : null;
    const openPage = openPageItem(region);
    if (
      openPage &&
      !openPage
        .closest("[data-controller-menu]")
        ?.contains(document.activeElement)
    ) {
      focusItem(openPage);
      return;
    }
    const activeNavigation = activeNavigationItem();
    if (activeNavigation) {
      focusItem(activeNavigation);
      return;
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    return;
  }

  navigateItems(event.action);
}

function navigateItems(action: ControllerAction, keyboard = false) {
  const items = controllerItems(keyboard);
  if (items.length === 0) return;
  const contentRoot = document.querySelector<HTMLElement>(
    '[data-controller-content="true"]',
  );
  if (contentRoot && document.activeElement === contentRoot) {
    if (action === "left") {
      focusActiveNavigationItem();
      return;
    }
    const preferred = preferredControllerItem(
      items.filter((item) => contentRoot.contains(item)),
    );
    if (preferred) {
      focusItem(preferred);
      if (action === "confirm") activateItem(preferred, keyboard);
    }
    return;
  }
  const current = items.findIndex((item) => item === document.activeElement);
  if (
    action === "up" ||
    action === "down" ||
    action === "left" ||
    action === "right"
  ) {
    if (current < 0) {
      focusItem(preferredControllerItem(items));
      return;
    }
    const selected = items[current];
    const sidebarItems = items.filter(isSidebarItem);
    const contentItems = contentRoot
      ? items.filter((item) => contentRoot.contains(item))
      : [];

    if (sidebarItems.includes(selected)) {
      if (action === "right") {
        const toggle = sidebarToggleFor(selected, sidebarItems);
        if (toggle) {
          focusItem(toggle);
          return;
        }
        const preferred = preferredControllerItem(contentItems);
        // Without cards, Right enters the view itself so the right stick (or
        // the arrow keys) scroll it instead of the sidebar.
        if (preferred) focusItem(preferred);
        else if (contentRoot) {
          clearControllerSelection();
          contentRoot.focus({ preventScroll: true });
        }
      } else if (action === "left") {
        const owner = sidebarToggleOwner(selected, sidebarItems);
        if (owner) focusItem(owner);
      } else if (action === "up" || action === "down") {
        const rows = sidebarItems.filter((item) => !isSidebarToggle(item));
        const origin = sidebarToggleOwner(selected, rows) ?? selected;
        const currentRow = rows.indexOf(origin);
        if (currentRow >= 0) {
          const rects: ControllerItemRect[] = rows.map((item) =>
            item.getBoundingClientRect(),
          );
          const nextRow = nextControllerIndex(rects, currentRow, action);
          if (nextRow !== currentRow) focusItem(rows[nextRow]);
        }
      }
      return;
    }

    if (contentItems.includes(selected)) {
      const gameCards = contentItems.filter(
        (item) => item.getAttribute("data-controller-item") === "game-card",
      );
      if (gameCards.includes(selected)) {
        // After scrolling away (right stick or mouse wheel), land on the row
        // currently on screen instead of jumping back up to the off-screen card.
        if (!isItemVisibleInScrollContainer(selected)) {
          focusItem(firstVisibleItem(gameCards));
          return;
        }
        const cardIndex = gameCards.indexOf(selected);
        const cardRects: ControllerItemRect[] = gameCards.map((item) =>
          item.getBoundingClientRect(),
        );
        // The arrow keys go left from the first card to the sidebar. The
        // controller stays: B takes it there (in with A, out with B).
        if (action === "left" && isLeftmostVisualItem(cardRects, cardIndex)) {
          if (keyboard) focusActiveNavigationItem();
          return;
        }
        moveWithinItems(gameCards, selected, action);
        return;
      }
      if (isControl(selected)) {
        moveAmongControls(contentItems, selected, action);
        return;
      }
      if (!isItemVisibleInScrollContainer(selected)) {
        focusItem(firstVisibleItem(contentItems));
        return;
      }
      // A list (My History's sessions): Left and Right stay on the row.
      moveWithinItems(contentItems, selected, action, false);
      return;
    }

    moveWithinItems(items, selected, action);
  } else if (action === "confirm") {
    // A dialog can ring what the arrows don't walk, like its open tab: A
    // presses that, never the dialog's first item.
    const ringed =
      current < 0
        ? topDialog()?.querySelector<HTMLElement>(
            '[data-controller-selected="true"]',
          )
        : null;
    const selected = ringed ?? items[current < 0 ? 0 : current];
    focusItem(selected);
    activateItem(selected, keyboard);
  }
}

const KEYBOARD_ACTIONS: Partial<Record<string, ControllerAction>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "confirm",
  " ": "confirm",
  Escape: "back",
};

const TEXT_ENTRY =
  'textarea, select, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"])';

// Arrow keys move like the stick between the cards and the sidebar, and
// Enter/Space act as the A button. This works without the controller setting.
// From a card or sidebar item it works in every view, so the sidebar can be
// used to leave the library. With nothing selected, only the library's cards
// take the keys; other views keep native arrow scrolling, and Left returns
// from their content to the sidebar.
function handleKeyboardNavigation(
  state: ControllerBridgeState,
  event: KeyboardEvent,
) {
  const action = KEYBOARD_ACTIONS[event.key];
  if (
    !action ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    bridge !== state ||
    state.disposed ||
    !state.armed
  )
    return;
  const store = useAppStore.getState();
  if (
    store.activeTour ||
    store.settings.gameLaunchingEnabled !== true ||
    document.querySelector('[role="dialog"][aria-modal="true"]')
  )
    return;
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && focused.matches(TEXT_ENTRY)) return;
  const content = document.querySelector('[data-controller-content="true"]');
  const onItem =
    focused instanceof HTMLElement && isNavigableItem(focused, true);
  // Escape lets go of the selected card or sidebar item and its ring. It is
  // not prevented, so other Escape handlers still see it.
  if (action === "back") {
    if (!onItem) return;
    clearControllerSelection();
    focused.blur();
    return;
  }
  if (!onItem) {
    const onNothing =
      !focused || focused === document.body || focused === content;
    if (action === "confirm" || !onNothing) return;
    const toSidebar = action === "left" && focused === content;
    const toCards =
      store.activeView === "games" &&
      controllerItems(true).some(
        (item) => item.getAttribute("data-controller-item") === "game-card",
      );
    if (!toSidebar && !toCards) return;
  }
  event.preventDefault();
  navigateItems(action, true);
}

export function initializeControllerBridge() {
  if (bridge || !controllerSupported()) return;
  const state: ControllerBridgeState = {
    armed: false,
    disposed: false,
    watching: false,
    teardown: [],
  };
  bridge = state;
  let readPads = shouldReadPads(state);
  state.teardown.push(
    useAppStore.subscribe((current, previous) => {
      const readPadsNow = shouldReadPads(state);
      if (
        current.settings.gameLaunchingEnabled !==
          previous.settings.gameLaunchingEnabled ||
        current.settings.controllerNavigationEnabled !==
          previous.settings.controllerNavigationEnabled ||
        current.settings.controllerCountingEnabled !==
          previous.settings.controllerCountingEnabled ||
        current.settings.controllerScreenshotEnabled !==
          previous.settings.controllerScreenshotEnabled ||
        readPadsNow !== readPads
      ) {
        readPads = readPadsNow;
        syncWatcher(state);
      }
    }),
  );
  const onKeyDown = (event: KeyboardEvent) =>
    handleKeyboardNavigation(state, event);
  // The ring marks the focused item only: focus moving elsewhere (Tab, a
  // click, a view opening) or a mouse press takes it away.
  const onFocusIn = (event: FocusEvent) => {
    for (const item of document.querySelectorAll<HTMLElement>(
      '[data-controller-selected="true"]',
    )) {
      if (item !== event.target)
        item.removeAttribute("data-controller-selected");
    }
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("focusin", onFocusIn);
  window.addEventListener("pointerdown", clearControllerSelection);
  state.teardown.push(() => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("pointerdown", clearControllerSelection);
  });
  track(
    state,
    listen<ControllerEvent>("controller-input", ({ payload }) =>
      handleControllerEvent(state, payload),
    ),
  );
}

export function armControllerBridge() {
  if (!bridge || bridge.disposed) return;
  bridge.armed = true;
  syncWatcher(bridge);
}

export function disposeControllerBridge() {
  const state = bridge;
  if (!state) return;
  state.armed = false;
  stopStickScroll();
  clearControllerSelection();
  emitControllerMode(false);
  void setWatcher(
    state,
    { navigation: false, counting: false, screenshot: false },
    false,
  );
  state.disposed = true;
  state.teardown.splice(0).forEach((teardown) => teardown());
  bridge = null;
}
