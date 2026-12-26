import { toBlob } from "html-to-image";
import { Check, Copy, Download, Send, X } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  gameTitle,
  listText,
  type ListGame,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { appLanguage, getT } from "../i18n";
import { blobToDataUrl, pictureFileName } from "../ui/pictureFile";
import {
  loadPictureCovers,
  PICTURE_WIDTH,
  TierListPicture,
} from "../ui/TierListPicture";
import { listAddress, listLink } from "./listPage";
import { toneOf } from "./tones";

const t = getT("officialLists");
const lists = getT("tierList");

async function pictureCover(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const response = await fetch(url);
    return response.ok ? await blobToDataUrl(await response.blob()) : null;
  } catch {
    return null;
  }
}

/** What the desktop app brings: its toolbar's parts, its own dialog and its
 *  way to save a picture. */
export type ListApp = {
  /** The page's top, with the list as it is on screen. While somebody else's
   *  list shows there is no progress and nothing to share or reset. */
  header: (state: {
    mine: ListResult;
    progress: ReactNode;
    share: { disabled: boolean; onClick: () => void } | null;
    /** Takes every game back to Unranked; null: none is anywhere else. */
    reset: (() => void) | null;
  }) => ReactNode;
  Dialog: ComponentType<{
    title: string;
    onClose: () => void;
    children: ReactNode;
  }>;
  PictureActions: ComponentType<{ picture: File; onShared: () => void }>;
};

type Picture =
  | { state: "making" }
  | { state: "failed" }
  | { state: "ready"; file: File; url: string };

