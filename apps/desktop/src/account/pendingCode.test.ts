import { afterEach, describe, expect, it } from "vitest";
import {
  CODE_VALID_MS,
  codeSentTo,
  deleteCodePendingFor,
  forgetCodeSent,
  forgetDeleteCodeSent,
  rememberCodeSent,
  rememberDeleteCodeSent,
} from "./pendingCode";

// docs/accounts-plan.md, "The sign-in window comes back to the code".
const START = Date.parse("2026-11-28T15:00:00.000Z");

describe("a code that was sent and still works", () => {
  afterEach(() => forgetCodeSent());

  it("is remembered with its address for as long as the code works", () => {
    expect(CODE_VALID_MS).toBe(10 * 60 * 1000);
    expect(codeSentTo(START)).toBeNull();
    rememberCodeSent("phil@example.com", START);
    expect(codeSentTo(START + 1)).toBe("phil@example.com");
    expect(codeSentTo(START + CODE_VALID_MS - 1)).toBe("phil@example.com");
  });

  it("is forgotten once the code no longer works, and stays forgotten", () => {
    rememberCodeSent("phil@example.com", START);
    expect(codeSentTo(START + CODE_VALID_MS)).toBeNull();
    expect(codeSentTo(START + 1)).toBeNull();
  });

  it("is the newest one: a new code for another address replaces it", () => {
    rememberCodeSent("phil@example.com", START);
    rememberCodeSent("other@example.com", START + 60_000);
    expect(codeSentTo(START + 61_000)).toBe("other@example.com");
    expect(codeSentTo(START + CODE_VALID_MS + 1)).toBe("other@example.com");
  });

  it("can be forgotten: the code was used, or the player went back to the address", () => {
    rememberCodeSent("phil@example.com", START);
    forgetCodeSent();
    expect(codeSentTo(START + 1)).toBeNull();
  });
});

describe("a deletion code that was sent and still works", () => {
  afterEach(() => forgetDeleteCodeSent());

  it("is remembered for its account until it expires", () => {
    expect(deleteCodePendingFor("account-1", START)).toBe(false);
    rememberDeleteCodeSent("account-1", START);
    expect(deleteCodePendingFor("account-1", START + 1)).toBe(true);
    expect(deleteCodePendingFor("account-1", START + CODE_VALID_MS - 1)).toBe(
      true,
    );
    expect(deleteCodePendingFor("account-1", START + CODE_VALID_MS)).toBe(
      false,
    );
    expect(deleteCodePendingFor("account-1", START + 1)).toBe(false);
  });

  it("does not carry over to another account and can be forgotten", () => {
    rememberDeleteCodeSent("account-1", START);
    expect(deleteCodePendingFor("account-2", START + 1)).toBe(false);
    expect(deleteCodePendingFor("account-1", START + 1)).toBe(false);

    rememberDeleteCodeSent("account-1", START);
    forgetDeleteCodeSent();
    expect(deleteCodePendingFor("account-1", START + 1)).toBe(false);
  });
});
