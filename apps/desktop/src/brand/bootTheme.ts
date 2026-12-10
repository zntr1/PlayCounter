try {
  const saved = JSON.parse(localStorage.getItem("playcounter:v1") || "null");
  document.documentElement.dataset.theme =
    saved?.settings?.theme === "light" ? "light" : "dark";
} catch {
  /* Keep the same default dark theme as the app. */
}
export {};
