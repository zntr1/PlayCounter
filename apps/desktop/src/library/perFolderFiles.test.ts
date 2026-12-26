// @vitest-environment happy-dom
import type { ScannedExecutable } from "@playcounter/core/library/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* docs/per-folder-list-plan.md, Desktop: the file names the admin panel marks
   "Per folder" count like the built-in shared names (Game.exe). The app saves
   the list on the PC and fetches it again at every start. */

/** The modules as a new start of the app loads them. */
async function newStart() {
  vi.resetModules();
  return {
    ...(await import("@playcounter/core/library/exeCandidates")),
    ...(await import("@playcounter/core/library/perFolderFiles")),
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe("the per-folder list", () => {
  it("retains non-Latin filenames without merging distinct names", async () => {
    const { isGenericExeName, setPerFolderFiles } = await newStart();
    setPerFolderFiles(["起動.exe", "ゲーム2.exe"]);
    expect(isGenericExeName("起動.exe")).toBe(true);
    expect(isGenericExeName("別物.exe")).toBe(false);
    expect(isGenericExeName("ゲーム2.exe")).toBe(true);
    expect(isGenericExeName("別物2.exe")).toBe(false);
    expect(isGenericExeName("Game日本.exe")).toBe(true);
  });

  it("knows only the built-in names on the first start, before any request", async () => {
    const { isGenericExeName } = await newStart();

    expect(isGenericExeName("SkyrimSE.exe")).toBe(false);
    expect(isGenericExeName("Game.exe")).toBe(true);
  });

  it("counts a name from the server like a built-in one", async () => {
    const { isGenericExeName, setPerFolderFiles } = await newStart();

    setPerFolderFiles(["skyrimse.exe"]);

    expect(isGenericExeName("SkyrimSE.exe")).toBe(true);
    expect(isGenericExeName("SKYRIMSE.EXE")).toBe(true);
    expect(isGenericExeName("Skyrim.exe")).toBe(false);
  });

  it("uses the list saved at the last start before anything is fetched", async () => {
    (await newStart()).setPerFolderFiles(["skyrimse.exe"]);

    const { isGenericExeName } = await newStart();

    expect(isGenericExeName("SkyrimSE.exe")).toBe(true);
  });

  it("follows the server when Phil removes a name, now and at the next start", async () => {
    const first = await newStart();
    first.setPerFolderFiles(["skyrimse.exe", "kingdomcome.exe"]);

    first.setPerFolderFiles(["kingdomcome.exe"]);

    expect(first.isGenericExeName("SkyrimSE.exe")).toBe(false);
    expect(first.isGenericExeName("KingdomCome.exe")).toBe(true);
    const next = await newStart();
    expect(next.isGenericExeName("SkyrimSE.exe")).toBe(false);
    expect(next.isGenericExeName("KingdomCome.exe")).toBe(true);
  });

  it("returns the names that are new", async () => {
    const { setPerFolderFiles } = await newStart();

    expect(setPerFolderFiles(["skyrimse.exe"])).toEqual(["skyrimse.exe"]);
    expect(setPerFolderFiles(["skyrimse.exe", "kingdomcome.exe"])).toEqual([
      "kingdomcome.exe",
    ]);
    expect(setPerFolderFiles(["kingdomcome.exe"])).toEqual([]);
  });
});

/* docs/shared-exe-report-plan.md: "Several games use this file name" puts a
   name on this PC's own list, before review has decided anything. */
describe("the names the player reported", () => {
  it("count at once, and still after a restart", async () => {
    const first = await newStart();
    first.addReportedFile("SkyrimSE.exe");

    expect(first.isGenericExeName("skyrimse.exe")).toBe(true);
    expect(first.isReportedFile("SKYRIMSE.EXE")).toBe(true);
    const next = await newStart();
    expect(next.isGenericExeName("SkyrimSE.exe")).toBe(true);
    expect(next.isReportedFile("SkyrimSE.exe")).toBe(true);
    expect(next.isReportedFile("KingdomCome.exe")).toBe(false);
  });

  it("stay when the server's list comes without them", async () => {
    const first = await newStart();
    first.addReportedFile("SkyrimSE.exe");
    first.setPerFolderFiles(["kingdomcome.exe"]);
    first.setPerFolderFiles([]);

    expect(first.isGenericExeName("SkyrimSE.exe")).toBe(true);
    expect(first.isGenericExeName("KingdomCome.exe")).toBe(false);
    expect((await newStart()).isGenericExeName("SkyrimSE.exe")).toBe(true);
  });
});

describe("picking the Play file of an imported game", () => {
  const file = (fileName: string): ScannedExecutable => ({
    fileName,
    relativePath: fileName,
    sizeBytes: 50_000_000,
    depth: 0,
  });

  it("only awards a title bonus to a matching executable with a nonempty name", async () => {
    const { importExeCandidates } = await newStart();
    for (const title of ["猫探偵", "Космос", "Space"]) {
      const ranked = importExeCandidates(
        [file("設定.exe"), file("---.exe"), file(title + ".exe")],
        [],
        title,
      );
      expect(ranked[0].fileName).toBe(title + ".exe");
      expect(ranked[0].score - ranked[1].score).toBe(1000);
    }
  });

  it("ranks a name from the server as low as a built-in shared name", async () => {
    const { importExeCandidates, setPerFolderFiles } = await newStart();
    setPerFolderFiles(["skyrimse.exe"]);

    const scores = Object.fromEntries(
      importExeCandidates(
        [file("SkyrimSE.exe"), file("Game.exe"), file("Tool.exe")],
        [],
        "Enderal",
      ).map((item) => [item.fileName, item.score]),
    );

    expect(scores["SkyrimSE.exe"]).toBe(scores["Game.exe"]);
    expect(scores["Tool.exe"] - scores["SkyrimSE.exe"]).toBe(500);
  });
});
