import { describe, expect, it } from "vitest";
import { AccountApiError } from "@playcounter/core/account/api";
import { privacyPolicyUrl, signInError, termsOfUseUrl } from "./SignInDialog";

// The privacy policy is one page, German first and English below it; each
// half has its own account section (scripts/landing/legal/datenschutz.html).
describe("where the sign-in window's privacy policy link leads", () => {
  it("leads to the German account section when the app is in German", () => {
    expect(privacyPolicyUrl("de")).toBe(
      "https://playcounter.app/datenschutz#account-de",
    );
  });

  it("leads to the English account section in every other language", () => {
    for (const language of ["en", "fr", "zh-CN"] as const) {
      expect(privacyPolicyUrl(language)).toBe(
        "https://playcounter.app/datenschutz#account-en",
      );
    }
  });
});

// The terms of use are one page too, German first and English below it
// (scripts/landing/legal/nutzungsbedingungen.html).
describe("where the sign-in window's terms of use link leads", () => {
  it("leads to the German terms when the app is in German", () => {
    expect(termsOfUseUrl("de")).toBe(
      "https://playcounter.app/nutzungsbedingungen",
    );
  });

  it("leads to the English terms in every other language", () => {
    for (const language of ["en", "fr", "zh-CN"] as const) {
      expect(termsOfUseUrl(language)).toBe(
        "https://playcounter.app/nutzungsbedingungen#en",
      );
    }
  });
});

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
    ).toBe("Sign-in isn't available right now. Please try again later.");
    expect(signInError(new TypeError("fetch failed"))).toBe(
      "Could not reach PlayCounter. Check your connection and try again.",
    );
  });
  // "Step 6, second part: limits for the sign-in mail", point 5.
  it("says a code was just sent, and where to look, when the address asked again within a minute", () => {
    expect(
      signInError(
        new AccountApiError(429, "A code was sent a moment ago.", {
          code: "code-sent-recently",
        }),
      ),
    ).toBe(
      "A code was sent a moment ago. Look in your inbox and your spam folder, or try again in a minute.",
    );
  });

  it("says too many codes were asked for, also when the app itself holds the request back", () => {
    const tooMany = "Too many code requests. Try again later.";
    expect(
      signInError(
        new AccountApiError(429, "Too many codes.", { code: "too-many-codes" }),
      ),
    ).toBe(tooMany);
    expect(signInError(new AccountApiError(429, "Too Many Requests"))).toBe(
      tooMany,
    );
  });
});
