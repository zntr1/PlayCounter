import {
  ChevronDown,
  ArrowLeft,
  EyeOff,
  Image as ImageIcon,
  MoreHorizontal,
  Share2,
} from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { getT } from "../../i18n";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  useAnchoredMenu,
} from "../ContextMenu";
import { Button, IconButton } from "../primitives";
import { useTierListEntry } from "../tierListEntry";

const t = getT("tierList");
const shell = getT("shell");

/** A menu's items; `close` shuts the menu. */
export type MenuItems = (close: () => void) => ReactNode;

/** Text that opens a menu: a choice that is no button of its own. */
export function QuietMenu({
  label,
  text,
  items,
  className,
}: {
  label: string;
  /** What is picked. */
  text: string;
  items: MenuItems;
  className?: string;
}) {
  const menu = useAnchoredMenu();
  return (
    <>
      <button
        type="button"
        ref={menu.anchorRef}
        title={label}
        aria-label={`${label}: ${text}`}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={menu.toggle}
        className={cn(
          "-mx-1.5 inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] text-text-muted transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
          menu.open && "bg-surface-hover text-text",
          className,
        )}
      >
        <span className="truncate">{text}</span>
        <ChevronDown size={13} aria-hidden="true" className="shrink-0" />
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        anchorRef={menu.anchorRef}
        onClose={menu.close}
        ariaLabel={label}
        maxHeight={420}
      >
        {items(menu.close)}
      </ContextMenu>
    </>
  );
}

/** The top of the Tier list page, the same for every list: its name, which
 *  opens the other lists, a line about it, and on the right "…" and Share. */
export function ListHeader({
  title,
  lists,
  facts,
  more,
  danger,
  share,
}: {
  title: string;
  lists: MenuItems;
  /** Shown in one line; what is null is left out. */
  facts: readonly ReactNode[];
  /** What else can be done with this list. */
  more?: MenuItems;
  danger?: MenuItems;
  share: { disabled: boolean; onClick: () => void } | null;
}) {
  const listMenu = useAnchoredMenu();
  const moreMenu = useAnchoredMenu();
  const fromProfile = useTierListEntry((state) => state.fromProfile);
  // The page has no heading of its own (App.tsx), so its banner's switch is
  // here.
  const banner = useAppStore(
    (state) => state.settings.viewShowHero?.tierList === true,
  );
  const inTour = useAppStore((state) => state.activeTour !== null);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        <h1 className="flex text-[24px] font-bold leading-tight tracking-tight text-text">
          <button
            type="button"
            ref={listMenu.anchorRef}
            aria-haspopup="menu"
            aria-expanded={listMenu.open}
            onClick={listMenu.toggle}
            className={cn(
              "-ml-2 inline-flex min-w-0 items-center gap-2 rounded-lg px-2 py-0.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
              listMenu.open && "bg-surface-hover",
            )}
          >
            <span className="truncate">{title}</span>
            <ChevronDown
              size={19}
              aria-hidden="true"
              className="shrink-0 text-text-muted"
            />
          </button>
        </h1>
        <ContextMenu
          open={listMenu.open}
          position={listMenu.position}
          anchorRef={listMenu.anchorRef}
          onClose={listMenu.close}
          ariaLabel={t("Which list")}
          className="min-w-56"
        >
          {lists(listMenu.close)}
        </ContextMenu>
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-text-muted">
          {facts.filter(Boolean).map((fact, index) => (
            <Fragment key={index}>
              {index ? (
                <span
                  aria-hidden="true"
                  className="h-[3px] w-[3px] rounded-full bg-text-faint"
                />
              ) : null}
              {fact}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        {fromProfile ? (
          <Button
            variant="ghost"
            icon={ArrowLeft}
            data-controller-item="view-link"
            onClick={() => useAppStore.getState().setActiveView("profile")}
          >
            {t("Back to Profile")}
          </Button>
        ) : null}
        <IconButton
          ref={moreMenu.anchorRef}
          aria-label={t("More for this list")}
          title={t("More for this list")}
          aria-haspopup="menu"
          aria-expanded={moreMenu.open}
          onClick={moreMenu.toggle}
          className={cn(
            "h-9 w-9 border-transparent",
            moreMenu.open && "bg-surface-hover text-text",
          )}
        >
          <MoreHorizontal size={19} aria-hidden="true" />
        </IconButton>
        <ContextMenu
          open={moreMenu.open}
          position={moreMenu.position}
          anchorRef={moreMenu.anchorRef}
          onClose={moreMenu.close}
          ariaLabel={title}
        >
          {more?.(moreMenu.close)}
          {inTour ? null : (
            <ContextMenuItem
              icon={banner ? EyeOff : ImageIcon}
              onClick={() => {
                moreMenu.close();
                useAppStore.getState().setViewShowHero("tierList", !banner);
              }}
            >
              {banner ? shell("Hide banner") : shell("Show banner")}
            </ContextMenuItem>
          )}
          {danger ? (
            <>
              <ContextMenuSeparator />
              {danger(moreMenu.close)}
            </>
          ) : null}
        </ContextMenu>
        {share ? (
          <Button
            variant="primary"
            icon={Share2}
            disabled={share.disabled}
            onClick={share.onClick}
          >
            {t("Share")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
