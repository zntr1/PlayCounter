import {
  Copy,
  Download,
  Link2,
  ListPlus,
  RotateCcw,
  Share2,
} from "lucide-react";
import { useState } from "react";
import {
  encodeResult,
  listText,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { copyOfficialList } from "@playcounter/core/ownTierList";
import { appLanguage, getT } from "../../i18n";
import { openListLink } from "../../officialLists/bundledLists";
import { OfficialListPage } from "../../officialLists/OfficialListPage";
import type { ListApp } from "../../officialLists/ShareDialog";
import { useAppStore } from "../../store";
import { ContextMenuItem } from "../ContextMenu";
import { Button, Input, Modal } from "../primitives";
import { usePictureActions } from "../sharePicture";
import { ListHeader, type MenuItems } from "./ListHeader";
import { ListNameDialog } from "./ListNameDialog";
import { ResetListDialog } from "./ResetListDialog";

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
            void save().then((saved) => saved && onShared());
          }}
        >
          {t("Save picture")}
        </Button>
        <Button
          icon={Copy}
          disabled={!!busy}
          onClick={() => {
            void copy().then((copied) => copied && onShared());
          }}
        >
          {accounts("Copy picture")}
        </Button>
      </div>
    );
  },
};

/** A friend's link, opened as soon as it is a whole one. */
function CompareDialog({
  onOpenLink,
  onClose,
}: {
  onOpenLink: (list: OnlineList, result: ListResult) => void;
  onClose: () => void;
}) {
  const [link, setLink] = useState("");
  const wrong = link.trim() !== "";
  return (
    <Modal
      size="sm"
      labelId="compare-list-title"
      title={t("Compare with a friend's link")}
      icon={Link2}
      onClose={onClose}
      footer={
        <div className="flex justify-end">
          <Button onClick={onClose}>{own("Cancel")}</Button>
        </div>
      }
    >
      <div className="grid gap-2">
        <Input
          data-autofocus
          data-controller-item="dialog-action"
          value={link}
          onChange={(event) => {
            const found = openListLink(event.target.value);
            setLink(event.target.value);
            if (!found) return;
            onClose();
            onOpenLink(found.list, found.result);
          }}
          placeholder={t("Paste a friend's link to compare")}
          aria-label={t("Paste a friend's link to compare")}
          aria-invalid={wrong}
          className="h-11 w-full"
        />
        {wrong ? (
          <p role="alert" className="text-sm text-danger">
            {t("This isn't a link to a finished Official List.")}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

export function OfficialListsPane({
  list,
  lists,
  shared,
  onOpenLink,
  onCopied,
}: {
  list: OnlineList;
  /** The menu with every list. */
  lists: MenuItems;
  /** Somebody else's result, from a pasted link. */
  shared: ListResult | null;
  onOpenLink: (list: OnlineList, result: ListResult) => void;
  /** It is one of the player's own lists now, with this id. */
  onCopied: (id: string) => void;
}) {
  const [comparing, setComparing] = useState(false);
  const [copying, setCopying] = useState<ListResult | null>(null);
  const [resetting, setResetting] = useState<(() => void) | null>(null);
  const language = appLanguage();

  return (
    <>
      <OfficialListPage
        key={`${list.origin.id}:${list.origin.edition}:${shared ? encodeResult(shared) : ""}`}
        list={list}
        shared={shared}
        app={{
          ...app,
          header: ({ mine, progress, share, reset }) => (
            <ListHeader
              title={listText(list.title, language)}
              lists={lists}
              facts={[
                progress,
                list.question ? listText(list.question, language) : null,
              ]}
              more={(close) => (
                <>
                  <ContextMenuItem
                    icon={ListPlus}
                    onClick={() => {
                      close();
                      setCopying(mine);
                    }}
                  >
                    {own("Copy to own lists")}
                  </ContextMenuItem>
                  <ContextMenuItem
                    icon={Link2}
                    onClick={() => {
                      close();
                      setComparing(true);
                    }}
                  >
                    {t("Compare with a friend's link")}
                  </ContextMenuItem>
                </>
              )}
              danger={(close) => (
                <ContextMenuItem
                  icon={RotateCcw}
                  disabled={!reset}
                  onClick={() => {
                    close();
                    setResetting(() => reset);
                  }}
                >
                  {own("Reset")}
                </ContextMenuItem>
              )}
              share={share}
            />
          ),
        }}
      />
      {comparing ? (
        <CompareDialog
          onOpenLink={onOpenLink}
          onClose={() => setComparing(false)}
        />
      ) : null}
      {resetting ? (
        <ResetListDialog
          name={listText(list.title, language)}
          onReset={resetting}
          onClose={() => setResetting(null)}
        />
      ) : null}
      {copying ? (
        <ListNameDialog
          title={own("Copy to own lists")}
          initial={listText(list.title, language)}
          onSave={(name) => {
            const id = crypto.randomUUID();
            useAppStore.getState().saveTierList(
              copyOfficialList(list, copying, {
                id,
                name,
                language,
                now: new Date().toISOString(),
              }),
            );
            onCopied(id);
          }}
          onClose={() => setCopying(null)}
        />
      ) : null}
    </>
  );
}
