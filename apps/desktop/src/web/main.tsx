import "../horizontalWheelScroll";
import React from "react";
import { createRoot } from "react-dom/client";
import "../brand/wordmark.css";
import { applyFormats, applyLanguage } from "../i18n";
import "../styles.css";
import { applyTheme } from "../theme";
import { readCopySettings } from "./library";
import { WebApp } from "./WebApp";

// Dark, like the app. The account's language and formats as the last copy
// of the library had them; the browser's before there is one.
applyTheme("dark");
const settings = readCopySettings();
applyFormats(settings.formatRegion, settings.clockFormat);
void applyLanguage(settings.language)
  .catch((error: unknown) => {
    console.error("Failed to load initial language bundle", error);
  })
  .finally(() => {
    createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <WebApp />
      </React.StrictMode>,
    );
  });
