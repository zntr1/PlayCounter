import { ArrowLeft, ListPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import {
  DEFAULT_TIERS,
  LIST_NAME_LIMIT,
  newOwnList,
  setCategory,
  setTiers,
} from "@playcounter/core/ownTierList";
import { getT } from "../../i18n";
import { toneOf } from "../../officialLists/tones";
import { useAppStore } from "../../store";
import { Button, Input, Modal } from "../primitives";
import {
  readTierNames,
  slotNames,
  TierFields,
  type TierSlot,
} from "./EditTiersDialog";
import { GamePicker, useGamePicks } from "./GamePicker";
import { CategoryInput } from "./ListNameDialog";

const t = getT("tierList");

const STEPS = 3;
const SLOTS: TierSlot[] = DEFAULT_TIERS.map((tier) => ({
  id: tier.id,
  name: tier.name,
  letter: tier.name,
  tone: toneOf(tier.color),
  filled: false,
}));

/** A new list, step by step: its name, its tiers, its games. It is saved at
 *  the end; ranking the games comes after, on its page. */
export function NewListDialog({
  library,
  onCreated,
  onClose,
}: {
  /** The library without its hidden games. */
  library: readonly CardGame[];
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [category, setCategoryText] = useState("");
  const [typed, setTyped] = useState(() => slotNames(SLOTS));
  const [discarding, setDiscarding] = useState(false);
  const { names, error } = readTierNames(typed);
  const [empty] = useState(() =>
    newOwnList(crypto.randomUUID(), "", new Date().toISOString()),
  );
  const list = useMemo(
    () => ({
      ...setTiers(
        empty,
        DEFAULT_TIERS.flatMap((tier) =>
          names[tier.id] ? [{ ...tier, name: names[tier.id] }] : [],
        ),
      ),
      name: name.trim(),
    }),
    [empty, name, typed],
  );
  const picker = useGamePicks(list);
  const ready =
    step === 1 ? name.trim() !== "" : step === 2 ? !error : picker.fits;

  // The next step's first field, as the window does for the first one.
  const bodyRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step > 1)
      bodyRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [step]);

  const forward = () => {
    if (!ready) return;
    if (step < STEPS) {
      setStep(step + 1);
      return;
    }
    const { saveTierList, tierLists } = useAppStore.getState();
    saveTierList(setCategory(picker.next, category, tierLists));
    onCreated(picker.next.id);
    onClose();
  };
  /** Picking games takes a while: they don't go with one wrong click. */
  const close = () => {
    if (picker.picks.size && !discarding) setDiscarding(true);
    else onClose();
  };

  return (
    <Modal
      size="lg"
      anchor="top"
      labelId="new-list-title"
      eyebrow={t("Step {{step}} of {{steps}}", { step, steps: STEPS })}
      title={
        step === 1
          ? t("What is your list called?")
          : step === 2
            ? t("Which tiers does it have?")
            : t("Which games are on it?")
      }
      icon={ListPlus}
      onClose={close}
      footer={
        discarding ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p role="alert" className="mr-auto text-sm text-text">
              {t("Discard this new list?")}
            </p>
            <Button onClick={() => setDiscarding(false)}>
              {t("Keep going")}
            </Button>
            <Button variant="danger" onClick={onClose}>
              {t("Discard")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {step > 1 ? (
              <Button
                icon={ArrowLeft}
                className="mr-auto"
                onClick={() => setStep(step - 1)}
              >
                {t("Back")}
              </Button>
            ) : null}
            {step < STEPS ? null : picker.fits ? (
              <span role="status" className="mr-1 text-sm text-text-muted">
                {t("{{count, number}} games picked", {
                  count: picker.picks.size,
                })}
              </span>
            ) : (
              <p role="alert" className="mr-1 text-sm text-danger">
                {t("That's too many games for one list. Pick fewer.")}
              </p>
            )}
            <Button variant="primary" disabled={!ready} onClick={forward}>
              {step < STEPS ? t("Next") : t("Create list")}
            </Button>
          </div>
        )
      }
    >
      <form
        ref={bodyRef}
        onSubmit={(event) => {
          event.preventDefault();
          // Enter in the search of the last step only searches.
          if (step < STEPS) forward();
        }}
      >
        {step === 1 ? (
          <div className="grid gap-3">
            <Input
              data-autofocus
              data-controller-item="dialog-action"
              aria-label={t("Name of the list")}
              placeholder={t("For example: Soulslikes, easiest to hardest")}
              maxLength={LIST_NAME_LIMIT}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="h-11 w-full text-[15px]"
            />
            <CategoryInput value={category} onChange={setCategoryText} />
          </div>
        ) : step === 2 ? (
          <TierFields slots={SLOTS} typed={typed} onType={setTyped} />
        ) : (
          <GamePicker picker={picker} library={library} />
        )}
      </form>
    </Modal>
  );
}
