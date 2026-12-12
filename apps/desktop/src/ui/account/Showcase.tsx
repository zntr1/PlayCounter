import { LIBRARY_PROVIDER_LABELS, type GameAchievement } from "@playcounter/shared";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleCheckBig,
  Clock3,
  EyeOff,
  Gamepad2,
  Joystick,
  Layers,
  LayoutGrid,
  Library,
  Pencil,
  Plus,
  Star,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { achievementSummary } from "../../achievements/model";
import { loadAchievementList } from "../../achievements/achievementLists";
import { readSteamAchievements } from "../../achievements/steam";
import type {
  CardGame,
  CardPlace,
  PlayerCardData,
} from "@playcounter/core/account/playerCard";
import { usePlayerCard } from "../../account/playerCardStore";
import {
  profileGame,
  profileGameRef,
  SHOWCASE_BLOCKS,
  showcaseOf,
  type ShowcaseBlock,
} from "@playcounter/core/account/profile";
import { appLocale, formatNumericDate, getT } from "../../i18n";
import { gameStatusLabel } from "@playcounter/core/personalLibrary";
import { useCoverLookup } from "../../pickedCovers";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import {
  formatDuration,
  Panel,
  PlayCounterBadge,
  ProviderBadge,
} from "../components";
import { GameCover } from "../GameCover";
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  Modal,
  useAnchoredMenu,
} from "../primitives";
import { CoverGrid } from "./ProfileArtDialog";
import { useWideArt } from "./profileArt";
import { showcasePlaces, showcaseRows } from "./showcaseRows";

const t = getT("accounts");

/* The showcase under the player's card (docs/profile-plan.md, "Showcase"):
   blocks the player picks and orders. The same on every PC. Its rows are
   always full (docs/profile-redesign-mockups.html, showcaseRows.ts). */

function blockName(block: ShowcaseBlock): { name: string; icon: LucideIcon } {
  switch (block) {
    case "favorite":
      return { name: t("Favorite game"), icon: Star };
    case "tiers":
      return { name: t("Tier list"), icon: Layers };
    case "places":
      return { name: t("Where you play"), icon: Gamepad2 };
    case "top":
      return { name: t("Most played"), icon: Clock3 };
    case "finished":
      return {
        name: t("Finished in {{year}}", { year: new Date().getFullYear() }),
        icon: CircleCheckBig,
      };
    case "shelf":
      return { name: t("A shelf"), icon: Library };
  }
}

const number = (value: number) => value.toLocaleString(appLocale());

function BlockHeading({ block, right }: { block: ShowcaseBlock; right?: ReactNode }) {
  const { name, icon: Icon } = blockName(block);
  return (
    <h3 className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-text-muted/85">
      <Icon size={14} className="shrink-0" />
      <span className="truncate">{name}</span>
      {right ? (
        <span className="ml-auto shrink-0 text-[12.5px] font-medium normal-case tracking-normal text-text-faint">
          {right}
        </span>
      ) : null}
    </h3>
  );
}

function Cover({ game, className }: { game: CardGame; className?: string }) {
  const coverOf = useCoverLookup();
  return (
    <GameCover
      src={coverOf({ ...game, gameName: game.name }, game.coverUrl)}
      alt=""
      title={game.name}
      className={cn("object-cover", className)}
    />
  );
}

function CoverRow({
  games,
  label,
}: {
  games: readonly CardGame[];
  label: (game: CardGame) => string;
}) {
  return (
    <div className="flex gap-2.5">
      {games.map((game) => (
        <div key={game.key} className="min-w-0 max-w-[148px] flex-1" title={game.name}>
          <Cover
            game={game}
            className="aspect-[3/4] w-full rounded-lg shadow-raised"
          />
          <div className="mt-1 truncate text-xs text-text-muted">{label(game)}</div>
        </div>
      ))}
    </div>
  );
}

