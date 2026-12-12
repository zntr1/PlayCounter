import { build } from "esbuild";
import { fileURLToPath } from "node:url";

/* dist/playcounter-core.js: the core as one script for the iPhone app's
   JavaScriptCore. It sets one global, PlayCounterCore (src/iphone.ts). Not
   minified, so an error in the app names a readable line. */

const root = fileURLToPath(new URL("..", import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: ["src/iphone.ts"],
  outfile: "dist/playcounter-core.js",
  bundle: true,
  format: "iife",
  globalName: "PlayCounterCore",
  // Neither browser nor Node: code that needs one fails here or in the test.
  platform: "neutral",
  target: "es2022",
  charset: "utf8",
  logLevel: "info",
});
