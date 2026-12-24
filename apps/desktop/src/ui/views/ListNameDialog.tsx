import { ListPlus } from "lucide-react";
import { useState } from "react";
import { LIST_NAME_LIMIT } from "@playcounter/core/ownTierList";
import { getT } from "../../i18n";
import { Button, Input, Modal } from "../primitives";

const t = getT("tierList");

/** Asks for the name of one of the player's own tier lists. */
export function ListNameDialog({
  title,
  initial = "",
  onSave,
  onClose,
}: {
  title: string;
  initial?: string;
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
            disabled={!name.trim()}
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
          if (!name.trim()) return;
          onSave(name.trim());
          onClose();
        }}
      >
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
      </form>
    </Modal>
  );
}
