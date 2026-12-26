import {
  CircleAlert,
  Cloud,
  CloudUpload,
  Copy,
  FolderOpen,
  HardDrive,
  Info,
  Pencil,
  RotateCcw,
  Search,
  TextCursorInput,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import {
  addGames,
  DEFAULT_TIERS,
  duplicateList,
  fitsAccount,
  OWN_TIER_LIST_KIND,
  ownListGame,
  placeGame,
  rankedOf,
  removeGame,
  resetList,
  setCategory,
  setTiers,
  tierSlots,
  unrankedOf,
  type OwnListGame,
  type OwnTierList,
} from "@playcounter/core/ownTierList";
import { accountHas } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { appLocale, getT } from "../../i18n";
import { toneOf } from "../../officialLists/tones";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  hasOpenContextMenu,
} from "../ContextMenu";
import { Button, Input, Modal } from "../primitives";
import { TierRows, useTierBoard } from "../TierBoard";
import { CatalogResults, useCatalogSearch } from "./CatalogSearch";
import { EditTiersDialog } from "./EditTiersDialog";
import { ListHeader, type MenuItems } from "./ListHeader";
import { ListNameDialog } from "./ListNameDialog";
import { ownListName } from "./ListSwitcher";
import { OwnListCover, useOwnListCovers } from "./OwnListCover";
import { ResetListDialog } from "./ResetListDialog";
import { ShareListDialog } from "./ShareListDialog";
import { useShares } from "./ShareLinks";
import { TierListShareDialog } from "./TierListShareDialog";

const t = getT("tierList");
const official = getT("officialLists");
const links = getT("shareLists");

/* One of the player's own tier lists (docs/online-konten/umsetzungsplan.md,
   section 4). Every change is saved at once. It changes no rating, no shelf
   and not the library. */

type Entry = {
  key: string;
  tier?: string;
  game: OwnListGame;
  /** Found by the search, not on the list yet. */
  about?: string;
};

const number = (value: number) => value.toLocaleString(appLocale());

/** Where the list as it is now is saved. */
function SaveState({ list }: { list: OwnTierList }) {
  const failed = useAppStore((state) => state.saveFailed);
  const signedIn = useAccount((state) => state.session !== null);
  // Both change when a sync has run.
  const syncing = useAccount((state) => state.syncing);
  const status = useAccount((state) => state.status);
  const inAccount = useMemo(
    () => signedIn && accountHas(OWN_TIER_LIST_KIND, list.id, list),
    [signedIn, syncing, status, list],
  );
  const [Icon, text] = failed
    ? ([CircleAlert, t("Couldn't be saved on this PC")] as const)
    : inAccount
      ? ([Cloud, t("Saved in your account")] as const)
      : signedIn
        ? ([CloudUpload, t("Waiting to sync")] as const)
        : ([HardDrive, t("Saved on this PC")] as const);
  return (
    <span
      role="status"
      className={cn(
        "inline-flex items-center gap-1.5 text-[13px]",
        failed ? "text-danger" : "text-text-muted",
      )}
    >
      <Icon size={14} aria-hidden="true" />
      {text}
    </span>
  );
}

/** Deleting a list turns its links off, once the account knows of it. */
function LinksOfDeleted({ listId }: { listId: string }) {
  const { answer } = useShares();
  if (answer === null) return null;
  // The list can be deleted before the links are known.
  if (answer === "loading" || answer === "failed")
    return (
      <p>
        {links(
          "If you shared links to this list, they stop working as soon as the deletion has synced.",
        )}
      </p>
    );
  const count = answer.shares.filter((share) => share.listId === listId).length;
  return count ? (
    <p className="text-text">
      {links(
        "{{count, number}} links to this list stop working as soon as the deletion has synced.",
        { count },
      )}
    </p>
  ) : null;
}

