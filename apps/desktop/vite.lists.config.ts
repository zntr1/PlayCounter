import react from "@vitejs/plugin-react";
import autoprefixer from "autoprefixer";
import tailwindcss from "tailwindcss";
import { defineConfig, type Plugin } from "vite";
import { fileURLToPath } from "node:url";
import listsTailwind from "./lists.tailwind";

// The board of the website's Official Lists (playcounter.app/tierlists/…):
// one script and one stylesheet with fixed names, because the finished pages
// from scripts/landing name them. docs/online-konten/umsetzungsplan.md.

/** The page needs two of the app's text files. All of them are several
 *  hundred KB per language. */
function onlyListTexts(): Plugin {
  return {
    name: "playcounter-only-list-texts",
    enforce: "pre",
    load(id) {
      const language = /\/src\/locales\/([\w-]+)\.ts$/.exec(
        id.replaceAll("\\", "/"),
      )?.[1];
      if (!language) return null;
      return `import officialLists from "./${language}/officialLists.json";
import tierList from "./${language}/tierList.json";
export default { officialLists, tierList };`;
    },
  };
}

export default defineConfig({
  plugins: [react(), onlyListTexts()],
  base: "/tierlists/assets/",
  // The page uses the website's own brand files.
  publicDir: false,
  envDir: fileURLToPath(new URL(".", import.meta.url)),
  clearScreen: false,
  css: {
    postcss: { plugins: [tailwindcss(listsTailwind), autoprefixer()] },
  },
  build: {
    target: ["es2022", "safari16", "chrome108"],
    outDir: fileURLToPath(
      new URL("../../landing/tierlists/assets", import.meta.url),
    ),
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(
        new URL("./src/officialLists/main.tsx", import.meta.url),
      ),
      output: {
        entryFileNames: "app.js",
        chunkFileNames: "[name]-[hash].js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css"))
            ? "app.css"
            : "[name]-[hash][extname]",
      },
    },
  },
});
