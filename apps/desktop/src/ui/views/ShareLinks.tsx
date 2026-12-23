import { Check, Copy, Link2, Link2Off } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnShare, SharesResponse } from "@playcounter/shared";
import { shareLinks } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { appLocale, getT } from "../../i18n";
import { shareLink } from "../../officialLists/listPage";
import { Button, Modal } from "../primitives";

const t = getT("shareLists");
const lists = getT("officialLists");

type Answer = SharesResponse | "loading" | "failed";

/** The account's links, asked for when a window opens. "failed": the server
 *  was not reached. Null without an account. An answer belongs to the account
 *  it was asked for, and only the newest question counts. */
export function useShares() {
  const accountId = useAccount((state) => state.session?.accountId ?? null);
  const [known, setKnown] = useState<{
    accountId: string | null;
    answer: Answer;
  }>({ accountId, answer: "loading" });
  const asked = useRef(0);
  const load = useCallback(async () => {
    const question = ++asked.current;
    if (!accountId) return;
    setKnown((before) =>
      before.accountId === accountId && typeof before.answer === "object"
        ? before
        : { accountId, answer: "loading" },
    );
    const answer = await shareLinks.list().catch(() => "failed" as const);
    if (question === asked.current) setKnown({ accountId, answer });
  }, [accountId]);
  useEffect(() => void load(), [load]);
  const answer: Answer | null =
    accountId === null
      ? null
      : known.accountId === accountId
        ? known.answer
        : "loading";
  return { answer, load };
}

/** A link to copy, by hand when the clipboard doesn't answer. */
export function CopyLink({ token }: { token: string }) {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        icon={copied === "yes" ? Check : Copy}
        onClick={() => {
          navigator.clipboard.writeText(shareLink(token)).then(
            () => setCopied("yes"),
            () => setCopied("failed"),
          );
        }}
      >
        {lists("Copy link")}
      </Button>
      <span role="status" className="text-[13px] text-text-muted">
        {copied === "yes" ? lists("Link copied.") : null}
      </span>
      {copied === "failed" ? (
        <input
          readOnly
          autoFocus
          value={shareLink(token)}
          aria-label={lists("Link to your list")}
          onFocus={(event) => event.target.select()}
          className="h-9 w-full min-w-[260px] rounded-lg border border-border bg-bg px-3 text-[13px] text-text"
        />
      ) : null}
    </span>
  );
}

function ShareRow({
  share,
  named,
  onGone,
}: {
  share: OwnShare;
  /** With the list's name, where links of several lists are shown. */
  named: boolean;
  onGone: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function turnOff() {
    setBusy(true);
    setFailed(false);
    try {
      await shareLinks.turnOff(share.id);
      onGone();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  const kind =
    share.form === "result" ? t("With my ranking") : t("Only the games");
  return (
    <li
      data-share={share.id}
      className="grid gap-2 rounded-xl border border-border bg-bg/50 px-3.5 py-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-[180px] flex-1">
          <b className="block truncate font-semibold text-text">
            {named ? share.title : kind}
          </b>
          <span className="text-[13px] text-text-muted">
            {named ? `${kind} · ` : null}
            {t("Created {{date}}", {
              date: new Date(share.createdAt).toLocaleString(appLocale(), {
                dateStyle: "medium",
                timeStyle: "short",
              }),
            })}
          </span>
        </span>
        {share.blocked ? (
          <span className="text-[13px] font-semibold text-danger">
            {t("Taken down by PlayCounter")}
          </span>
        ) : (
          <CopyLink token={share.token} />
        )}
        {asking ? null : (
          <Button icon={Link2Off} onClick={() => setAsking(true)}>
            {share.blocked ? t("Remove") : t("Turn off")}
          </Button>
        )}
      </div>
      {asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-[200px] flex-1 text-sm text-text">
            {share.blocked
              ? t("Remove this link from the list?")
              : t(
                  "Turn this link off? It stops working for everyone, for good.",
                )}
          </p>
          <Button disabled={busy} onClick={() => setAsking(false)}>
            {t("Keep it")}
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={() => void turnOff()}
          >
            {share.blocked ? t("Remove") : t("Turn off")}
          </Button>
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {t("The link couldn't be turned off. Try again in a moment.")}
        </p>
      ) : null}
    </li>
  );
}

/** The links of one list, or of all of them. */
export function ShareRows({
  shares,
  named = false,
  onChange,
}: {
  shares: readonly OwnShare[];
  named?: boolean;
  onChange: () => void;
}) {
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {shares.map((share) => (
        <ShareRow
          key={share.id}
          share={share}
          named={named}
          onGone={onChange}
        />
      ))}
    </ul>
  );
}

/** "My links": every link of the account. */
export function MyLinksDialog({ onClose }: { onClose: () => void }) {
  const { answer, load } = useShares();
  return (
    <Modal
      size="lg"
      anchor="top"
      labelId="my-links-title"
      title={t("My links")}
      icon={Link2}
      onClose={onClose}
    >
      {answer === "loading" ? (
        <p role="status" className="text-sm text-text-muted">
          {t("Loading your links…")}
        </p>
      ) : answer === "failed" ? (
        <div role="alert" className="grid justify-items-start gap-3 text-sm">
          <p>{t("Your links couldn't be loaded.")}</p>
          <Button onClick={() => void load()}>{lists("Try again")}</Button>
        </div>
      ) : answer?.shares.length ? (
        <ShareRows shares={answer.shares} named onChange={() => void load()} />
      ) : (
        <p className="text-sm text-text-muted">
          {t(
            "You haven't shared a list yet. Open one of your lists and press “Share”.",
          )}
        </p>
      )}
    </Modal>
  );
}