export function OwnListPane({
  list,
  lists,
  library,
  onOpenList,
  onOpenDetails,
}: {
  list: OwnTierList;
  /** The menu with every list. */
  lists: MenuItems;
  /** The library without its hidden games. */
  library: readonly CardGame[];
  /** Another list to show; null: none, this one is gone. */
  onOpenList: (id: string | null) => void;
  onOpenDetails: (game: CardGame) => void;
}) {
  const tierLists = useAppStore((state) => state.tierLists);
  const saveTierList = useAppStore((state) => state.saveTierList);
  const deleteTierList = useAppStore((state) => state.deleteTierList);
  const addToast = useAppStore((state) => state.addToast);
  const original = useAppStore((state) =>
    list.copyOf
      ? state.tierLists.find((entry) => entry.id === list.copyOf)
      : undefined,
  );
  const signedIn = useAccount((state) => state.session !== null);
  const { cards, coverOf } = useOwnListCovers();
  const [search, setSearch] = useState("");
  const catalog = useCatalogSearch(search);
  const [dialog, setDialog] = useState<
    | "tiers"
    | "share"
    | "picture"
    | "rename"
    | "category"
    | "duplicate"
    | "reset"
    | "delete"
    | null
  >(null);
  const close = () => setDialog(null);
  const [menu, setMenu] = useState<{
    entry: Entry;
    position: { x: number; y: number };
  } | null>(null);

  const change = (next: OwnTierList) => {
    if (next === list) return;
    if (next.games.length > list.games.length && !fitsAccount(next)) {
      addToast({
        tone: "error",
        title: t("This list is full"),
        detail: t("Remove a game before you add another one."),
      });
      return;
    }
    saveTierList(next);
  };

  const byKey = new Map(list.games.map((game) => [game.key, game]));
  const rows = Object.fromEntries(
    list.tiers.map((tier) => [
      tier.id,
      (list.places[tier.id] ?? []).map(
        (key): Entry => ({ key, tier: tier.id, game: byKey.get(key)! }),
      ),
    ]),
  );
  const unranked = unrankedOf(list);
  const needle = search.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(needle);
  const pool = unranked
    .filter((game) => matches(game.name))
    .map((game): Entry => ({ key: game.key, game }));
  const fromLibrary = needle
    ? library
        .filter((game) => matches(game.name))
        .sort(
          (left, right) =>
            right.seconds - left.seconds || left.name.localeCompare(right.name),
        )
        .map(
          (game): Entry => ({
            key: ownListGame(game).key,
            game: ownListGame(game),
            about: t("From your library"),
          }),
        )
        .filter((entry) => !byKey.has(entry.key))
    : [];
  const shownKeys = new Set(fromLibrary.map((entry) => entry.key));
  const fromCatalog = catalog.games
    .map(
      (game): Entry => ({
        key: ownListGame({ ...game, source: "igdb" }).key,
        game: ownListGame({ ...game, source: "igdb" }),
        about: game.about,
      }),
    )
    .filter((entry) => !byKey.has(entry.key) && !shownKeys.has(entry.key));
  const ranked = rankedOf(list);
  const tierName = (id: string) =>
    list.tiers.find((tier) => tier.id === id)?.name ?? "";

  /** The list with the game on it, wherever it was found. */
  const withGame = (entry: Entry) => addGames(list, [{ game: entry.game }]);
  const setTier = (entry: Entry, tier: string | null) =>
    change(placeGame(withGame(entry), entry.key, tier));

  const board = useTierBoard<string, Entry>({
    tiers: list.tiers.map((tier) => ({
      id: tier.id,
      name: tier.name,
      tone: toneOf(tier.color),
    })),
    rows,
    pool,
    others: [...fromLibrary, ...fromCatalog],
    labelWidth: list.tiers.some((tier) => tier.name.length > 1) ? 144 : 84,
    /** 1, 2, 3 … for the tiers in their order, and a tier's own letter. */
    tierOfKey: (key) =>
      key === "Delete" || key === "Backspace"
        ? null
        : /^\d$/.test(key)
          ? list.tiers[Number(key) - 1]?.id
          : list.tiers.find((tier) => tier.id === key.toLowerCase())?.id,
    keysOff: () => dialog !== null || hasOpenContextMenu(),
    describe: (entry) => ({
      title:
        entry.about === undefined
          ? entry.game.name
          : t("{{game}}: click or drag to put it on this list", {
              game: entry.game.name,
            }),
      label: entry.tier
        ? t("{{game}}, tier {{tier}}", {
            game: entry.game.name,
            tier: tierName(entry.tier),
          })
        : t("{{game}}, unranked", { game: entry.game.name }),
      text: (
        <span className="pointer-events-none min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-text">
            {entry.game.name}
          </span>
          <span className="block truncate text-xs text-text-muted">
            {entry.about}
          </span>
        </span>
      ),
    }),
    picture: (entry, className) => (
      <OwnListCover
        name={entry.game.name}
        src={coverOf(entry.game)}
        className={className}
      />
    ),
    onOpen: (entry, byPress) => {
      if (entry.about !== undefined) {
        change(withGame(entry));
        return;
      }
      // Pressing only drags; Enter opens the menu, at the cover.
      if (byPress) return;
      const cover = [
        ...(board.rootRef.current?.querySelectorAll<HTMLElement>(
          "[data-game]",
        ) ?? []),
      ].find((element) => element.dataset.game === entry.key);
      const box = cover?.getBoundingClientRect();
      setMenu({
        entry,
        position: { x: box?.left ?? 0, y: (box?.bottom ?? 0) + 4 },
      });
    },
    onTier: setTier,
    onDrop: (entry, to, from, fromIndex) => {
      if (to.tier === null) {
        if (entry.tier || entry.about !== undefined) setTier(entry, null);
        return;
      }
      if (to.tier === from && to.index === fromIndex) return;
      change(placeGame(withGame(entry), entry.key, to.tier, to.index));
    },
    onMenu: (entry, position) => {
      if (entry.about === undefined) setMenu({ entry, position });
    },
    removal: (entry) =>
      entry.tier
        ? {
            label: official("Back to Unranked"),
            run: () => setTier(entry, null),
          }
        : {
            label: t("Remove from this list"),
            run: () => change(removeGame(list, entry.key)),
          },
  });
  const { rootRef, target, rowOf, coverButton } = board;
  const slots = tierSlots(list);
  // Only the usual tiers have a letter as their key: the ids of a list from
  // a link are numbers, and its keys go by the order.
  const usual = slots.every(({ tier }) =>
    DEFAULT_TIERS.some(({ id }) => id === tier.id),
  );
  const owned = menu ? cards.get(menu.entry.key) : undefined;

  return (
    <div ref={rootRef} className="flex min-h-0 flex-col gap-3">
      <ListHeader
        title={ownListName(list, tierLists)}
        lists={lists}
        facts={[
          <span key="ranked">
            {list.games.length
              ? t("{{ranked}} of {{count, number}} ranked", {
                  ranked: number(ranked),
                  count: list.games.length,
                })
              : t("No games yet")}
          </span>,
          <SaveState key="saved" list={list} />,
        ]}
        more={(closeMenu) =>
          (
            [
              ["tiers", Pencil, t("Edit tiers")],
              ["rename", TextCursorInput, t("Rename")],
              ["category", FolderOpen, t("Change category")],
              ["duplicate", Copy, t("Duplicate")],
            ] as const
          ).map(([id, icon, label]) => (
            <ContextMenuItem
              key={id}
              icon={icon}
              onClick={() => {
                closeMenu();
                setDialog(id);
              }}
            >
              {label}
            </ContextMenuItem>
          ))
        }
        danger={(closeMenu) => (
          <>
            <ContextMenuItem
              icon={RotateCcw}
              disabled={!ranked}
              onClick={() => {
                closeMenu();
                setDialog("reset");
              }}
            >
              {t("Reset")}
            </ContextMenuItem>
            <ContextMenuItem
              icon={Trash2}
              danger
              onClick={() => {
                closeMenu();
                setDialog("delete");
              }}
            >
              {t("Delete list")}
            </ContextMenuItem>
          </>
        )}
        share={{
          disabled: list.games.length === 0,
          onClick: () => setDialog("share"),
        }}
      />

      {original ? (
        <div
          role="note"
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text"
        >
          <span className="min-w-[240px] flex-1">
            {t(
              "This list was changed in two places, so PlayCounter kept both versions. This is the second one.",
            )}
          </span>
          <Button onClick={() => onOpenList(original.id)}>
            {t("Show the first one")}
          </Button>
          <Button
            onClick={() => {
              const { copyOf: _copyOf, ...kept } = list;
              saveTierList(kept);
            }}
          >
            {t("Keep both")}
          </Button>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(224px,320px)] gap-3">
        <TierRows
          board={board}
          label={list.name}
          className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
          hint={
            ranked
              ? null
              : official(
                  "Drag a game here, or hover over it and press 1 to {{last}}.",
                  { last: list.tiers.length },
                )
          }
          edit={{ label: t("Edit tiers"), run: () => setDialog("tiers") }}
        />
        <section
          aria-label={t("Unranked games")}
          style={{ "--t": "var(--color-accent)" } as CSSProperties}
          className={cn(
            "flex min-h-0 flex-col rounded-xl border border-border bg-surface transition-colors",
            target?.tier === null && "border-accent/60 bg-surface-hover",
          )}
        >
          <div className="grid gap-1.5 px-3.5 pb-2 pt-2.5">
            <h3 className="text-[15px] font-bold">
              {t("Unranked")}
              {unranked.length ? (
                <span className="ml-2 font-medium tabular-nums text-text-muted">
                  {number(unranked.length)}
                </span>
              ) : null}
            </h3>
            <div className="relative">
              <Search
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-faint"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("Search for a game to add")}
                aria-label={t("Search for a game to add")}
                className="h-8 w-full py-1 pl-8 text-[13px]"
              />
            </div>
          </div>
          <div
            data-drop=""
            className="flex min-h-0 flex-1 flex-wrap content-start gap-1.5 overflow-y-auto px-3.5 pb-3 pt-1 [scrollbar-width:thin]"
          >
            {needle && pool.length ? (
              <h3 className="w-full text-[13px] font-semibold text-text-muted">
                {t("Already on this list")}
              </h3>
            ) : null}
            {rowOf(null).map((entry) => coverButton(entry, 112))}
            {/* What the search finds elsewhere speaks for itself. */}
            {rowOf(null).length === 0 &&
            !fromLibrary.length &&
            catalog.state === "idle" ? (
              <p className="m-auto px-3 text-center text-sm text-text-muted">
                {needle
                  ? t("No unranked game matches “{{search}}”.", {
                      search: search.trim(),
                    })
                  : list.games.length
                    ? t("Every game is ranked! Drag one here to unrank it.")
                    : t("Search for a game to put it on this list.")}
              </p>
            ) : null}
            {fromLibrary.length ? (
              <div className="mt-2 w-full border-t border-border/70 pt-2.5">
                <h3 className="mb-2 text-[13px] font-bold">
                  {t("From your library")}
                </h3>
                <div className="grid gap-1.5">
                  {fromLibrary.map((entry) => coverButton(entry, 112, true))}
                </div>
              </div>
            ) : null}
            <CatalogResults
              search={catalog}
              note={t(
                "Click or drag a game to put it on this list. It isn't added to your library.",
              )}
            >
              {fromCatalog.map((entry) => coverButton(entry, 112, true))}
            </CatalogResults>
          </div>
        </section>
      </div>

      {menu ? (
        <ContextMenu
          open
          position={menu.position}
          onClose={() => setMenu(null)}
          ariaLabel={menu.entry.game.name}
        >
          {list.tiers.map((tier) => (
            <ContextMenuItem
              key={tier.id}
              mark={
                <span
                  aria-hidden="true"
                  style={{ background: tier.color }}
                  className="h-4 w-4 shrink-0 rounded"
                />
              }
              selected={menu.entry.tier === tier.id}
              onClick={() => {
                setMenu(null);
                if (menu.entry.tier !== tier.id) setTier(menu.entry, tier.id);
              }}
            >
              {tier.name}
            </ContextMenuItem>
          ))}
          {menu.entry.tier ? (
            <ContextMenuItem
              icon={X}
              onClick={() => {
                setMenu(null);
                setTier(menu.entry, null);
              }}
            >
              {t("Clear tier")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuSeparator />
          {owned ? (
            <ContextMenuItem
              icon={Info}
              onClick={() => {
                setMenu(null);
                onOpenDetails(owned);
              }}
            >
              {t("Open Details")}
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem
            icon={Trash2}
            onClick={() => {
              setMenu(null);
              change(removeGame(list, menu.entry.key));
            }}
          >
            {t("Remove from this list")}
          </ContextMenuItem>
        </ContextMenu>
      ) : null}

      {dialog === "tiers" ? (
        <EditTiersDialog
          slots={slots.map(({ tier, used }) => ({
            id: tier.id,
            name: used ? tier.name : "",
            ...(usual ? { letter: tier.id.toUpperCase() } : {}),
            tone: toneOf(tier.color),
            filled: (list.places[tier.id]?.length ?? 0) > 0,
          }))}
          onApply={(names) =>
            change(
              setTiers(
                list,
                slots.flatMap(({ tier }) =>
                  names[tier.id] ? [{ ...tier, name: names[tier.id] }] : [],
                ),
              ),
            )
          }
          onClose={close}
        />
      ) : null}
      {dialog === "share" ? (
        <ShareListDialog
          list={list}
          onPicture={() => setDialog("picture")}
          onClose={close}
        />
      ) : null}
      {dialog === "picture" ? (
        <TierListShareDialog
          tiers={list.tiers.map((tier) => ({
            id: tier.id,
            label: tier.name,
            tone: toneOf(tier.color),
            games: rows[tier.id].map((entry) => entry.game),
          }))}
          defaultTitle={list.name}
          coverUrl={coverOf}
          onClose={close}
        />
      ) : null}
      {dialog === "rename" ? (
        <ListNameDialog
          title={t("Rename list")}
          initial={list.name}
          onSave={(name) => {
            if (name !== list.name) saveTierList({ ...list, name });
          }}
          onClose={close}
        />
      ) : null}
      {dialog === "category" ? (
        <ListNameDialog
          title={t("Change category")}
          category
          initial={list.category}
          onSave={(name) => {
            const next = setCategory(list, name, tierLists);
            if (next !== list) saveTierList(next);
          }}
          onClose={close}
        />
      ) : null}
      {dialog === "duplicate" ? (
        <ListNameDialog
          title={t("Duplicate list")}
          initial={t("{{name}} (copy)", { name: list.name })}
          onSave={(name) => {
            const id = crypto.randomUUID();
            saveTierList(
              duplicateList(list, id, name, new Date().toISOString()),
            );
            onOpenList(id);
          }}
          onClose={close}
        />
      ) : null}
      {dialog === "reset" ? (
        <ResetListDialog
          name={list.name}
          onReset={() => change(resetList(list))}
          onClose={close}
        />
      ) : null}
      {dialog === "delete" ? (
        <Modal
          size="sm"
          labelId="delete-list-title"
          title={t("Delete “{{name}}”?", { name: list.name })}
          icon={Trash2}
          onClose={close}
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={close}>{t("Cancel")}</Button>
              <Button
                variant="danger"
                onClick={() => {
                  close();
                  deleteTierList(list.id);
                  onOpenList(null);
                }}
              >
                {t("Delete list")}
              </Button>
            </div>
          }
        >
          <div className="grid gap-2 text-sm text-text-muted">
            <p>
              {signedIn
                ? t("The list is deleted from your account and all your PCs.")
                : t("The list is deleted from this PC.")}
            </p>
            <LinksOfDeleted listId={list.id} />
            <p>{t("Your ratings, shelves and library stay as they are.")}</p>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