const tierTone = (tier: string): CSSProperties =>
  ({ "--t": `var(--color-tier-${tier.toLowerCase()})` }) as CSSProperties;

/* ── Favorite game ─────────────────────────────────────────────────────── */

/** The picked favorite; else the most played game of Favorites; else the
 *  most played game. */
function favoriteGame(card: PlayerCardData, picked: CardGame | null) {
  return (
    picked ??
    card.library.find((game) => game.favorite) ??
    card.top[0] ??
    null
  );
}

/** "All achievements" or "41 of 54 achievements": the game's list from
 *  Steam's files or the last launcher sign-in on this PC. */
function useAchievementCount(game: CardGame | null) {
  const [count, setCount] = useState<{ unlocked: number; total: number } | null>(
    null,
  );
  const sources = game?.imports ?? [];
  const key = sources.map((item) => `${item.provider}:${item.externalId}`).join();
  useEffect(() => {
    let current = true;
    setCount(null);
    void (async () => {
      for (const provider of ["steam", "epic", "gog", "xbox", "playstation"] as const) {
        for (const source of sources.filter((item) => item.provider === provider)) {
          let list: GameAchievement[] = [];
          try {
            if (provider === "steam") {
              const read = await readSteamAchievements(source.externalId);
              list = read.status === "ok" ? read.achievements : [];
            } else {
              list =
                (await loadAchievementList(provider, source.externalId))
                  ?.achievements ?? [];
            }
          } catch {
            continue;
          }
          if (list.length === 0) continue;
          if (current) setCount(achievementSummary(list));
          return;
        }
      }
    })();
    return () => {
      current = false;
    };
    // The sources are the key: a new list of the same sources reads nothing.
  }, [key]);
  return count;
}

