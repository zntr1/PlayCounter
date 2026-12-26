/* A sign-in code that was sent and still works.

   The sign-in window can be closed while the code is on its way, and the
   server sends the same address no new code within a minute. So the window comes back to the
   code it was waiting for, instead of asking for the address again while the
   code lies in the mailbox.

   Kept while the app runs, not saved: after a restart the window starts at
   the address, and the server's "a code was sent a moment ago" leads on to
   the code (SignInDialog). */

/** As the server: a code works for 10 minutes (the window's text says so). */
export const CODE_VALID_MS = 10 * 60 * 1000;

let sent: { email: string; at: number; visit: boolean } | null = null;

/** `visit`: the answer to "Whose PC is this?" (docs/visit-mode-plan.md),
 *  kept with the code so the window comes back to both. */
export function rememberCodeSent(
  email: string,
  now = Date.now(),
  visit = false,
) {
  sent = { email, at: now, visit };
}

/** The code was used, or the player went back to give another address. */
export function forgetCodeSent() {
  sent = null;
}

/** The address a code was sent to, while that code still works. */
export function codeSentTo(now = Date.now()): string | null {
  if (!sent) return null;
  if (now - sent.at >= CODE_VALID_MS) {
    sent = null;
    return null;
  }
  return sent.email;
}

/** Whether the code still waiting was asked for a visit. */
export function codeSentForVisit(now = Date.now()): boolean {
  return codeSentTo(now) !== null && sent!.visit;
}

/* An account-deletion code that was sent and still works. Bound to the
   signed-in account id so switching accounts never carries it over. */

let deleteSent: { accountId: string; at: number } | null = null;

/** Remembers that a deletion code is on its way for `accountId`. */
export function rememberDeleteCodeSent(accountId: string, now = Date.now()) {
  if (!accountId) return;
  deleteSent = { accountId, at: now };
}

/** The deletion code was used or the sign-in ended. */
export function forgetDeleteCodeSent() {
  deleteSent = null;
}

/** Whether a deletion code sent for `accountId` is still within its window. */
export function deleteCodePendingFor(
  accountId: string,
  now = Date.now(),
): boolean {
  if (!deleteSent || !accountId) return false;
  if (
    deleteSent.accountId !== accountId ||
    now - deleteSent.at >= CODE_VALID_MS
  ) {
    deleteSent = null;
    return false;
  }
  return true;
}
