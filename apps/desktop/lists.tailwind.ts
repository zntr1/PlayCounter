import type { Config } from "tailwindcss";
import app from "./tailwind.config";

// The website's Official Lists: the app's theme, only the classes of the
// files the page uses, and no reset (the page around it is the website's).
export default {
  ...app,
  content: [
    "./src/officialLists/**/*.{ts,tsx}",
    "./src/ui/TierBoard.tsx",
    "./src/ui/TierListPicture.tsx",
  ],
  corePlugins: { preflight: false },
} satisfies Config;
