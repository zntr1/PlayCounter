import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  listText,
  parseOnlineList,
  parseResult,
} from "@playcounter/core/onlineList";
import "../brand/wordmark.css";
import { appLanguage, applyLanguage } from "../i18n";
import { loadEdition, readAddress } from "./listPage";
import { OfficialListPage } from "./OfficialListPage";
import "./officialLists.css";

/* The board on playcounter.app/tierlists/<list>/. The page around it is
   finished HTML from scripts/landing; it holds the list's newest edition.
   Built by vite.lists.config.ts. */

async function start() {
  const root = document.getElementById("tierlist");
  const data = document.getElementById("tierlist-data")?.textContent;
  const current = data ? parseOnlineList(JSON.parse(data)) : null;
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
  // Another result of this list opened in the same tab changes only the part
  // behind the "#".
  window.addEventListener("hashchange", () => {
    if (readAddress(window.location).result) window.location.reload();
  });
}

void start();
