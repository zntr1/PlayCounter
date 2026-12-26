import { expect, it } from "vitest";
import { isOwnPage, messageTextParts, safeMessageLink } from "./messageLinks";

/* docs/player-messages-plan.md, "Links". */

it("takes web pages only, without anything in front of the host", () => {
  expect(safeMessageLink("https://www.youtube.com/watch?v=a")).toBe(
    "https://www.youtube.com/watch?v=a",
  );
  for (const link of [
    "http://playcounter.app/",
    "javascript:alert(1)",
    "steam://run/1",
    "https://playcounter.app@evil.test/",
    "https://localhost/",
    "https://evil.test/a b",
    `https://evil.test/${"a".repeat(500)}`,
    null,
    7,
  ])
    expect(safeMessageLink(link)).toBeNull();
});

it("reads links in a text and leaves everything else as text", () => {
  expect(messageTextParts("Join [our Discord](https://discord.gg/x)!")).toEqual(
    [
      { words: "Join " },
      { words: "our Discord", link: "https://discord.gg/x" },
      { words: "!" },
    ],
  );
  for (const text of [
    "[bad](http://a.test/)",
    "[bad](https://a@b.test/)",
    "<b>bold</b> [x]",
  ])
    expect(
      messageTextParts(text)
        .map((part) => part.words)
        .join(""),
    ).toBe(text);
  expect(messageTextParts("[bad](https://a@b.test/)")).toEqual([
    { words: "[bad](https://a@b.test/)" },
  ]);
});

it("knows PlayCounter's own pages", () => {
  expect(isOwnPage("https://ko-fi.com/playcounter")).toBe(true);
  expect(isOwnPage("https://playcounter.app/tierlists")).toBe(true);
  expect(isOwnPage("https://ko-fi.com/someoneelse")).toBe(false);
  expect(isOwnPage("https://playcounter.app.evil.test/")).toBe(false);
  expect(isOwnPage("https://discord.gg/other")).toBe(false);
});
