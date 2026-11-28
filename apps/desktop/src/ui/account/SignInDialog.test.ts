import { describe, expect, it } from "vitest";
import { AccountApiError } from "../../account/api";
import { signInError } from "./SignInDialog";

// docs/accounts-plan.md, "Step 6, first part", point 5.
describe("what the sign-in window says when no code comes", () => {
  it("says the code could not be sent when the mail was not taken", () => {
    expect(
      signInError(
        new AccountApiError(503, "The code could not be sent.", {
          code: "code-not-sent",
        }),
      ),
    ).toBe("The code could not be sent. Try again in a moment.");
  });

  it("still says so when the server has no sign-in, and when it cannot be reached", () => {
    expect(
      signInError(
        new AccountApiError(503, "Sign-in is not set up.", {
          code: "sign-in-unavailable",
        }),
      ),
    ).toBe("Sign-in is not available on this server yet.");
    expect(signInError(new TypeError("fetch failed"))).toBe(
      "Could not reach PlayCounter. Check your connection and try again.",
    );
  });
});
