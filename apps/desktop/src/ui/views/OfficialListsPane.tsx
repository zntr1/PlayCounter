import { Copy, Download, ListPlus, Share2 } from "lucide-react";
import { useState } from "react";
import {
  emptyResult,
  encodeResult,
  listText,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { copyOfficialList } from "@playcounter/core/ownTierList";
import { appLanguage, getT } from "../../i18n";
import { openListLink } from "../../officialLists/bundledLists";
import { readDraft } from "../../officialLists/listPage";
import { OfficialListPage } from "../../officialLists/OfficialListPage";
import type { ListApp } from "../../officialLists/ShareDialog";
import { useAppStore } from "../../store";
import { Button, Input, Modal } from "../primitives";
import { usePictureActions } from "../sharePicture";
import { ListNameDialog } from "./ListNameDialog";

const t = getT("officialLists");
const accounts = getT("accounts");
const own = getT("tierList");

/* The Official Lists on the Tier list page: the board of
   playcounter.app/tierlists (docs/online-konten/umsetzungsplan.md), with the
   app's dialog and the app's way to save a picture. */

const app: Pick<ListApp, "Dialog" | "PictureActions"> = {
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

export function OfficialListsPane({
  list,
  shared,
  onOpenLink,
  onCopied,
}: {
  list: OnlineList;
  /** Somebody else's result, from a pasted link. */
  shared: ListResult | null;
  onOpenLink: (list: OnlineList, result: ListResult) => void;
  /** It is one of the player's own lists now, with this id. */
  onCopied: (id: string) => void;
}) {
  const [link, setLink] = useState("");
  const [copying, setCopying] = useState(false);
  const language = appLanguage();
  const wrong = link.trim() !== "";

  return (
    <>
      <OfficialListPage
        key={`${list.origin.id}:${list.origin.edition}:${shared ? encodeResult(shared) : ""}`}
        list={list}
        shared={shared}
        app={{
          ...app,
          heading: (
            <h2 className="text-lg font-bold">
              {listText(list.title, language)}
              <span className="ml-3 text-sm font-normal text-text-muted">
                {list.question ? listText(list.question, language) : null}
              </span>
            </h2>
          ),
          extra: (
            <>
              <Button icon={ListPlus} onClick={() => setCopying(true)}>
                {own("Copy to own lists")}
              </Button>
              <div className="relative">
                <Input
                  value={link}
                  onChange={(event) => {
                    const found = openListLink(event.target.value);
                    setLink(found ? "" : event.target.value);
                    if (found) onOpenLink(found.list, found.result);
                  }}
                  placeholder={t("Paste a friend's link to compare")}
                  aria-label={t("Paste a friend's link to compare")}
                  aria-invalid={wrong}
                  className="h-9 w-[230px] text-[13px]"
                />
                {wrong ? (
                  <p
                    role="alert"
                    className="absolute right-0 top-full z-10 mt-1 w-max max-w-[300px] rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text"
                  >
                    {t("This isn't a link to a finished Official List.")}
                  </p>
                ) : null}
              </div>
            </>
          ),
        }}
      />
      {copying ? (
        <ListNameDialog
          title={own("Copy to own lists")}
          initial={listText(list.title, language)}
          onSave={(name) => {
            const id = crypto.randomUUID();
            useAppStore.getState().saveTierList(
              copyOfficialList(list, readDraft(list) ?? emptyResult(list), {
                id,
                name,
                language,
                now: new Date().toISOString(),
              }),
            );
            onCopied(id);
          }}
          onClose={() => setCopying(false)}
        />
      ) : null}
    </>
  );
}
