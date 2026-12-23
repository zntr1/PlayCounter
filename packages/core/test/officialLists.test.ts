import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseOnlineList, type ListText } from "../src/onlineList";

// The website's Official Lists (scripts/landing/tierlists): every file is a
// list the page can show, with its texts in all eight languages.

const LANGUAGES = ["de", "en", "es", "fr", "pl", "pt-BR", "ru", "zh-CN"];
const directory = new URL(
  "../../../scripts/landing/tierlists/",
  import.meta.url,
);
const files = readdirSync(directory).filter((file) =>
  /\.v\d+\.json$/.test(file),
);

// One text for all languages: a name that is the same everywhere.
const languagesOf = (text: ListText) =>
  typeof text === "string" ? LANGUAGES : Object.keys(text).sort();

describe("the Official Lists", () => {
  it("are there", () => expect(files.length).toBeGreaterThanOrEqual(5));

  it.each(files)("%s is a list with every text in every language", (file) => {
    const list = parseOnlineList(
      JSON.parse(readFileSync(new URL(file, directory), "utf8")).list,
    );
    expect(list?.origin.source).toBe("official");
    for (const text of [
      list!.title,
      list!.question,
      ...list!.tiers.map((tier) => tier.name),
    ])
      expect(languagesOf(text)).toEqual(LANGUAGES);
  });
});
