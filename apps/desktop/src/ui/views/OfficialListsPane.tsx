import { Copy, Download, Share2 } from "lucide-react";
import { useState, type CSSProperties } from "react";
import {
  encodeResult,
  listText,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { appLanguage, getT } from "../../i18n";
import { officialLists, openListLink } from "../../officialLists/bundledLists";
import { OfficialListPage } from "../../officialLists/OfficialListPage";
import type { ListApp } from "../../officialLists/ShareDialog";
import { cn } from "../cn";
import { Button, Input, Modal } from "../primitives";
import { usePictureActions } from "../sharePicture";

const t = getT("officialLists");
const accounts = getT("accounts");

/* The Official Lists on the Tier list page: the board of
   playcounter.app/tierlists (docs/online-konten/umsetzungsplan.md), with the
   app's dialog and the app's way to save a picture. */

const app: ListApp = {
  Dialog: ({ title, onClose, children }) => (
    <Modal
      size="xl"
      anchor="top"
      labelId="list-share-title"
      title={title}
      icon={Share2}
      onClose={onClose}
    >
      {children}
    </Modal>
  ),
  PictureActions: ({ picture, onShared }) => {
    const { busy, save, copy } = usePictureActions(
      async () => picture,
      () => picture.name,
    );
    return (
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          icon={Download}
          disabled={!!busy}
          onClick={() => {
            onShared();
            void save();
          }}
        >
          {t("Save picture")}
        </Button>
        <Button
          icon={Copy}
          disabled={!!busy}
          onClick={() => {
            onShared();
            void copy();
          }}
        >
          {accounts("Copy picture")}
        </Button>
      </div>
    );
  },
};

export function OfficialListsPane({ height }: { height: number | null }) {
  const [list, setList] = useState<OnlineList>(officialLists[0]);
  /** Somebody else's result, from a pasted link. */
  const [shared, setShared] = useState<ListResult | null>(null);
  const [link, setLink] = useState("");
  const language = appLanguage();

  const openLink = (text: string) => {
    const found = openListLink(text);
    setLink(found ? "" : text);
    if (!found) return;
    setList(found.list);
    setShared(found.result);
  };

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] gap-3"
      style={
        {
          "--list-top": "0px",
          ...(height ? { "--list-room": `${height}px` } : {}),
        } as CSSProperties
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={t("Which Official List")}
          className="flex flex-wrap gap-2"
        >
          {officialLists.map((entry) => {
            const picked = entry.origin.id === list.origin.id;
            return (
              <button
                key={entry.origin.id}
                type="button"
                aria-pressed={picked}
                onClick={() => {
                  setList(entry);
                  setShared(null);
                }}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
                  picked
                    ? "border-accent bg-accent-tint text-accent-ink"
                    : "border-border text-text-muted hover:bg-surface-hover hover:text-text",
                )}
              >
                {listText(entry.title, language)}
              </button>
            );
          })}
        </div>
        <Input
          value={link}
          onChange={(event) => openLink(event.target.value)}
          placeholder={t("Paste a friend's link to compare")}
          aria-label={t("Paste a friend's link to compare")}
          aria-invalid={!!link.trim()}
          className="ml-auto h-9 w-full max-w-[300px] text-[13px]"
        />
      </div>
      {link.trim() ? (
        <p role="alert" className="text-right text-[13px] text-text-muted">
          {t("This isn't a link to a finished Official List.")}
        </p>
      ) : null}
      <h2 className="text-lg font-bold">{listText(list.question, language)}</h2>
      <OfficialListPage
        key={`${list.origin.id}:${list.origin.edition}:${shared ? encodeResult(shared) : ""}`}
        list={list}
        shared={shared}
        app={app}
      />
    </div>
  );
}
