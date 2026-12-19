import "../horizontalWheelScroll";
import React from "react";
import { createRoot } from "react-dom/client";
import "../brand/wordmark.css";
import { applyLanguage } from "../i18n";
import "../styles.css";
import { applyTheme } from "../theme";
import { WebApp } from "./WebApp";

// Account formats and language follow when its own cache is loaded.
applyTheme("dark");
void applyLanguage(undefined)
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
