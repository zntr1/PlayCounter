import { describe, expect, it } from "vitest";
import { isBuiltinImportProvider } from "@playcounter/core/library/importProviders";
import {
  importableProviderTabs,
  providerTabConfigs,
} from "./libraryProviderTabs";

describe("library provider tab registry", () => {
  it("only advertises importers that exist on the current platform", () => {
    for (const config of providerTabConfigs()) {
      if (config.import.kind === "builtin") {
        expect(isBuiltinImportProvider(config.id)).toBe(true);
      }
    }
    expect(
      importableProviderTabs("windows").map((config) => config.id),
    ).toEqual([
      "steam",
      "xbox",
      "battlenet",
      "epic",
      "gog",
      "playstation",
      "nintendo",
    ]);
    expect(importableProviderTabs("macos").map((config) => config.id)).toEqual([
      "xbox",
    ]);
    expect(importableProviderTabs("linux").map((config) => config.id)).toEqual([
      "xbox",
    ]);
  });
});
