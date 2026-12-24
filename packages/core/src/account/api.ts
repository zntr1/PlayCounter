import type {
  AccountRecordChange,
  AccountRecordsPushResponse,
  AccountRecordsResponse,
  AccountResponse,
} from "@playcounter/shared";

/** What the sync needs of the account server. */
export type AccountApi = {
  account(): Promise<AccountResponse>;
  push(changes: AccountRecordChange[]): Promise<AccountRecordsPushResponse>;
  /** Records changed after this version of the account. */
  pull(after: number): Promise<AccountRecordsResponse>;
};

/** The server answered, and refused. Anything else that is thrown means the
 *  server was not reached. */
export class AccountApiError extends Error {
  readonly status: number;
  /** "update-required", "account-full", "record-too-large", "split-push", "wrong-code",
   *  "sign-in-unavailable", "code-not-sent", "code-sent-recently", when the
   *  server names one. */
  readonly code?: string;
  readonly minAppVersion?: string | null;
  /** With "games-unknown": the games the catalog doesn't have. */
  readonly igdbIds?: number[];

  constructor(
    status: number,
    message: string,
    details: {
      code?: string;
      minAppVersion?: string | null;
      igdbIds?: number[];
    } = {},
  ) {
    // i18n-exempt: a diagnostic for logs; the UI shows its own text per case
    super(message);
    this.name = "AccountApiError";
    this.status = status;
    this.code = details.code;
    this.minAppVersion = details.minAppVersion;
    this.igdbIds = details.igdbIds;
  }
}
