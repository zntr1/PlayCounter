import { Pencil, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { appLocale, getT } from "../../i18n";
import { Button, IconButton, Input, Modal } from "../primitives";

const t = getT("tierList");

/** A tier the list has or can have. The slot keeps its colour, its key and
 *  its games whatever it is called. */
export type TierSlot = {
  id: string;
  /** Empty: the list doesn't use it. */
  name: string;
  /** Its key and usual name; a tier with an id of its own has none. */
  letter?: string;
  /** `r g b`, or a variable that holds one. */
  tone: string;
  /** Whether games are in it. */
  filled: boolean;
};

export type TierNames = Record<string, string>;

export const slotNames = (slots: readonly TierSlot[]): TierNames =>
  Object.fromEntries(slots.map((slot) => [slot.id, slot.name]));

/** The names as they are saved, and what is wrong with them. */
export function readTierNames(typed: TierNames) {
  const names = Object.fromEntries(
    Object.entries(typed).map(([id, name]) => [id, name.trim()]),
  );
  const used = Object.values(names)
    .filter(Boolean)
    .map((name) => name.normalize().toLocaleLowerCase(appLocale()));
  const error = !used.length
    ? t("Give at least one tier a name.")
    : new Set(used).size !== used.length
      ? t("Use a different name for each tier.")
      : null;
  return { names, error };
}

export function TierFields({
  slots,
  typed,
  onType,
}: {
  slots: readonly TierSlot[];
  typed: TierNames;
  onType: (names: TierNames) => void;
}) {
  const { names, error } = readTierNames(typed);
  const removesGames = slots.some((slot) => slot.filled && !names[slot.id]);
  return (
    <div className="grid gap-2">
      <p className="mb-2 text-sm text-text-muted">
        {slots.every((slot) => slot.letter)
          ? t(
              "The letters are keyboard shortcuts. Clear a name to remove a tier.",
            )
          : t("Clear a name to remove a tier.")}
      </p>
      {slots.map((slot, index) => {
        const tier = slot.letter ?? (slot.name || String(index + 1));
        return (
          <div key={slot.id} className="flex items-center gap-2.5">
            <kbd
              aria-hidden="true"
              className="status-on-dark grid h-9 w-9 shrink-0 place-items-center rounded-md font-bold text-black"
              style={{ backgroundColor: `rgb(${slot.tone})` }}
            >
              {slot.letter}
            </kbd>
            <Input
              aria-label={t("Tier {{tier}}", { tier })}
              data-autofocus={index === 0 || undefined}
              data-controller-item="dialog-action"
              className="flex-1"
              value={typed[slot.id]}
              maxLength={24}
              placeholder={t("Unused")}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) =>
                onType({ ...typed, [slot.id]: event.target.value })
              }
            />
            <IconButton
              icon={X}
              aria-label={t("Clear tier {{tier}}", { tier })}
              title={t("Clear tier {{tier}}", { tier })}
              data-controller-item="dialog-action"
              disabled={!typed[slot.id]}
              onClick={() => onType({ ...typed, [slot.id]: "" })}
            />
          </div>
        );
      })}
      <div aria-live="polite" className="text-sm">
        {error ? (
          <p className="text-danger">{error}</p>
        ) : removesGames ? (
          <p className="text-text-muted">
            {t("Games in removed tiers will return to Unranked.")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function EditTiersDialog({
  slots,
  onApply,
  onClose,
}: {
  slots: readonly TierSlot[];
  /** The new names per slot; an empty one removes the tier. */
  onApply: (names: TierNames) => void;
  onClose: () => void;
}) {
  // Only what was changed here: the other names may still change on another
  // PC while the window is open.
  const [edited, setEdited] = useState<TierNames>({});
  const typed = Object.fromEntries(
    slots.map((slot) => [slot.id, edited[slot.id] ?? slot.name]),
  );
  const type = (next: TierNames) =>
    setEdited({
      ...edited,
      ...Object.fromEntries(
        Object.entries(next).filter(([id, name]) => name !== typed[id]),
      ),
    });
  const { names, error } = readTierNames(typed);
  return (
    <Modal
      labelId="edit-tiers-title"
      title={t("Edit tiers")}
      icon={Pencil}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {slots.every((slot) => slot.letter) ? (
            <Button
              variant="ghost"
              className="mr-auto"
              icon={RotateCcw}
              onClick={() =>
                type(
                  Object.fromEntries(
                    slots.map((slot) => [slot.id, slot.letter ?? ""]),
                  ),
                )
              }
            >
              {t("Restore defaults")}
            </Button>
          ) : null}
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button
            type="submit"
            form="edit-tiers-form"
            variant="primary"
            disabled={!!error}
          >
            {t("Apply")}
          </Button>
        </div>
      }
    >
      <form
        id="edit-tiers-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (error) return;
          onApply(names);
          onClose();
        }}
      >
        <TierFields slots={slots} typed={typed} onType={type} />
      </form>
    </Modal>
  );
}
