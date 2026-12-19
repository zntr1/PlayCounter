import react from "@vitejs/plugin-react";
import { defineConfig, type ModuleNode, type Plugin } from "vite";
import { fileURLToPath } from "node:url";

// A hot replacement can leave the tracker running against the old store
// while a fresh, empty store starts saving. Restart the page for changes
// that reach these singletons. UI and stylesheet edits still use HMR.
export function reloadTracker(): Plugin {
  return {
    name: "playcounter-reload-tracker",
    apply: "serve",
    handleHotUpdate({ modules, server }) {
      const seen = new Set<ModuleNode>();
      function reachesTracker(module: ModuleNode): boolean {
        if (seen.has(module)) return false;
        seen.add(module);
        if (
          /\/src\/(store|tracker|persistence|account\/runtime)\.ts$/.test(
            module.file ?? "",
          )
        )
          return true;
        return [...module.importers].some(reachesTracker);
      }
      if (modules.some(reachesTracker)) {
        server.ws.send({ type: "full-reload" });
        return [];
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), reloadTracker()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2022",
    minify: !process.env.TAURI_DEBUG,
    sourcemap: Boolean(process.env.TAURI_DEBUG),
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        overlay: fileURLToPath(new URL("./overlay.html", import.meta.url)),
        quickNote: fileURLToPath(new URL("./quick-note.html", import.meta.url)),
        liveTimer: fileURLToPath(new URL("./live-timer.html", import.meta.url)),
      },
    },
  },
});
