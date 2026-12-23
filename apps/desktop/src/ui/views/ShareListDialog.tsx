import { invoke } from "@tauri-apps/api/core";
import { Image, Link2, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  SHARE_MAX_GAMES,
  type OwnShare,
  type ShareForm,
} from "@playcounter/shared";
import { AccountApiError } from "@playcounter/core/account/api";
import {
  OWN_TIER_LIST_KIND,
  rankedOf,
  sameList,
  unrankedOf,
  type OwnTierList,
} from "@playcounter/core/ownTierList";
import { sharePreview, type SharePreview } from "@playcounter/core/shareList";
import { accountVersion, shareLinks, syncNow } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { appLanguage, getT } from "../../i18n";
import { ResultRows } from "../../officialLists/CompareView";
import { ListCover } from "../../officialLists/ListCover";
import { shareLink } from "../../officialLists/listPage";
import { useAppStore } from "../../store";
import { Choice } from "../account/AccountDialogs";
import { SignInDialog, termsOfUseUrl } from "../account/SignInDialog";
import { Button, Modal, Switch } from "../primitives";
import { CopyLink, ShareRows, useShares } from "./ShareLinks";

const t = getT("shareLists");
const lists = getT("officialLists");
const accounts = getT("accounts");
const shell = getT("shell");

/** Why there is no link, for the player. */
function refusal(error: unknown) {
  if (!(error instanceof AccountApiError))
    return t(
      "PlayCounter couldn't be reached. Check your internet connection.",
    );
  switch (error.code) {
    case "sharing-off":
      return t("New links can't be created at the moment. Try again later.");
    case "publishing-blocked":
      return t(
        "This account can't create links any more. The email we sent you says why.",
      );
    case "too-many-links":
      return t(
        "Your account has as many links as it can hold. Turn one off first.",
      );
    case "list-changed":
      return t(
        "This list was changed on another PC. Look at it again, then create the link.",
      );
    case "games-unknown":
      return t(
        "The game catalog doesn't know all of these games. They are left out now. Look at the list again, then create the link.",
      );
    case "catalog-unavailable":
      return t("The games couldn't be looked up. Try again in a moment.");
    default:
      return t("The link couldn't be created. Try again in a moment.");
  }
}

