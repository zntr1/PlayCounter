import type { AccountDevice, AccountProfile } from "@playcounter/shared";
import { accountServer } from "../account/http";
import { setAccountSession, type AccountSession } from "../account/session";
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
    const local = (host: string) => host === "localhost" || host === "127.0.0.1";
    if (local(url.hostname) && !local(location.hostname)) {
      url.hostname = location.hostname;
    }
    return url.origin;
  } catch {
    return configured;
  }
}

export function webToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function setWebToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Without storage the sign-in lasts as long as the page.
  }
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
  const result = await webServer.finishSignIn({
    email,
    code,
    installUuid: browserId(),
    deviceName: browserName(),
    kind: "web",
  });
  setWebToken(result.token);
  setAccountSession(sessionFrom(result.account, result.device));
}

/** Forgets the sign-in here; the library's copy goes with it (library.ts). */
export function forgetSignIn() {
  setWebToken(null);
  setAccountSession(null);
}
