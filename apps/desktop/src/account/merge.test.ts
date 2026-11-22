import { describe, expect, it } from "vitest";
import { mergeRecord } from "./merge";

// docs/accounts-plan.md, "Two PCs change the same record": the second PC
// "keeps its own changed fields, takes the rest from the server". The
// example there: the laptop is offline and sets Hades to tier S; on the
// desktop a note for Hades is written. Tier S and the note both stay. Only
// when both PCs changed the same field, the later one wins.

const base = { tier: "A", note: "", favorite: false, shelfIds: ["s1"] };

describe("this PC's change put on top of the other PC's", () => {
  it("keeps the tier set here and the note written there", () => {
    const theirs = { ...base, note: "Elysium is hard" };
    const mine = { ...base, tier: "S" };
    expect(mergeRecord(base, theirs, mine)).toEqual({
      tier: "S",
      note: "Elysium is hard",
      favorite: false,
      shelfIds: ["s1"],
    });
  });

  it("takes the other PC's record as it is when this PC changed nothing", () => {
    const theirs = { ...base, note: "Elysium is hard", tier: "B" };
    expect(mergeRecord(base, theirs, { ...base })).toEqual(theirs);
    // Also when this PC holds the same content in another order of fields.
    expect(
      mergeRecord(base, theirs, {
        shelfIds: ["s1"],
        favorite: false,
        note: "",
        tier: "A",
      }),
    ).toEqual(theirs);
  });

  it("lets this PC's value win when both changed the same field", () => {
    const theirs = { ...base, note: "Written on the desktop" };
    const mine = { ...base, note: "Written on the laptop" };
    expect(mergeRecord(base, theirs, mine)).toEqual(mine);
  });

  it("treats a list in a field as one value: this PC's list stays when it changed it", () => {
    const theirs = { ...base, shelfIds: ["s1", "s2"], note: "x" };
    const mine = { ...base, shelfIds: ["s1", "s3"] };
    expect(mergeRecord(base, theirs, mine)).toEqual({
      ...base,
      note: "x",
      shelfIds: ["s1", "s3"],
    });
  });

  it("keeps a field this PC added and drops one this PC removed", () => {
    const withTier = { ...base, tierAt: "2026-11-20T18:00:00.000Z" };
    const theirs = { ...withTier, note: "x" };
    const { tier: _tier, tierAt: _tierAt, ...cleared } = withTier;
    expect(mergeRecord(withTier, theirs, cleared)).toEqual({
      note: "x",
      favorite: false,
      shelfIds: ["s1"],
    });
    expect(
      mergeRecord(base, { ...base, note: "x" }, { ...base, status: "playing" }),
    ).toEqual({ ...base, note: "x", status: "playing" });
  });

  it("takes a field the other PC added", () => {
    const theirs = { ...base, status: "finished" };
    expect(mergeRecord(base, theirs, { ...base, tier: "S" })).toEqual({
      ...base,
      status: "finished",
      tier: "S",
    });
  });

  it("lets this PC's value win for a record that is one value, like a setting", () => {
    expect(mergeRecord("dark", "light", "sepia")).toBe("sepia");
    expect(mergeRecord("dark", "light", "dark")).toBe("light");
    expect(mergeRecord(3600, 7200, 5400)).toBe(5400);
    expect(mergeRecord(["a"], ["a", "b"], ["a", "c"])).toEqual(["a", "c"]);
  });

  it("takes the server's record when nobody knows what this PC had before", () => {
    const theirs = { ...base, note: "Elysium is hard" };
    expect(mergeRecord(undefined, theirs, { ...base, tier: "S" })).toEqual(
      theirs,
    );
  });
});