/** Exactly what the link will show: the same parts as its page. */
function Preview({
  form,
  preview,
}: {
  form: ShareForm;
  preview: SharePreview;
}) {
  const { list, result } = preview;
  if (!list) return null;
  const placed = new Set(result.tiers.flat());
  const rest = list.games.filter((_, index) => !placed.has(index));
  return (
    <section
      aria-labelledby="share-list-preview"
      className="grid gap-2.5 rounded-xl border border-border bg-bg/50 p-3.5"
    >
      <div>
        <h3
          id="share-list-preview"
          className="text-[13px] font-semibold text-text-muted"
        >
          {t("What others see")}
        </h3>
        <b className="block text-lg text-text [overflow-wrap:anywhere]">
          {list.title as string}
        </b>
      </div>
      <div className="grid max-h-[340px] gap-3 overflow-y-auto [scrollbar-width:thin]">
        {form === "result" ? (
          <ResultRows
            list={list}
            result={result}
            label={t("What others see")}
          />
        ) : (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {list.tiers.map((tier) => (
              <li
                key={tier.id}
                className="max-w-full rounded-md px-2.5 py-1 text-[13px] font-bold text-black [overflow-wrap:anywhere]"
                style={{ background: tier.color }}
              >
                {tier.name as string}
              </li>
            ))}
          </ul>
        )}
        {rest.length ? (
          <div data-share-unranked>
            {form === "result" ? (
              <h4 className="mb-1.5 text-[13px] font-semibold">
                {t("Games without a tier")}
              </h4>
            ) : null}
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {rest.map((game) => (
                <li key={game.igdbId} title={game.name}>
                  <span className="sr-only">{game.name}</span>
                  <span aria-hidden="true">
                    <ListCover
                      game={game}
                      className="h-[72px] w-[54px] rounded-md"
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** What the terms say about sharing. A change of the terms only applies to an
 *  account that agreed to it in the app (section 13 there), and accounts are
 *  older than shared lists. */
function NewTerms({ onError }: { onError: (text: string) => void }) {
  const language = appLanguage();
  return (
    <section
      aria-labelledby="share-list-terms"
      className="grid justify-items-start gap-2 rounded-xl border border-border bg-bg/50 p-3.5"
    >
      <h3 id="share-list-terms" className="font-semibold text-text">
        {t("New in the terms of use")}
      </h3>
      <ul className="m-0 grid list-disc gap-1 pl-5 text-text-muted">
        <li>
          {t(
            "PlayCounter may keep a copy of a list you share and show it to everyone who has the link.",
          )}
        </li>
        <li>
          {t(
            "Shared lists must not be illegal or insulting, and must not contain personal data of others.",
          )}
        </li>
        <li>
          {t(
            "If a list breaks these rules, PlayCounter can block its link or stop your account from sharing. You get an email that says why.",
          )}
        </li>
      </ul>
      {language !== "de" && language !== "en" ? (
        <p className="text-text-muted">
          {accounts("The terms of use are available in German and English.")}
        </p>
      ) : null}
      <button
        type="button"
        data-controller-item="dialog-action"
        className="list-link"
        onClick={() =>
          void invoke("open_external_url", {
            url: termsOfUseUrl(language),
          }).catch(() =>
            onError(
              shell("Could not open {{label}}", {
                label: accounts("Terms of use"),
              }),
            ),
          )
        }
      >
        {accounts("Terms of use")}
      </button>
    </section>
  );
}

type Props = {
  list: OwnTierList;
  onPicture: () => void;
  onClose: () => void;
};

/** A link to one of the player's own lists, or a picture of it. */
export function ShareListDialog(props: Props) {
  const accountId = useAccount((state) => state.session?.accountId ?? null);
  const [signingIn, setSigningIn] = useState(false);
  if (signingIn) return <SignInDialog onClose={() => setSigningIn(false)} />;
  // Another account, or none any more: nothing of the last one stays.
  return (
    <ShareWindow
      key={accountId ?? ""}
      {...props}
      signedIn={accountId !== null}
      onSignIn={() => setSigningIn(true)}
    />
  );
}

function ShareWindow({
  list,
  onPicture,
  onClose,
  signedIn,
  onSignIn,
}: Props & { signedIn: boolean; onSignIn: () => void }) {
  const ranked = rankedOf(list);
  const waiting = unrankedOf(list).length;
  const [form, setForm] = useState<ShareForm>(ranked ? "result" : "template");
  const [unranked, setUnranked] = useState(false);
  const [unknown, setUnknown] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<OwnShare | null>(null);
  const { answer, load } = useShares();
  const links =
    typeof answer === "object" && answer
      ? answer.shares.filter(
          (share) => share.listId === list.id && share.id !== created?.id,
        )
      : [];
  // Every link was made with the agreement, so an account with one has agreed.
  const agreed =
    created !== null || (typeof answer === "object" && !!answer?.shares.length);
  const asking = !agreed && answer !== "loading";
  const off = typeof answer === "object" && answer !== null && !answer.open;
  const preview = useMemo(
    () => sharePreview(list, { form, unranked, unknown }),
    [list, form, unranked, unknown],
  );
  const tooMany = preview.igdbIds.length > SHARE_MAX_GAMES;
  // A request that broke off is asked again under the same number: the server
  // gives the link it made then.
  const request = useRef({ what: "", id: "" });
  // Closed, or the account is another one: what isn't sent yet stays here.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  const choose = (next: ShareForm) => {
    setForm(next);
    setError(null);
  };

  async function create() {
    setBusy(true);
    setError(null);
    try {
      let version = accountVersion(OWN_TIER_LIST_KIND, list.id, list);
      if (version === null) {
        await syncNow();
        if (!shown.current) return;
        const now = useAppStore
          .getState()
          .tierLists.find((entry) => entry.id === list.id);
        // What the player looked at is what gets shared.
        if (!now || !sameList(now, list)) {
          setError(
            refusal(new AccountApiError(409, "", { code: "list-changed" })),
          );
          return;
        }
        version = accountVersion(OWN_TIER_LIST_KIND, list.id, now);
      }
      if (version === null) {
        setError(
          t(
            "This list isn't in your account yet. Check your internet connection and try again.",
          ),
        );
        return;
      }
      const wanted = {
        kind: "tier-list" as const,
        form,
        listId: list.id,
        version,
        games: preview.igdbIds,
      };
      const what = JSON.stringify(wanted);
      if (request.current.what !== what)
        request.current = { what, id: crypto.randomUUID() };
      const share = await shareLinks.create({
        ...wanted,
        requestId: request.current.id,
        language: appLanguage(),
      });
      request.current = { what: "", id: "" };
      setCreated(share);
      void load();
    } catch (failure) {
      if (failure instanceof AccountApiError) {
        if (failure.code === "games-unknown" && failure.igdbIds)
          setUnknown(new Set([...unknown, ...failure.igdbIds]));
        // The other PC's version comes in, and the preview shows it.
        if (failure.code === "list-changed") void syncNow();
      }
      setError(refusal(failure));
    } finally {
      setBusy(false);
    }
  }

  const picture = (
    <Button
      icon={Image}
      disabled={!ranked}
      className="mr-auto"
      onClick={onPicture}
    >
      {t("Share a picture instead")}
    </Button>
  );
  return (
    <Modal
      size="lg"
      anchor="top"
      labelId="share-list-title"
      title={t("Share “{{name}}”", { name: list.name })}
      icon={Share2}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {picture}
          {!signedIn ? (
            <Button variant="primary" onClick={onSignIn}>
              {t("Sign in")}
            </Button>
          ) : created ? (
            <Button onClick={() => setCreated(null)}>
              {t("Create another link")}
            </Button>
          ) : (
            <Button
              variant="primary"
              icon={Link2}
              loading={busy}
              disabled={
                busy || off || tooMany || !preview.list || answer === "loading"
              }
              onClick={() => void create()}
            >
              {asking
                ? t("Agree and create link")
                : links.some((share) => share.form === form)
                  ? t("Share the current state")
                  : t("Create link")}
            </Button>
          )}
        </div>
      }
    >
      <div className="grid gap-4 text-sm">
        {!signedIn ? (
          <p>
            {t(
              "To share a link you need a PlayCounter account. A picture works without one.",
            )}
          </p>
        ) : created ? (
          <section role="status" className="grid gap-2.5">
            <h3 className="text-base font-bold text-text">
              {t("Your link is ready")}
            </h3>
            <p className="font-semibold text-text">
              {created.form === "result"
                ? t("With my ranking")
                : t("Only the games")}
            </p>
            <p className="break-all rounded-lg border border-border bg-bg px-3 py-2.5 text-[15px] text-text [user-select:text]">
              {shareLink(created.token)}
            </p>
            <CopyLink token={created.token} />
            <p className="text-text-muted">
              {t(
                "Anyone with this link can pass it on. It always shows the list as it is now, later changes need a new link.",
              )}
            </p>
          </section>
        ) : (
          <>
            <div
              role="radiogroup"
              aria-label={t("What do you want to share?")}
              className="grid gap-2.5 sm:grid-cols-2"
            >
              {ranked ? (
                <Choice
                  disabled={busy}
                  selected={form === "result"}
                  title={t("With my ranking")}
                  text={t(
                    "Others see how you ranked the games. They can rank them too and compare.",
                  )}
                  onSelect={() => choose("result")}
                />
              ) : null}
              <Choice
                disabled={busy}
                selected={form === "template"}
                title={t("Only the games")}
                text={t(
                  "Others get the games and tiers to rank themselves. They don't see your ranking.",
                )}
                onSelect={() => choose("template")}
              />
            </div>
            {form === "result" && waiting ? (
              <label className="flex cursor-pointer items-center gap-2.5">
                <Switch
                  data-controller-item="dialog-action"
                  disabled={busy}
                  checked={unranked}
                  onChange={(event) => setUnranked(event.target.checked)}
                />
                {t("Also show the {{count, number}} games without a tier", {
                  count: waiting,
                })}
              </label>
            ) : null}
            <p className="text-text-muted">
              {t(
                "Anyone with the link can pass it on. Your name isn't shown. Game names and covers come from the game catalog.",
              )}
            </p>
            {asking ? <NewTerms onError={setError} /> : null}
            <Preview form={form} preview={preview} />
            {preview.list ? null : (
              <p role="alert">
                {t(
                  "There is nothing to share: the game catalog knows none of these games.",
                )}
              </p>
            )}
            {preview.leftOut.length ? (
              <p>
                {t(
                  "Not in the link, because the game catalog doesn't have them: {{games}}",
                  { games: preview.leftOut.join(", ") },
                )}
              </p>
            ) : null}
            {tooMany ? (
              <p role="alert" className="text-danger">
                {t("That's too many games for one link. Leave some out.")}
              </p>
            ) : null}
            {error || off ? (
              <p role="alert" className="text-danger">
                {error ??
                  refusal(
                    new AccountApiError(503, "", { code: "sharing-off" }),
                  )}
              </p>
            ) : null}
          </>
        )}
        {links.length ? (
          <section aria-labelledby="share-list-links">
            <h3
              id="share-list-links"
              className="mb-2 text-base font-bold text-text"
            >
              {t("Links to this list")}
            </h3>
            <ShareRows shares={links} onChange={() => void load()} />
          </section>
        ) : answer === "failed" && signedIn ? (
          <p>
            {t("Your links couldn't be loaded.")}{" "}
            <button
              type="button"
              onClick={() => void load()}
              className="list-link"
            >
              {lists("Try again")}
            </button>
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
