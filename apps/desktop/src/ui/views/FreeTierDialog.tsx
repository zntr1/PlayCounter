import { Pencil, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { GAME_TIERS, type GameTier } from "@playcounter/core/personalLibrary";
import { appLocale, getT } from "../../i18n";
import { Button, IconButton, Input, Modal } from "../primitives";
import {
  DEFAULT_TIER_LABELS,
  setFreeTierLabels,
  useTemporaryTierGames,
} from "../tierListEntry";

const t = getT("tierList");

export function FreeTierDialog({ onClose }: { onClose: () => void }) {
  const saved = useTemporaryTierGames((state) => state.freeLabels);
  const places = useTemporaryTierGames((state) => state.free);
  const [draft, setDraft] = useState(saved ?? DEFAULT_TIER_LABELS);
  const rename = (tier: GameTier, name: string) =>
    setDraft((current) => ({ ...current, [tier]: name }));

  const labels = { ...draft };
  for (const tier of GAME_TIERS) labels[tier] = draft[tier].trim();
  const names = Object.values(labels)
    .filter(Boolean)
    .map((name) => name.normalize().toLocaleLowerCase(appLocale()));
  const error = !names.length
    ? t("Give at least one tier a name.")
    : new Set(names).size !== names.length
      ? t("Use a different name for each tier.")
      : null;
  const removesGames = Object.values(places ?? {}).some(
    (place) => !labels[place.tier],
  );

  return (
    <Modal
      labelId="free-tier-title"
      title={t("Edit tiers")}
      icon={Pencil}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="ghost"
            className="mr-auto"
            icon={RotateCcw}
            onClick={() => setDraft(DEFAULT_TIER_LABELS)}
          >
            {t("Restore defaults")}
          </Button>
          <Button onClick={onClose}>{t("Cancel")}</Button>
          <Button
            type="submit"
            form="free-tier-form"
            variant="primary"
            disabled={!!error}
          >
            {t("Apply")}
          </Button>
        </div>
      }
    >
      <form
        id="free-tier-form"
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (error) return;
          setFreeTierLabels(labels);
          onClose();
        }}
      >
        <p className="mb-2 text-sm text-text-muted">
          {t(
            "The letters are keyboard shortcuts. Clear a name to remove a tier.",
          )}
        </p>
        {GAME_TIERS.map((tier) => (
          <div key={tier} className="flex items-center gap-2.5">
            <kbd
              aria-hidden="true"
              className="status-on-dark grid h-9 w-9 shrink-0 place-items-center rounded-md font-bold text-black"
              style={{
                backgroundColor: `rgb(var(--color-tier-${tier.toLowerCase()}))`,
              }}
            >
              {tier}
            </kbd>
            <Input
              aria-label={t("Tier {{tier}}", { tier })}
              data-autofocus={tier === "S" || undefined}
              className="flex-1"
              value={draft[tier]}
              maxLength={24}
              placeholder={t("Unused")}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => rename(tier, event.target.value)}
            />
            <IconButton
              icon={X}
              aria-label={t("Clear tier {{tier}}", { tier })}
              title={t("Clear tier {{tier}}", { tier })}
              disabled={!draft[tier]}
              onClick={() => rename(tier, "")}
            />
          </div>
        ))}
        <div aria-live="polite" className="text-sm">
          {error ? (
            <p className="text-danger">{error}</p>
          ) : removesGames ? (
            <p className="text-text-muted">
              {t("Games in removed tiers will return to Unranked.")}
            </p>
          ) : null}
        </div>
      </form>
    </Modal>
  );
}
