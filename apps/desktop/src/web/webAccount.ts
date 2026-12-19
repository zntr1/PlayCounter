import type { AccountDevice, AccountProfile } from "@playcounter/shared";
import { accountServer } from "../account/http";
import { useAccount, type AccountSession } from "../account/session";
import { STORAGE_KEY } from "../persistence";
import { appLanguage } from "../i18n";

/* The browser's sign-in to the account (docs/web-library-plan.md). A browser
 * only looks: the server refuses every change from its token. */

const TOKEN_KEY = "playcounter:web:token";
const BROWSER_ID_KEY = "playcounter:web:id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The API this page talks to. Opened from another device in the Wi-Fi (a
 *  phone), the page reaches a developer's API on the machine it came from. */
export function apiEndpoint() {
  const configured =
    import.meta.env.VITE_PLAYCOUNTER_API_URL || "https://api.playcounter.app";
  try {
    const url = new URL(configured);
    const local = (host: string) =>
      host === "localhost" || host === "127.0.0.1";
    if (local(url.hostname) && !local(location.hostname)) {
      url.hostname = location.hostname;
    }
    return url.origin;
  } catch {
    return configured;
  }
}

// A single storage write changes both credentials and identity. The random
// generation also separates two successive sign-ins to the same account.
type SignIn = { token: string; owner: string; session: AccountSession };

function readSignIn(): SignIn | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    if (!raw.startsWith("{")) {
      // A pre-upgrade token can still refresh online. Its unowned copy
      // cannot be trusted, even if an account name was saved beside it.
      const session = useAccount.getState().session;
      if (!session) return null;
      const migrated = newSignIn(raw, session);
      localStorage.setItem(TOKEN_KEY, JSON.stringify(migrated));
      return migrated;
    }
    const value = JSON.parse(raw) as SignIn;
    return value.token && value.owner && value.session?.accountId
      ? value
      : null;
  } catch {
    return null;
  }
}

function newSignIn(token: string, session: AccountSession): SignIn {
  const generation = crypto.getRandomValues(new Uint32Array(4)).join("-");
  return { token, session, owner: session.accountId + "/" + generation };
}

let active = readSignIn();
let requests = new AbortController();
useAccount.setState({ session: active?.session ?? null });
// Remove the previous implementation's unscoped copies on upgrade.
try {
  for (const key of [
    STORAGE_KEY,
    "playcounter:web:copy-at",
    "playcounter:account",
  ]) {
    localStorage.removeItem(key);
  }
} catch {
  // A browser with blocked storage has no readable copy.
}

function transition(next: SignIn | null) {
  requests.abort();
  requests = new AbortController();
  active = next;
  useAccount.setState({ session: null });
  if (next) useAccount.setState({ session: next.session });
}

function reconcile() {
  const next = readSignIn();
  if (next?.owner !== active?.owner) transition(next);
}

window.addEventListener("storage", (event) => {
  if (!event.key || event.key === TOKEN_KEY) reconcile();
});
window.addEventListener("pageshow", reconcile);

export function storedOwner() {
  return readSignIn()?.owner ?? null;
}

export function webOwner() {
  // Another tab can have signed out before its storage event arrives.
  return active && storedOwner() === active.owner ? active.owner : null;
}

export function webToken() {
  return webOwner() ? (active?.token ?? null) : null;
}

/** A random id the browser keeps. Not `crypto.randomUUID`: that exists only
 *  on https and localhost, and a phone opening a developer's page over the
 *  Wi-Fi has neither. */
export function browserId() {
  try {
    const kept = localStorage.getItem(BROWSER_ID_KEY);
    if (kept && UUID.test(kept)) return kept;
  } catch {
    // A new id each time then; the account lists the browser again.
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  const id = [
    hex.slice(0, 4),
    hex.slice(4, 6),
    hex.slice(6, 8),
    hex.slice(8, 10),
    hex.slice(10),
  ]
    .map((part) => part.join(""))
    .join("-");
  try {
    localStorage.setItem(BROWSER_ID_KEY, id);
  } catch {
    // See above.
  }
  return id;
}

/** What the account's list of PCs and browsers calls this one, e.g.
 *  "Safari · iPhone". Brand names only. */
export function browserName(userAgent = navigator.userAgent) {
  const device = /iPhone/.test(userAgent)
    ? "iPhone"
    : /iPad/.test(userAgent)
      ? "iPad"
      : /Android/.test(userAgent)
        ? "Android"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(userAgent)
            ? "Mac"
            : /Linux/.test(userAgent)
              ? "Linux"
              : null;
  const browser = /Edg(A|iOS)?\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\/|FxiOS/.test(userAgent)
        ? "Firefox"
        : /Chrome\/|CriOS/.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : null;
  // i18n-exempt: a device name stored in the account, like a PC's name
  return [browser, device].filter(Boolean).join(" · ") || "Browser";
}

export const webServer = accountServer({
  endpoint: apiEndpoint,
  token: webToken,
  signal: () => requests.signal,
  // A browser syncs nothing: the server reads no version from it.
  appVersion: () => "0.0.0",
});

export function sessionFrom(
  account: AccountProfile,
  device: AccountDevice,
): AccountSession {
  return {
    accountId: account.id,
    email: account.email,
    displayName: account.displayName,
    since: account.since,
    deviceId: device.id,
    deviceName: device.name,
    holds: account.holds,
    title: account.title ?? null,
  };
}

export function sendCode(email: string) {
  return webServer.startSignIn(email, appLanguage());
}

/** Signs this browser in. The server answers 404 "no-account" for an
 *  address without an account: a browser makes none. */
export async function signIn(email: string, code: string) {
  const attempt = requests;
  const result = await webServer.finishSignIn({
    email,
    code,
    installUuid: browserId(),
    deviceName: browserName(),
    kind: "web",
  });
  if (attempt !== requests || active?.owner !== readSignIn()?.owner) return;
  const next = newSignIn(
    result.token,
    sessionFrom(result.account, result.device),
  );
  localStorage.setItem(TOKEN_KEY, JSON.stringify(next));
  transition(next);
}

/** Forgets the sign-in here; the library's copy goes with it (library.ts). */
export function forgetSignIn() {
  if (webOwner()) localStorage.removeItem(TOKEN_KEY);
  transition(null);
  reconcile();
}
