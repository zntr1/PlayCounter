import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  listText,
  parseOnlineList,
  parseResult,
  parseSharedList,
} from "@playcounter/core/onlineList";
import "../brand/wordmark.css";
import { appLanguage, applyLanguage, getT } from "../i18n";
import { asksForOther, loadEdition, loadShare, readAddress } from "./listPage";
import { OfficialListPage } from "./OfficialListPage";
import { ReportList } from "./ReportList";
import "./officialLists.css";

const t = getT("officialLists");

/* The board on playcounter.app/tierlists/<list>/ and on a player's shared
   list, playcounter.app/l/<token>. The page around it is finished HTML from
   scripts/landing; it holds the list's newest edition, or what the link shows
   (website-api). Built by vite.lists.config.ts. */

const pageData = (): unknown => {
  const data = document.getElementById("tierlist-data")?.textContent;
  return data ? JSON.parse(data) : null;
};

async function start() {
  const root = document.getElementById("tierlist");
  const current = parseOnlineList(pageData());
  if (!root || !current) return;

  const address = readAddress(window.location);
  const [named] = await Promise.all([
    address.edition ? loadEdition(current, address.edition) : current,
    applyLanguage(undefined),
  ]);
  const list = named ?? current;
  // A result only fits the edition it was made with.
  const shared =
    named && address.result ? parseResult(address.result, list) : null;

  // The page around the board stays English.
  const language = appLanguage();
  document.documentElement.lang = "en";
  root.lang = language;
  for (const [part, text] of [
    ["title", list.title],
    ["question", list.question],
  ] as const) {
    if (!text) continue;
    const element = document.querySelector<HTMLElement>(`[data-list-${part}]`);
    if (!element) continue;
    element.textContent = listText(text, language);
    element.lang = language;
  }

  createRoot(root).render(
    <StrictMode>
      <OfficialListPage
        list={list}
        shared={shared}
        brokenLink={address.result !== null && !shared}
        newerEdition={list.origin.edition < current.origin.edition}
      />
    </StrictMode>,
  );
}

async function startShared(token: string) {
  const root = document.getElementById("tierlist");
  if (!root) return;
  const [share] = await Promise.all([
    parseSharedList(pageData()) ?? loadShare(token),
    applyLanguage(undefined),
  ]);
  document.documentElement.lang = "en";
  root.lang = appLanguage();
  if (typeof share === "string") {
    createRoot(root).render(
      <div className="grid justify-items-start gap-3">
        <p role="alert">
          {share === "gone"
            ? t("This link doesn't work anymore. It was turned off or never existed.")
            : t("The list couldn't be loaded.")}
        </p>
        {share === "failed" ? (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="list-button"
          >
            {t("Try again")}
          </button>
        ) : null}
      </div>,
    );
    return;
  }
  const { list, result } = share;
  const title = document.querySelector<HTMLElement>("[data-list-title]");
  // The player's own words, in any language.
  if (title) title.textContent = list.title as string;
  const address = readAddress(window.location).result;
  const returned = address ? parseResult(address, list) : null;
  createRoot(root).render(
    <StrictMode>
      <OfficialListPage
        list={list}
        shared={returned ?? result}
        original={returned ? result : null}
        brokenLink={address !== null && !returned}
      />
      <ReportList token={token} />
    </StrictMode>,
  );
}

const token = /^\/l\/([^/]+)/.exec(window.location.pathname)?.[1];
void (token ? startShared(token) : start());
// Another result of this list opened in the same tab, or the list without
// one, changes only the part behind the "#".
const opened = readAddress(window.location).result;
window.addEventListener("hashchange", () => {
  if (asksForOther(opened, window.location)) window.location.reload();
});