function FavoriteBlock({ game }: { game: CardGame }) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const { art, cover } = useWideArt(game);
  const achievements = useAchievementCount(game);
  return (
    <div className="relative flex h-full min-h-[220px] items-end gap-5 overflow-hidden rounded-lg p-5">
      {art ?? cover ? (
        <img
          src={art ?? cover}
          alt=""
          aria-hidden="true"
          className={cn(
            "absolute inset-0 h-full w-full object-cover opacity-60",
            !art && "scale-125 blur-2xl",
          )}
        />
      ) : null}
      <div className="absolute inset-0 bg-gradient-to-r from-surface via-surface/85 via-35% to-surface/15" />
      <Cover
        game={game}
        className="relative aspect-[3/4] w-32 shrink-0 rounded-[10px] shadow-[0_14px_34px_rgb(0_0_0/0.6)]"
      />
      <div className="relative min-w-0 flex-1">
        <BlockHeading block="favorite" />
        <div className="-mt-1.5 flex items-center gap-2.5">
          <span className="truncate text-[26px] font-bold leading-tight tracking-tight text-text">
            {game.name}
          </span>
          {game.tier ? (
            <span
              style={tierTone(game.tier)}
              className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] bg-[rgb(var(--t))] text-sm font-extrabold text-black"
            >
              {game.tier}
            </span>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-text-muted">
          <span>
            {t("{{time}} played", { time: formatDuration(game.seconds, showDays) })}
          </span>
          {game.sessions > 0 ? (
            <span>{t("{{count, number}} sessions", { count: game.sessions })}</span>
          ) : null}
          {game.lastPlayedAt ? (
            <span>
              {t("Last played {{date}}", {
                date: formatNumericDate(game.lastPlayedAt),
              })}
            </span>
          ) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {game.status === "finished" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/35 bg-bg/60 px-2.5 py-0.5 text-xs font-semibold text-success">
              <CircleCheckBig size={13} />
              {gameStatusLabel("finished")}
            </span>
          ) : null}
          {achievements && achievements.total > 0 ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-bg/60 px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
              <Trophy size={13} />
              {achievements.unlocked === achievements.total
                ? t("All achievements")
                : t("{{unlocked}} of {{count, number}} achievements", {
                    unlocked: number(achievements.unlocked),
                    count: achievements.total,
                  })}
            </span>
          ) : null}
          {game.favorite ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg/60 px-2.5 py-0.5 text-xs font-semibold text-text">
              <Star size={13} />
              {t("Favorite")}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function FavoritePicker({ onClose }: { onClose: () => void }) {
  const library = usePlayerCard((state) => state.card?.library) ?? [];
  const profile = useAppStore((state) => state.playerProfile);
  const update = useAppStore((state) => state.updatePlayerProfile);
  const picked = profileGame(profile.favorite, library);
  return (
    <Modal
      size="wide"
      anchor="top"
      labelId="profile-favorite-title"
      title={t("Favorite game")}
      icon={Star}
      onClose={onClose}
    >
      <CoverGrid
        library={library}
        selectedKey={picked?.key ?? null}
        onPick={(game) => {
          update({ favorite: profileGameRef(game) });
          onClose();
        }}
        automatic={{
          label: t("Automatic"),
          text: t("Your most played favorite"),
          selected: !picked,
          onPick: () => {
            update({ favorite: undefined });
            onClose();
          },
        }}
      />
    </Modal>
  );
}

/* ── The other blocks ──────────────────────────────────────────────────── */

const SHOWN_TIERS = ["S", "A", "B", "C"];

function TiersBlock({ card }: { card: PlayerCardData }) {
  const rest = card.tiers
    .filter((row) => !SHOWN_TIERS.includes(row.tier))
    .reduce((sum, row) => sum + row.count, 0);
  const shown = card.tiers.filter((row) => SHOWN_TIERS.includes(row.tier));
  // One or two tiers get large covers, so the block isn't mostly empty.
  const roomy = shown.length <= 2;
  return (
    <>
      <BlockHeading
        block="tiers"
        right={t("{{count, number}} games rated", { count: card.rated })}
      />
      <div className={cn("grid", roomy ? "gap-2.5" : "gap-2")}>
        {shown.map((row) => (
          <div key={row.tier} className="flex items-center gap-2.5">
            <span
              style={tierTone(row.tier)}
              className={cn(
                "grid shrink-0 place-items-center bg-[rgb(var(--t)/0.16)] font-extrabold text-[rgb(var(--t))] shadow-[inset_0_0_0_1px_rgb(var(--t)/0.4)]",
                roomy
                  ? "h-[84px] w-[46px] rounded-[10px] text-2xl"
                  : "h-[47px] w-[34px] rounded-lg text-lg",
              )}
            >
              {row.tier}
            </span>
            <div className={cn("flex min-w-0", roomy ? "gap-2" : "gap-1.5")}>
              {row.games.map((game) => (
                <Cover
                  key={game.key}
                  game={game}
                  className={cn(
                    "shrink-0 shadow-raised",
                    roomy
                      ? "h-[84px] w-[63px] rounded-[7px]"
                      : "h-[47px] w-[35px] rounded-[5px]",
                  )}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {rest > 0 ? (
        <p className="mt-2 text-[12.5px] text-text-faint">
          {t("D and F: {{count, number}} games", { count: rest })}
        </p>
      ) : null}
    </>
  );
}

/** A fixed color per place (styles.css), whatever its rank: the launcher's
 *  own, PlayCounter's brand amber (not the accent, which the player picks),
 *  grey for emulators. */
function placeColor(place: CardPlace) {
  if (place === "none") return "rgb(var(--color-place-playcounter))";
  if (place === "emulators") return "rgb(var(--color-series-other))";
  return `rgb(var(--color-place-${place}))`;
}

function PlaceMark({ place }: { place: CardPlace }) {
  if (place === "emulators")
    return <Joystick size={18} className="shrink-0 text-text-muted" />;
  // Hours no launcher reports: PlayCounter counted them (Phil, 2026-11-30).
  if (place === "none") return <PlayCounterBadge />;
  return <ProviderBadge provider={place} variant="mark" />;
}

function placeName(place: CardPlace) {
  if (place === "emulators") return t("Emulators");
  if (place === "none") return "PlayCounter";
  return LIBRARY_PROVIDER_LABELS[place];
}

function PlacesBlock({ card }: { card: PlayerCardData }) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const total = card.places.reduce((sum, row) => sum + row.seconds, 0);
  const percent = new Intl.NumberFormat(appLocale(), {
    style: "percent",
    maximumFractionDigits: 0,
  });
  return (
    <>
      <BlockHeading
        block="places"
        right={t("{{count, number}} places, one count", {
          count: card.places.length,
        })}
      />
      <div className="mb-3 flex h-3.5 gap-0.5 overflow-hidden rounded-full">
        {card.places.map((row) => (
          <i
            key={row.place}
            title={placeName(row.place)}
            className="block h-full"
            style={{
              width: `${(row.seconds / total) * 100}%`,
              background: placeColor(row.place),
            }}
          />
        ))}
      </div>
      <div className="grid gap-1">
        {card.places.map((row) => (
          <div key={row.place} className="flex items-center gap-2.5 text-[13.5px]">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
              style={{ background: placeColor(row.place) }}
            />
            <PlaceMark place={row.place} />
            <span className="min-w-0 flex-1 truncate text-text">
              {placeName(row.place)}
            </span>
            <span className="shrink-0 font-mono text-[12.5px] text-text-muted">
              {formatDuration(row.seconds, showDays)}
            </span>
            <span className="w-11 shrink-0 text-right font-semibold text-text">
              {percent.format(row.seconds / total)}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function TopBlock({ card }: { card: PlayerCardData }) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  return (
    <>
      <BlockHeading block="top" />
      <CoverRow
        games={card.top}
        label={(game) => formatDuration(game.seconds, showDays)}
      />
    </>
  );
}

function FinishedBlock({ card }: { card: PlayerCardData }) {
  const count = card.finishedThisYear.length;
  return (
    <>
      <BlockHeading block="finished" />
      <div className="mb-3.5 flex items-end gap-3.5">
        <span className="text-[46px] font-extrabold leading-[0.95] tracking-tight text-text">
          {number(count)}
        </span>
        <span className="text-text-muted">
          {t("games finished this year", { count })}
          <span className="block text-[12.5px] text-text-faint">
            {t("Backlog: {{count, number}} games", { count: card.backlog })}
          </span>
        </span>
      </div>
      <CoverRow games={card.finishedThisYear.slice(0, 5)} label={(game) => game.name} />
    </>
  );
}

function ShelfBlock({
  card,
  shelfId,
}: {
  card: PlayerCardData;
  shelfId: string | undefined;
}) {
  const shelf = useAppStore((state) =>
    state.personalShelves.find((entry) => entry.id === shelfId),
  );
  if (!shelf) return <BlockHeading block="shelf" />;
  const games = card.library.filter((game) => game.shelfIds.includes(shelf.id));
  return (
    <>
      <BlockHeading
        block="shelf"
        right={`${shelf.name} · ${t("{{count, number}} games", { count: games.length })}`}
      />
      <CoverRow games={games.slice(0, 5)} label={(game) => game.name} />
    </>
  );
}

/* ── The showcase ──────────────────────────────────────────────────────── */

/** What a block has to show; null: nothing, so it is left out. */
function hasContent(
  block: ShowcaseBlock,
  card: PlayerCardData,
  favorite: CardGame | null,
  shelfGames: number,
) {
  switch (block) {
    case "favorite":
      return favorite !== null;
    case "tiers":
      return card.rated > 0;
    case "places":
      return card.places.length > 0;
    case "top":
      return card.top.length > 0;
    case "finished":
      return card.finishedThisYear.length > 0;
    case "shelf":
      return shelfGames > 0;
  }
}

function emptyHint(block: ShowcaseBlock) {
  switch (block) {
    case "favorite":
      return t("Pick your favorite game with the pencil.");
    case "tiers":
      return t("Rate games from S to F and they show here.");
    case "places":
      return t("Your hours show here once you play or import a launcher.");
    case "top":
      return t("Your most played games show here once you play.");
    case "finished":
      return t("Games you finish this year show here.");
    case "shelf":
      return t("Pick a shelf with the pencil.");
  }
}

function ShelfMenu({ current }: { current: string | undefined }) {
  const shelves = useAppStore((state) => state.personalShelves);
  const update = useAppStore((state) => state.updatePlayerProfile);
  const menu = useAnchoredMenu();
  return (
    <>
      <button
        ref={menu.anchorRef}
        type="button"
        title={t("Pick the shelf")}
        aria-label={t("Pick the shelf")}
        onClick={menu.toggle}
        className="grid h-[30px] w-[30px] place-items-center rounded-md hover:bg-surface-hover"
      >
        <Pencil size={15} />
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        onClose={menu.close}
        anchorRef={menu.anchorRef}
        ariaLabel={t("Pick the shelf")}
      >
        {shelves.length === 0 ? (
          <p className="px-3 py-1.5 text-sm text-text-faint">
            {t("You have no shelves yet.")}
          </p>
        ) : (
          shelves.map((shelf) => (
            <ContextMenuItem
              key={shelf.id}
              selected={shelf.id === current}
              onClick={() => {
                update({ shelfId: shelf.id });
                menu.close();
              }}
            >
              {shelf.name}
            </ContextMenuItem>
          ))
        )}
      </ContextMenu>
    </>
  );
}

function Tools({
  block,
  first,
  last,
  shelfId,
  onMove,
  onHide,
  onPickFavorite,
}: {
  block: ShowcaseBlock;
  first: boolean;
  last: boolean;
  shelfId: string | undefined;
  onMove: (step: -1 | 1) => void;
  onHide: () => void;
  onPickFavorite: () => void;
}) {
  const tool =
    "grid h-[30px] w-[30px] place-items-center rounded-md hover:bg-surface-hover disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className="absolute -top-[19px] right-3.5 z-10 flex gap-0.5 rounded-[9px] border border-accent/45 bg-surface p-[3px] text-text shadow-raised">
      {block === "favorite" ? (
        <button
          type="button"
          className={tool}
          title={t("Pick the game")}
          aria-label={t("Pick the game")}
          onClick={onPickFavorite}
        >
          <Pencil size={15} />
        </button>
      ) : null}
      {block === "shelf" ? <ShelfMenu current={shelfId} /> : null}
      <button
        type="button"
        className={tool}
        disabled={first}
        title={t("Move up")}
        aria-label={t("Move up")}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={15} />
      </button>
      <button
        type="button"
        className={tool}
        disabled={last}
        title={t("Move down")}
        aria-label={t("Move down")}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={15} />
      </button>
      <button
        type="button"
        className={tool}
        title={t("Hide")}
        aria-label={t("Hide")}
        onClick={onHide}
      >
        <EyeOff size={15} />
      </button>
    </div>
  );
}

export function Showcase({
  editing,
  onDone,
}: {
  editing: boolean;
  onDone: () => void;
}) {
  const card = usePlayerCard((state) => state.card);
  const profile = useAppStore((state) => state.playerProfile);
  const update = useAppStore((state) => state.updatePlayerProfile);
  const [pickingFavorite, setPickingFavorite] = useState(false);
  // How many blocks fit in a row: the showcase's own width decides.
  const [rowsNode, setRowsNode] = useState<HTMLDivElement | null>(null);
  const [places, setPlaces] = useState(2);
  useLayoutEffect(() => {
    if (!rowsNode) return;
    const measure = () => setPlaces(showcasePlaces(rowsNode.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(rowsNode);
    return () => observer.disconnect();
  }, [rowsNode]);
  if (!card) return null;

  const blocks = showcaseOf(profile);
  const favorite = favoriteGame(card, profileGame(profile.favorite, card.library));
  const shelfGames = profile.shelfId
    ? card.library.filter((game) => game.shelfIds.includes(profile.shelfId!))
        .length
    : 0;
  const shown = editing
    ? blocks
    : blocks.filter((block) => hasContent(block, card, favorite, shelfGames));
  const hidden = SHOWCASE_BLOCKS.filter((block) => !blocks.includes(block));
  const move = (block: ShowcaseBlock, step: -1 | 1) => {
    const order = [...blocks];
    const at = order.indexOf(block);
    [order[at], order[at + step]] = [order[at + step], order[at]];
    update({ showcase: order });
  };

  if (!editing && shown.length === 0) return null;
  return (
    <>
      {editing ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/45 bg-accent/[0.08] px-4 py-3">
          <LayoutGrid size={18} className="shrink-0 text-accent-ink" />
          <div className="min-w-0 flex-1 text-sm">
            <b className="font-semibold text-text">{t("Your showcase")}</b>
            <span className="text-text-muted">
              {" · "}
              {t("Move, hide or add blocks. The same on all your PCs.")}
            </span>
          </div>
          <Button variant="primary" icon={Check} onClick={onDone}>
            {t("Done")}
          </Button>
        </div>
      ) : null}
      {shown.length ? (
        <div
          ref={setRowsNode}
          className={cn("grid gap-4", editing && "gap-y-[30px] pt-3.5")}
        >
          {showcaseRows(shown, places).map((row) => (
            <div key={row.join()} className="flex items-stretch gap-4">
              {row.map((block) => {
                const index = shown.indexOf(block);
                const content = hasContent(block, card, favorite, shelfGames);
                return (
                  <Panel
                    key={block}
                    className={cn(
                      "relative min-w-0",
                      // The favorite game takes two places next to others.
                      block === "favorite" && row.length > 1
                        ? "flex-[2_1_0%]"
                        : "flex-[1_1_0%]",
                      block === "favorite" && content ? "p-0" : "p-5",
                      editing && "outline-dashed outline-[1.5px] outline-offset-[3px] outline-accent/55",
                    )}
                  >
                    {editing ? (
                      <Tools
                        block={block}
                        first={index === 0}
                        last={index === shown.length - 1}
                        shelfId={profile.shelfId}
                        onMove={(step) => move(block, step)}
                        onHide={() =>
                          update({ showcase: blocks.filter((entry) => entry !== block) })
                        }
                        onPickFavorite={() => setPickingFavorite(true)}
                      />
                    ) : null}
                    {!content ? (
                      <>
                        <BlockHeading block={block} />
                        <p className="text-sm text-text-faint">{emptyHint(block)}</p>
                      </>
                    ) : block === "favorite" && favorite ? (
                      <FavoriteBlock game={favorite} />
                    ) : block === "tiers" ? (
                      <TiersBlock card={card} />
                    ) : block === "places" ? (
                      <PlacesBlock card={card} />
                    ) : block === "top" ? (
                      <TopBlock card={card} />
                    ) : block === "finished" ? (
                      <FinishedBlock card={card} />
                    ) : (
                      <ShelfBlock card={card} shelfId={profile.shelfId} />
                    )}
                  </Panel>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
      {editing ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-border px-4 py-4">
          <b className="font-semibold text-text">{t("Add to your showcase")}</b>
          {hidden.length ? (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {hidden.map((block) => (
                <Button
                  key={block}
                  icon={Plus}
                  className="rounded-full"
                  onClick={() => update({ showcase: [...blocks, block] })}
                >
                  {blockName(block).name}
                </Button>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 text-sm text-text-faint">
              {t("Everything is on your showcase.")}
            </p>
          )}
        </div>
      ) : null}
      {pickingFavorite ? (
        <FavoritePicker onClose={() => setPickingFavorite(false)} />
      ) : null}
    </>
  );
}
