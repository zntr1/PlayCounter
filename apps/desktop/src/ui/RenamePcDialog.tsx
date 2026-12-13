import { PC_NAME_LIMIT, pcLabel } from "@playcounter/core/pcNames";
import { Pencil } from "lucide-react";
import { useState, type FormEvent } from "react";
import { getT } from "../i18n";
import { useAppStore } from "../store";
import { Button, Input, Modal } from "./primitives";

const t = getT("accounts");

/** Gives a PC a name of the player's own (docs/session-pc-plan.md). */
export function RenamePcDialog({
  computerName,
  onClose,
}: {
  computerName: string;
  onClose: () => void;
}) {
  const setPcName = useAppStore((state) => state.setPcName);
  const current = useAppStore((state) => pcLabel(computerName, state.pcNames));
  const [name, setName] = useState(current);

  function submit(event: FormEvent) {
    event.preventDefault();
    setPcName(computerName, name);
    onClose();
  }

  return (
    <Modal
      size="sm"
      labelId="rename-pc-title"
      title={t("Rename {{name}}", { name: current })}
      icon={Pencil}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button variant="primary" type="submit" form="rename-pc-form">
            {t("Save")}
          </Button>
        </div>
      }
    >
      <form id="rename-pc-form" onSubmit={submit} className="grid gap-3">
        <Input
          data-autofocus
          aria-label={t("Name of the PC")}
          maxLength={PC_NAME_LIMIT}
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-11 w-full text-[15px]"
        />
        <p className="text-[13px] text-text-faint">
          {t("Leave it empty to use the computer's name, {{computer}}.", {
            computer: computerName,
          })}
        </p>
      </form>
    </Modal>
  );
}
