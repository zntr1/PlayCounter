import { ListPlus } from "lucide-react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import type { OwnTierList } from "@playcounter/core/ownTierList";
import { getT } from "../../i18n";
import { Button, Modal } from "../primitives";
import { GamePicker, useGamePicks } from "./GamePicker";

const t = getT("tierList");

/** More games for one of the player's own lists. They are copied; what
 *  changes in a shelf or the ratings later changes nothing here. */
export function AddListGamesDialog({
  list,
  library,
  onAdd,
  onClose,
}: {
  list: OwnTierList;
  library: readonly CardGame[];
  onAdd: (list: OwnTierList) => void;
  onClose: () => void;
}) {
  const picker = useGamePicks(list);
  return (
    <Modal
      size="lg"
      anchor="top"
      labelId="add-list-games-title"
      title={t("Add games")}
      icon={ListPlus}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-end gap-2">
          {picker.fits ? null : (
            <p role="alert" className="mr-auto text-sm text-danger">
              {t("That's too many games for one list. Pick fewer.")}
            </p>
          )}
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button
            variant="primary"
            disabled={!picker.picks.size || !picker.fits}
            onClick={() => {
              onAdd(picker.next);
              onClose();
            }}
          >
            {t("Add {{count, number}} games", { count: picker.picks.size })}
          </Button>
        </div>
      }
    >
      <GamePicker picker={picker} library={library} />
    </Modal>
  );
}
