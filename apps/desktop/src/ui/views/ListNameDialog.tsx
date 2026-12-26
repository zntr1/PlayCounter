import { ListPlus } from "lucide-react";
import { useState } from "react";
import {
  CATEGORY_LIMIT,
  groupLists,
  LIST_NAME_LIMIT,
} from "@playcounter/core/ownTierList";
import { appLocale, getT } from "../../i18n";
import { useAppStore } from "../../store";
import { Button, Input, Modal } from "../primitives";

const t = getT("tierList");

/** The category of a list; the ones the player has are offered. */
export function CategoryInput({
  value,
  onChange,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  const tierLists = useAppStore((state) => state.tierLists);
  const known = groupLists(tierLists, appLocale()).categories;
  return (
    <>
      <Input
        {...(autoFocus ? { "data-autofocus": "" } : {})}
        data-controller-item="dialog-action"
        aria-label={t("Category (optional)")}
        placeholder={t("Category (optional)")}
        list="list-categories"
        maxLength={CATEGORY_LIMIT}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full text-[15px]"
      />
      <datalist id="list-categories">
        {known.map(({ name }) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
}

/** Asks for the name of one of the player's own tier lists, or for its
 *  category, which can be none. */
export function ListNameDialog({
  title,
  initial = "",
  category = false,
  onSave,
  onClose,
}: {
  title: string;
  initial?: string;
  category?: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <Modal
      size="sm"
      labelId="list-name-title"
      title={title}
      icon={ListPlus}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button
            type="submit"
            form="list-name-form"
            variant="primary"
            disabled={!category && !name.trim()}
          >
            {t("Save")}
          </Button>
        </div>
      }
    >
      <form
        id="list-name-form"
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!category && !name.trim()) return;
          onSave(name.trim());
          onClose();
        }}
      >
        {category ? (
          <CategoryInput autoFocus value={name} onChange={setName} />
        ) : (
          <Input
            data-autofocus
            data-controller-item="dialog-action"
            aria-label={t("Name of the list")}
            placeholder={t("Name of the list")}
            maxLength={LIST_NAME_LIMIT}
            value={name}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
            className="h-11 w-full text-[15px]"
          />
        )}
      </form>
    </Modal>
  );
}
