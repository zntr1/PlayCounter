import { loadEnv } from "vite";
import { expect, it, vi } from "vitest";
import config from "./vite.config";

it("keeps updater signing credentials out of the frontend environment", () => {
  vi.stubEnv("TAURI_SIGNING_PRIVATE_KEY", "test-key");
  vi.stubEnv("TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "test-password");
  vi.stubEnv("VITE_PLAYCOUNTER_STAGE", "test-stage");
  try {
    const env = loadEnv("production", ".", config.envPrefix);
    expect(env.VITE_PLAYCOUNTER_STAGE).toBe("test-stage");
    expect(env.TAURI_SIGNING_PRIVATE_KEY).toBeUndefined();
    expect(env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD).toBeUndefined();
  } finally {
    vi.unstubAllEnvs();
  }
});