/** The two ways to share: the link that holds the result, and a picture. */
export function ShareDialog({
  list,
  result,
  app,
  onShared,
  onClose,
}: {
  list: OnlineList;
  result: ListResult;
  app?: ListApp;
  onShared: () => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const pictureRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no");
  const [attempt, setAttempt] = useState(0);
  const [covers, setCovers] = useState<Map<string, string | null> | null>(null);
  const [picture, setPicture] = useState<Picture>({ state: "making" });

  const language = appLanguage();
  const title = listText(list.title, language);
  const link = listLink(list, result);
  const fileName = pictureFileName(title);
  const games = result.tiers.flat().map((game) => list.games[game]);
  const coverOf = (game: ListGame) => covers?.get(game.coverUrl ?? "") ?? null;
  const missing = covers ? games.filter((game) => !coverOf(game)).length : 0;

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  // The list doesn't change while the dialog is open.
  useEffect(() => {
    let current = true;
    setPicture({ state: "making" });
    void loadPictureCovers(
      games.map((game) => game.coverUrl ?? ""),
      pictureCover,
    ).then((loaded) => {
      if (current) setCovers(loaded);
    });
    return () => {
      current = false;
    };
  }, [attempt]);

  // Drawn before a button is pressed: a phone only opens its share sheet
  // right after a tap.
  useEffect(() => {
    const node = pictureRef.current;
    if (!covers || !node) return;
    let current = true;
    let url: string | null = null;
    const draw = async () => {
      await Promise.all(
        [...node.querySelectorAll("img")].map((image) =>
          image.decode().catch(() => undefined),
        ),
      );
      const options = { pixelRatio: 1.5, skipFonts: true };
      // Safari leaves pictures out of the first drawing.
      if (/^((?!chrome|android).)*safari/i.test(navigator.userAgent))
        await toBlob(node, options);
      return toBlob(node, options);
    };
    draw().then(
      (blob) => {
        if (!current) return;
        if (!blob) {
          setPicture({ state: "failed" });
          return;
        }
        url = URL.createObjectURL(blob);
        setPicture({
          state: "ready",
          file: new File([blob], fileName, { type: "image/png" }),
          url,
        });
      },
      () => {
        if (current) setPicture({ state: "failed" });
      },
    );
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [covers]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
      onShared();
    } catch {
      setCopied("failed");
      linkRef.current?.select();
    }
  }

  const canSend =
    picture.state === "ready" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [picture.file] });

  async function send() {
    if (picture.state !== "ready") return;
    try {
      await navigator.share({ files: [picture.file] });
      onShared();
    } catch {
      // Closed without sending; Save is right beside it.
    }
  }

  const drawing = covers ? (
    // Drawn out of sight at its own size.
    <div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 -z-10 h-0 w-0 overflow-hidden"
    >
      <div style={{ width: PICTURE_WIDTH }}>
        <TierListPicture
          pictureRef={pictureRef}
          title={title}
          subtitle={list.question && listText(list.question, language)}
          rows={list.tiers
            .map((tier, index) => ({
              id: tier.id,
              label: listText(tier.name, language),
              tone: toneOf(tier.color),
              games: result.tiers[index].map((game) => ({
                key: String(game),
                name: gameTitle(list.games[game]),
                cover: coverOf(list.games[game]),
              })),
            }))
            .filter((row) => row.games.length)}
          address={listAddress(list)}
          brandBase={app ? undefined : "/brands"}
        />
      </div>
    </div>
  ) : null;

  const content = (
    <>
      <section aria-labelledby="list-share-link">
        <h3 id="list-share-link" className="text-base font-bold">
          {t("As a link")}
        </h3>
        <p className="mb-2.5 mt-1 text-sm">
          {list.origin.source === "share"
            ? t(
                "Anyone who opens it sees how you ranked the games, can rank them too, and can compare. Your ranking lives in the link itself; we don't store it.",
              )
            : t(
                "Anyone who opens it sees your list, can rank the games too, and can compare. The list lives in the link itself; we don't store it.",
              )}
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={linkRef}
            readOnly
            value={link}
            aria-label={t("Link to your list")}
            onFocus={(event) => event.target.select()}
            className="h-11 min-w-0 flex-[1_1_220px] rounded-lg border border-border bg-bg px-3 text-base text-text"
          />
          <button
            type="button"
            onClick={() => void copy()}
            className="list-button list-button-primary"
          >
            {copied === "yes" ? (
              <Check size={18} aria-hidden="true" />
            ) : (
              <Copy size={18} aria-hidden="true" />
            )}
            {t("Copy link")}
          </button>
        </div>
        <p role="status" className="mt-2 text-sm empty:hidden">
          {copied === "yes"
            ? t("Link copied.")
            : copied === "failed"
              ? t("Copying didn't work. Select the link and copy it.")
              : null}
        </p>
      </section>

      <section aria-labelledby="list-share-picture">
        <h3 id="list-share-picture" className="mb-2.5 text-base font-bold">
          {t("As a picture")}
        </h3>
        {picture.state === "ready" ? (
          <>
            <img
              src={picture.url}
              alt={t("Your list as a picture")}
              className="h-auto w-full rounded-lg border border-border"
            />
            {missing ? (
              <p className="mt-2 text-sm">
                {lists(
                  "{{count, number}} covers couldn't be loaded, so the picture shows their names instead.",
                  { count: missing },
                )}
              </p>
            ) : null}
            {app ? (
              <app.PictureActions picture={picture.file} onShared={onShared} />
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={picture.url}
                  download={fileName}
                  onClick={onShared}
                  className="list-button"
                >
                  <Download size={18} aria-hidden="true" />
                  {t("Save picture")}
                </a>
                {canSend ? (
                  <button
                    type="button"
                    onClick={() => void send()}
                    className="list-button"
                  >
                    <Send size={18} aria-hidden="true" />
                    {t("Send picture")}
                  </button>
                ) : null}
              </div>
            )}
          </>
        ) : picture.state === "making" ? (
          <p
            role="status"
            className="rounded-lg border border-border bg-bg px-4 py-10 text-center text-sm"
          >
            {t("Making the picture…")}
          </p>
        ) : (
          <div role="alert" className="grid justify-items-start gap-3">
            <p className="text-sm">{t("The picture couldn't be made.")}</p>
            <button
              type="button"
              onClick={() => setAttempt((count) => count + 1)}
              className="list-button"
            >
              {t("Try again")}
            </button>
          </div>
        )}
      </section>
    </>
  );

  if (app)
    return (
      <app.Dialog title={t("Share your list")} onClose={onClose}>
        <div className="grid gap-5">{content}</div>
        {drawing}
      </app.Dialog>
    );
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="list-share-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close();
      }}
      className="m-auto max-h-[92dvh] w-[min(680px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-border bg-surface p-0 text-text backdrop:bg-black/70"
    >
      <div className="grid gap-5 p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <h2 id="list-share-title" className="flex-1 text-2xl">
            {t("Share your list")}
          </h2>
          <button
            type="button"
            aria-label={t("Close")}
            onClick={() => dialogRef.current?.close()}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-text-muted hover:bg-surface-hover hover:text-text"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {content}
      </div>
      {drawing}
    </dialog>
  );
}
