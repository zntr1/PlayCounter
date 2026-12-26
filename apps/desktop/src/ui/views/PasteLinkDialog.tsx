import { ClipboardPaste } from "lucide-react";
import { useEffect, useState } from "react";
import { emptyResult, type OnlineList } from "@playcounter/core/onlineList";
import {
  copyOfficialList,
  fitsAccount,
  LIST_NAME_LIMIT,
} from "@playcounter/core/ownTierList";
import { appLanguage, getT } from "../../i18n";
import { loadShare, shareTokenIn } from "../../officialLists/listPage";
import { useAppStore } from "../../store";
import { Button, Input, Modal } from "../primitives";

const t = getT("shareLists");
const own = getT("tierList");
const lists = getT("officialLists");

/** Somebody's shared list as a new list of the player's own: its games and
 *  tiers, without the places. */
export function PasteLinkDialog({
  onCreated,
  onClose,
}: {
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const [link, setLink] = useState("");
  const [found, setFound] = useState<
    OnlineList | "loading" | "gone" | "failed" | null
  >(null);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("");
  const token = shareTokenIn(link);
  const list = typeof found === "object" ? found : null;

  useEffect(() => {
    setFound(token ? "loading" : null);
    if (!token) return;
    let current = true;
    const api = useAppStore.getState().settings.apiEndpoint.replace(/\/+$/, "");
    void loadShare(token, api).then((share) => {
      if (!current) return;
      if (typeof share === "string") {
        setFound(share);
        return;
      }
      setFound(share.list);
      setName((share.list.title as string).slice(0, LIST_NAME_LIMIT).trim());
    });
    return () => {
      current = false;
    };
  }, [token, attempt]);

  const copy = list
    ? copyOfficialList(list, emptyResult(list), {
        id: "",
        name: name.trim(),
        language: appLanguage(),
        now: new Date().toISOString(),
      })
    : null;
  const fits = !copy || fitsAccount(copy);

  return (
    <Modal
      size="md"
      anchor="top"
      labelId="paste-link-title"
      title={t("Paste a link")}
      icon={ClipboardPaste}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{own("Cancel")}</Button>
          <Button
            type="submit"
            form="paste-link-form"
            variant="primary"
            disabled={!copy?.name || !fits}
          >
            {own("Create list")}
          </Button>
        </div>
      }
    >
      <form
        id="paste-link-form"
        className="grid gap-3 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (!copy?.name || !fits) return;
          const id = crypto.randomUUID();
          useAppStore.getState().saveTierList({ ...copy, id });
          onCreated(id);
          onClose();
        }}
      >
        <p className="text-text-muted">
          {t(
            "Somebody sent you a tier list? Its games and tiers become a new list of yours to rank. Their ranking isn't copied.",
          )}
        </p>
        <Input
          data-autofocus
          data-controller-item="dialog-action"
          aria-label={t("Link to the tier list")}
          placeholder="https://playcounter.app/l/…"
          value={link}
          aria-invalid={link.trim() !== "" && !token}
          onChange={(event) => setLink(event.target.value)}
          className="h-11 w-full text-[15px]"
        />
        {link.trim() && !token ? (
          <p role="alert">{t("This isn't a link to a shared tier list.")}</p>
        ) : found === "loading" ? (
          <p role="status">{t("Loading the list…")}</p>
        ) : found === "gone" ? (
          <p role="alert">
            {lists(
              "This link doesn't work anymore. It was turned off or never existed.",
            )}
          </p>
        ) : found === "failed" ? (
          <div role="alert" className="grid justify-items-start gap-2">
            <p>{lists("The list couldn't be loaded.")}</p>
            <Button onClick={() => setAttempt(attempt + 1)}>
              {lists("Try again")}
            </Button>
          </div>
        ) : list ? (
          <>
            <label className="grid gap-1.5 font-semibold text-text">
              {own("Name of the list")}
              <Input
                data-controller-item="dialog-action"
                maxLength={LIST_NAME_LIMIT}
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="h-10 w-full font-normal"
              />
            </label>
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
            <p className="text-text-muted">
              {own("{{count, number}} games", { count: list.games.length })}
            </p>
            {fits ? null : (
              <p role="alert" className="text-danger">
                {t("This list has too many games to keep it as your own.")}
              </p>
            )}
          </>
        ) : null}
      </form>
    </Modal>
  );
}
