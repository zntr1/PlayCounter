import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // The fixtures' days are Berlin's, whatever computer runs the test.
    env: { TZ: "Europe/Berlin" },
  },
});
