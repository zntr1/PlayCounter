import { RotateCcw } from "lucide-react";
import { getT } from "../../i18n";
import { Button, Modal } from "../primitives";

const t = getT("tierList");

/** Asked before every game of a list loses its tier. */
export function ResetListDialog({
  name,
  onReset,
  onClose,
}: {
  name: string;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      size="sm"
      labelId="reset-list-title"
      title={t("Reset “{{name}}”?", { name })}
      icon={RotateCcw}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              onReset();
            }}
          >
            {t("Reset")}
          </Button>
        </div>
      }
    >
      <div className="grid gap-2 text-sm text-text-muted">
        <p>{t("Every game goes back to Unranked.")}</p>
        <p>{t("Your ratings, shelves and library stay as they are.")}</p>
      </div>
    </Modal>
  );
}
