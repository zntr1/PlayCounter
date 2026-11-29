/* A sign-in code that was sent and still works.

   The sign-in window closes on a click next to it, and the server sends the
   same address no new code within a minute. So the window comes back to the
   code it was waiting for, instead of asking for the address again while the
   code lies in the mailbox.

   Kept while the app runs, not saved: after a restart the window starts at
   the address, and the server's "a code was sent a moment ago" leads on to
   the code (SignInDialog). */

/** As the server: a code works for 10 minutes (the window's text says so). */
export const CODE_VALID_MS = 10 * 60 * 1000;

let sent: { email: string; at: number } | null = null;

export function rememberCodeSent(email: string, now = Date.now()) {
  sent = { email, at: now };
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
