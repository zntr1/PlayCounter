import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { utf8Length } from "../src/account/changes";

/* The contract with the iPhone app: these records in, exactly these answers
   out. The app's own tests (XCTest) read the same two fixture files, so both
   sides count alike. Runs on the built bundle: `pnpm test` builds it first.

   When a change to the numbers is meant: `pnpm test -u`, and read the diff. */

const at = (path: string) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));
const BUNDLE = at("dist/playcounter-core.js");
const RECORDS = at("fixtures/library.records.json");
const EXPECTED = at("fixtures/library.expected.json");

const CALLS = `
  const now = Date.parse("2026-06-05T12:00:00.000Z");
  const core = PlayCounterCore;
  core.load(records);
  const answers = {
    games: JSON.parse(core.games(now)),
    shelves: JSON.parse(core.shelves()),
    sessions: JSON.parse(core.sessions()),
    counters: JSON.parse(core.counters("igdb#28540", now)),
    history: JSON.parse(core.history(now, now - 7 * 86400000, now)),
    merged: JSON.parse(core.merge(
      '{"status":"playing","note":"","unknown":1}',
      '{"status":"playing","note":"","unknown":2,"favorite":true}',
      '{"status":"finished","note":"","unknown":1}',
    )),
    hash: core.hash('{"b":1,"a":[true,null,"ä"]}'),
  };
  const written = (text) =>
    JSON.parse(text).map((it) => ({ ...it, content: JSON.parse(it.content) }));
  answers.editedGame = written(
    core.editGame("igdb#119133", '{"status":"finished","tier":"A"}', now),
  );
  answers.editedSession = written(core.editSession(5, "Frühling 🌱"));
  core.load(records, '{"holds":{"notes":false,"softwareTime":true}}');
  answers.loadsAgain = JSON.parse(core.games(now)).length;
  JSON.stringify(answers, null, 2) + "\\n";
`;

describe("the iPhone bundle", () => {
  // A bare engine: no window, no Node, no TextEncoder, like JavaScriptCore.
  it("gives the expected answers", async () => {
    const context = createContext({
      records: readFileSync(RECORDS, "utf8"),
    });
    runInContext(readFileSync(BUNDLE, "utf8"), context);
    const answers = runInContext(
      `(() => { return eval(${JSON.stringify(CALLS)}) })()`,
      context,
    );
    await expect(answers).toMatchFileSnapshot(EXPECTED);
  });

  // Every Mac has the engine itself.
  const jsc =
    "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc";
  it.runIf(existsSync(jsc))("gives them in Apple's engine too", () => {
    const answers = execFileSync(
      jsc,
      [
        BUNDLE,
        "-e",
        `const records = readFile(${JSON.stringify(RECORDS)}); print(eval(${JSON.stringify(CALLS)}));`,
      ],
      { encoding: "utf8", env: { ...process.env, TZ: "Europe/Berlin" } },
    );
    expect(JSON.parse(answers)).toEqual(
      JSON.parse(readFileSync(EXPECTED, "utf8")),
    );
  });
});

describe("utf8Length", () => {
  it("counts like TextEncoder", () => {
    for (const text of ["", "abc", "äöü€", "🤖👩‍👩‍👧", "\ud800", "a\u0000b"]) {
      expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length);
    }
  });
});
