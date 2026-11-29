import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { testVersion } from "./test-version.mjs";

// docs/test-environment-plan.md, 3: a test build is numbered after the
// release it leads to, plus the workflow run. A version that is already
// released (its tag exists) leads to the next patch; a version bumped for the
// coming release keeps its number, so its What's new can be tried on test.
describe("test build version", () => {
  it("leads to the next patch after a released version", () => {
    assert.equal(testVersion("1.7.3", 5, true), "1.7.4-test.5");
  });

  it("keeps a version that is not released yet", () => {
    assert.equal(testVersion("1.7.4", 6, false), "1.7.4-test.6");
    assert.equal(testVersion("1.8.0", 7, false), "1.8.0-test.7");
  });

  it("counts the patch as a number", () => {
    assert.equal(testVersion("1.7.9", 12, true), "1.7.10-test.12");
  });

  it("refuses what it cannot number", () => {
    assert.throws(() => testVersion("1.7.4-test.3", 5, false));
    assert.throws(() => testVersion("1.7", 5, false));
    assert.throws(() => testVersion("1.7.4", 0, false));
    assert.throws(() => testVersion("1.7.4", "5; rm", false));
  });
});
