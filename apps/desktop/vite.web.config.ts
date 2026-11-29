import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { fileURLToPath } from "node:url";

// The library in the browser (playcounter.app/me): its own page, built from
// the app's code, into the website's folder. docs/web-library-plan.md.

/** "Add to Home Screen" opens the page like an app. */
function webManifest(): Plugin {
  return {
    name: "playcounter-web-manifest",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "manifest.webmanifest",
        source: JSON.stringify(
          {
            name: "PlayCounter",
            short_name: "PlayCounter",
            start_url: "/me/",
            scope: "/me/",
            display: "standalone",
            background_color: "#0d0d0e",
            theme_color: "#0d0d0e",
            icons: [
              { src: "/me/icon.png", sizes: "512x512", type: "image/png" },
              {
                src: "/me/brand/playcounter-mark.svg",
                sizes: "any",
                type: "image/svg+xml",
              },
            ],
          },
          null,
          2,
        ),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), webManifest()],
  root: fileURLToPath(new URL("./web", import.meta.url)),
  base: "/me/",
  // The app's brand files, under /me/.
  publicDir: fileURLToPath(new URL("./public", import.meta.url)),
  envDir: fileURLToPath(new URL(".", import.meta.url)),
  clearScreen: false,
  server: {
    port: 1430,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL("../..", import.meta.url))] },
  },
  build: {
    target: "es2022",
    outDir: fileURLToPath(new URL("../../landing/me", import.meta.url)),
    emptyOutDir: true,
  },
});
