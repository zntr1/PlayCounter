import { emulatorSearchPlatforms } from "@playcounter/shared";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { appLocale, getT } from "../../../i18n";
import {
  ContextMenu,
  ContextMenuItem,
  useAnchoredMenu,
} from "../../ContextMenu";
import { Input, Select } from "../../primitives";

const t = getT("emulators");

export function EmulatorPlatformSelect({
  emulatorId,
  value,
  disabled,
  onChange,
}: {
  emulatorId: string;
  value: string;
  disabled: boolean;
  onChange: (platform: string) => void;
}) {
  const menu = useAnchoredMenu();
  const [filter, setFilter] = useState("");
  const platforms = emulatorSearchPlatforms(emulatorId);
  const locale = appLocale();
  const options = useMemo(() => {
    const entries = Object.entries(platforms);
    if (entries.length <= 8) return entries;
    const collator = new Intl.Collator(locale, { numeric: true });
    return entries.sort(([, a], [, b]) => collator.compare(a.label, b.label));
  }, [platforms, locale]);
  if (!options.length) return null;
  const all = t("All platforms");
  const label = t("Platform");
  if (options.length <= 8) {
    return (
      <Select
        aria-label={label}
        containerClassName="sm:max-w-[36%]"
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{all}</option>
        {options.map(([id, option]) => (
          <option value={id} key={id}>
            {option.label}
          </option>
        ))}
      </Select>
    );
  }

  // Both "SNES" and "Super Nintendo" find the same entry.
  const needle = filter.trim().toLowerCase();
  const matches = menu.open
    ? options.filter(([id, option]) =>
        (id + " " + option.label).toLowerCase().includes(needle),
      )
    : [];
  // Keep the current selection visible. A search for "Wii" should pick
  // that console before "GameCube / Wii" or "Wii U".
  const first = matches.findIndex(([id, option]) =>
    needle
      ? id === needle || option.label.toLowerCase() === needle
      : id === value,
  );
  if (first > 0) matches.unshift(...matches.splice(first, 1));
  const choose = (key: string) => {
    menu.close();
    menu.anchorRef.current?.focus({ preventScroll: true });
    onChange(key);
  };
  return (
    <>
      <button
        type="button"
        ref={menu.anchorRef}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        aria-label={label + ", " + (platforms[value]?.label ?? all)}
        disabled={disabled}
        className="pc-select flex min-w-0 items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2 text-sm text-text outline-none hover:border-text-faint focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50 sm:max-w-[36%]"
        onClick={() => {
          setFilter("");
          menu.toggle();
        }}
      >
        <span className="truncate">{platforms[value]?.label ?? all}</span>
        <ChevronDown size={14} className="shrink-0 text-text-muted" />
      </button>
      <ContextMenu
        {...menu}
        open={menu.open && !disabled}
        onClose={menu.close}
        role="dialog"
        ariaLabel={label}
        className="w-72 max-h-[min(22rem,65vh)]"
      >
        <div className="sticky -top-1 z-10 bg-surface p-2">
          <Input
            className="w-full"
            aria-label={t("Search platforms")}
            placeholder={t("Search platforms")}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") {
                event.preventDefault();
                if (matches.length) choose(needle ? matches[0][0] : value);
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                event.currentTarget
                  .closest('[role="dialog"]')
                  ?.querySelector<HTMLButtonElement>("[data-context-menu-item]")
                  ?.focus();
              }
            }}
          />
        </div>
        <div role="menu" aria-label={label}>
          {!needle && (
            <ContextMenuItem selected={!value} onClick={() => choose("")}>
              {all}
            </ContextMenuItem>
          )}
          {matches.map(([id, option]) => (
            <ContextMenuItem
              key={id}
              selected={id === value}
              onClick={() => choose(id)}
            >
              {option.label}
            </ContextMenuItem>
          ))}
        </div>
        {!matches.length && (
          <p className="px-3 py-2 text-sm text-text-muted">
            {t("No matching platforms")}
          </p>
        )}
      </ContextMenu>
    </>
  );
}
