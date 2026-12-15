import { LIBRARY_PROVIDER_LABELS, type GameAchievement } from "@playcounter/shared";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleCheckBig,
  Clock3,
  Columns2,
  EyeOff,
  Gamepad2,
  Joystick,
  Layers,
  LayoutGrid,
  Library,
  MoveHorizontal,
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
import {
  gameStatusLabel,
  type GameTier,
} from "@playcounter/core/personalLibrary";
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
import {
  coversThatFit,
  GAP,
  showcasePlaces,
  showcaseRows,
} from "./showcaseRows";

const t = getT("accounts");

/* The showcase under the player's card (docs/profile-plan.md, "Showcase"):
   blocks the player picks and orders. The same on every PC. Its rows are
   always full (docs/profile-redesign-mockups.html, showcaseRows.ts), and the
   covers fill their block (docs/profile-showcase-size-mockups.html). */

/** How a block is shown. */
type BlockSize = {
  /** The width inside its padding, in px: how many covers it shows. */
  width: number;
  /** "Full width": the block has the row to itself and shows more. */
  wide: boolean;
};

/** From this width on the showcase has room for "Full width"; below it (the
 *  web page on a phone) every block is normal. */
const ROOMY = 640;

/** A block's padding and border on both sides; the favorite game has only
 *  the border. */
const BLOCK_EDGE = 42;
const FAVORITE_EDGE = 2;

/** Columns for covers: they fill the row, none wider than `max`. */
const coverColumns = (count: number, max: number): CSSProperties => ({
  gridTemplateColumns: `repeat(${count}, minmax(0, ${max}px))`,
});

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

/** As many of the games as fill the row: at least five, larger ones at full
 *  width. */
function CoverRow({
  games,
  label,
  size,
}: {
  games: readonly CardGame[];
  label: (game: CardGame) => string;
  size: BlockSize;
}) {
  const max = size.wide ? 220 : 160;
  const count = coversThatFit(size.width, max, 10, 5);
  return (
    <div className="grid gap-2.5" style={coverColumns(count, max)}>
      {games.slice(0, count).map((game) => (
        <div key={game.key} className="min-w-0" title={game.name}>
          <Cover
            game={game}
            className="aspect-[3/4] w-full rounded-lg shadow-raised"
          />
          <div className="mt-1 truncate text-xs text-text-muted sm:text-[13px]">
            {label(game)}
          </div>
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

/** `roomy`: the cover and the name grow with the block's height, which the
 *  blocks next to it decide; `alone`: nothing is next to it. */
function FavoriteBlock({
  game,
  roomy,
  alone,
}: {
  game: CardGame;
  roomy: boolean;
  alone: boolean;
}) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  const { art, cover } = useWideArt(game);
  const achievements = useAchievementCount(game);
  return (
    <div
      className={cn(
        "relative flex h-full items-end gap-5 overflow-hidden rounded-lg p-5",
        roomy && "[container-type:size]",
        !roomy ? "min-h-[220px]" : alone ? "min-h-[340px]" : "min-h-[260px]",
      )}
    >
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
        className={cn(
          "relative aspect-[3/4] shrink-0 rounded-[10px] shadow-[0_14px_34px_rgb(0_0_0/0.6)]",
          roomy ? "h-[clamp(170px,74cqh,330px)]" : "w-32",
        )}
      />
      <div className="relative min-w-0 flex-1">
        <BlockHeading block="favorite" />
        <div className="-mt-1.5 flex items-center gap-2.5">
          <span
            className={cn(
              "truncate font-bold leading-tight tracking-tight text-text",
              roomy ? "text-[clamp(26px,9cqh,38px)]" : "text-[26px]",
            )}
          >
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

/** In the app the Profile's tier block leads to the Tier list page; on the
 *  website, which has no such page, its rows open where they are. */
export type OpenTiers = (tier: GameTier | null) => void;

/** The last place of a row that has more games than places: how many more.
 *  In the app it opens the Tier list page at the tier, on the website it
 *  opens the row. */
function MoreTile({
  tier,
  more,
  all,
  onOpenTiers,
  onExpand,
}: {
  tier: GameTier;
  more: number;
  all: number;
  onOpenTiers?: OpenTiers;
  onExpand: () => void;
}) {
  return (
    <button
      type="button"
      data-more-tier={tier}
      title={
        onOpenTiers
          ? t("See all {{count, number}} in your tier list", { count: all })
          : t("Show all {{count, number}} games", { count: all })
      }
      onClick={() => (onOpenTiers ? onOpenTiers(tier) : onExpand())}
      className="grid aspect-[3/4] w-full place-content-center justify-items-center gap-1 rounded-[7px] bg-[rgb(var(--t)/0.16)] text-[rgb(var(--t))] transition-colors hover:bg-[rgb(var(--t)/0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <b className="text-lg font-bold tabular-nums">+{number(more)}</b>
      <span className="flex items-center text-[11.5px] font-semibold opacity-80">
        {onOpenTiers ? (
          <>
            {t("Tier list")}
            <ChevronRight size={13} aria-hidden="true" />
          </>
        ) : (
          t("Show all")
        )}
      </span>
    </button>
  );
}

/** The last place of an opened row: closes it again (website). */
function LessTile({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      className="grid aspect-[3/4] w-full place-content-center justify-items-center gap-1 rounded-[7px] bg-[rgb(var(--t)/0.16)] text-[rgb(var(--t))] transition-colors hover:bg-[rgb(var(--t)/0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <ChevronUp size={20} aria-hidden="true" />
      <span className="text-[11.5px] font-semibold opacity-80">
        {t("Show less")}
      </span>
    </button>
  );
}

/** A row's covers in `places` places: "+N" in the last one when there are
 *  more games, every game and "Show less" when the row is open. */
function RowCovers({
  tier,
  games,
  places,
  open,
  onOpenTiers,
  onToggle,
}: {
  tier: GameTier;
  games: readonly CardGame[];
  places: number;
  open: boolean;
  onOpenTiers?: OpenTiers;
  onToggle: (open: boolean) => void;
}) {
  const cover = (game: CardGame) => (
    <Cover
      key={game.key}
      game={game}
      className="aspect-[3/4] w-full rounded-[7px] shadow-raised"
    />
  );
  if (open)
    return (
      <>
        {games.map(cover)}
        <LessTile onClose={() => onToggle(false)} />
      </>
    );
  if (games.length <= places) return <>{games.map(cover)}</>;
  const shown = games.slice(0, places - 1);
  return (
    <>
      {shown.map(cover)}
      <MoreTile
        tier={tier}
        more={games.length - shown.length}
        all={games.length}
        onOpenTiers={onOpenTiers}
        onExpand={() => onToggle(true)}
      />
    </>
  );
}

/** The tier list at full width: every tier is a lane in its color, the
 *  covers one size; what does not fit is the "+N" at the end. */
function TierLanes({
  card,
  width,
  onOpenTiers,
}: {
  card: PlayerCardData;
  width: number;
  onOpenTiers?: OpenTiers;
}) {
  const [open, setOpen] = useState<GameTier[]>([]);
  // The letter is 84 px wide, the covers have 8 px around them.
  const places = coversThatFit(width - 84 - 16, 94, 8);
  return (
    <div className="grid gap-1.5">
      {card.tiers.map((row) => (
        <div
          key={row.tier}
          data-tier={row.tier}
          style={tierTone(row.tier)}
          className="grid grid-cols-[84px_minmax(0,1fr)] overflow-hidden rounded-[10px] bg-[rgb(var(--t)/0.12)]"
        >
          {/* status-on-dark: the letter's block keeps the bright colors in
              the light theme, under the black letter. */}
          <div
            style={tierTone(row.tier)}
            className="status-on-dark grid place-content-center justify-items-center bg-[rgb(var(--t))] text-black"
          >
            <b className="text-[44px] font-extrabold leading-none tracking-tight">
              {row.tier}
            </b>
            <span className="mt-1 text-xs font-semibold tabular-nums opacity-60">
              {number(row.count)}
            </span>
          </div>
          <div className="grid gap-2 p-2" style={coverColumns(places, 94)}>
            <RowCovers
              tier={row.tier}
              games={row.games}
              places={places}
              open={open.includes(row.tier)}
              onOpenTiers={onOpenTiers}
              onToggle={(next) =>
                setOpen((current) =>
                  next
                    ? [...current, row.tier]
                    : current.filter((tier) => tier !== row.tier),
                )
              }
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function TiersBlock({
  card,
  size,
  onOpenTiers,
}: {
  card: PlayerCardData;
  size: BlockSize;
  onOpenTiers?: OpenTiers;
}) {
  const [open, setOpen] = useState<GameTier[]>([]);
  const [lowTiers, setLowTiers] = useState(false);
  const heading = (
    <BlockHeading
      block="tiers"
      right={
        <span className="flex items-center gap-2">
          {t("{{count, number}} games rated", { count: card.rated })}
          {onOpenTiers ? (
            <button
              type="button"
              onClick={() => onOpenTiers(null)}
              className="-my-1 inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 font-semibold text-accent-ink transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t("Open")}
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      }
    />
  );
  if (size.wide)
    return (
      <>
        {heading}
        <TierLanes card={card} width={size.width} onOpenTiers={onOpenTiers} />
      </>
    );
  const low = card.tiers.filter((row) => !SHOWN_TIERS.includes(row.tier));
  const rest = low.reduce((sum, row) => sum + row.count, 0);
  // The website opens D and F below the others; the app has the page.
  const shown = card.tiers.filter(
    (row) => SHOWN_TIERS.includes(row.tier) || (lowTiers && !onOpenTiers),
  );
  // One or two tiers get larger covers, so the block isn't mostly empty.
  const max = shown.length <= 2 ? 132 : 92;
  // The letter and its gap are 54 px. Fewer games than fit: fewer, larger
  // covers.
  const count = Math.min(
    coversThatFit(size.width - 54, max, 8, 6),
    Math.max(1, ...shown.map((row) => row.count)),
  );
  return (
    <>
      {heading}
      <div className="grid gap-2.5">
        {shown.map((row) => (
          <div key={row.tier} className="flex gap-2.5" style={tierTone(row.tier)}>
            <span className="grid w-11 shrink-0 place-items-center rounded-[9px] bg-[rgb(var(--t)/0.16)] text-2xl font-extrabold text-[rgb(var(--t))] shadow-[inset_0_0_0_1px_rgb(var(--t)/0.4)]">
              {row.tier}
            </span>
            <div
              className="grid min-w-0 flex-1 gap-2"
              style={coverColumns(count, max)}
            >
              <RowCovers
                tier={row.tier}
                games={row.games}
                places={count}
                open={open.includes(row.tier)}
                onOpenTiers={onOpenTiers}
                onToggle={(next) =>
                  setOpen((current) =>
                    next
                      ? [...current, row.tier]
                      : current.filter((tier) => tier !== row.tier),
                  )
                }
              />
            </div>
          </div>
        ))}
      </div>
      {rest > 0 ? (
        <button
          type="button"
          onClick={() =>
            onOpenTiers
              ? onOpenTiers(low[0].tier)
              : setLowTiers((current) => !current)
          }
          className="-ml-2 mt-2 inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[12.5px] text-text-faint transition-colors hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {onOpenTiers
            ? t("D and F: {{count, number}} games", { count: rest })
            : lowTiers
              ? t("Hide D and F")
              : t("Show D and F: {{count, number}} games", { count: rest })}
          {onOpenTiers ? (
            <ChevronRight size={14} aria-hidden="true" />
          ) : lowTiers ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
        </button>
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

function PlacesBlock({ card, wide }: { card: PlayerCardData; wide: boolean }) {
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
      <div
        className={cn(
          "flex shrink-0 gap-0.5 overflow-hidden rounded-full",
          wide ? "mb-4 h-[22px]" : "mb-3 h-3.5",
        )}
      >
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
      {/* Normal: the lines share the height a taller block next to this one
          gives it. */}
      <div
        className={
          wide
            ? "grid grid-cols-[repeat(auto-fit,minmax(330px,1fr))] gap-x-12 gap-y-3"
            : "flex flex-1 flex-col gap-1"
        }
      >
        {card.places.map((row) => (
          <div
            key={row.place}
            className={cn(
              "flex items-center gap-2.5",
              wide ? "text-[15px]" : "max-h-[52px] flex-1 text-sm",
            )}
          >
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

function TopBlock({ card, size }: { card: PlayerCardData; size: BlockSize }) {
  const showDays = useAppStore((state) => state.settings.showDurationDays);
  return (
    <>
      <BlockHeading block="top" />
      <CoverRow
        games={card.top}
        label={(game) => formatDuration(game.seconds, showDays)}
        size={size}
      />
    </>
  );
}

function FinishedBlock({
  card,
  size,
}: {
  card: PlayerCardData;
  size: BlockSize;
}) {
  const count = card.finishedThisYear.length;
  const covers = (width: number) => (
    <CoverRow
      games={card.finishedThisYear}
      label={(game) => game.name}
      size={{ ...size, width }}
    />
  );
  // At full width the figure stands next to the covers.
  if (size.wide)
    return (
      <>
        <BlockHeading block="finished" />
        <div className="flex items-center gap-8">
          <div className="w-[200px] shrink-0 text-text-muted">
            <span className="mb-2.5 block text-[84px] font-extrabold leading-[0.95] tracking-tight text-text">
              {number(count)}
            </span>
            {t("games finished this year", { count })}
            <span className="block text-[12.5px] text-text-faint">
              {t("Backlog: {{count, number}} games", { count: card.backlog })}
            </span>
          </div>
          <div className="min-w-0 flex-1">{covers(size.width - 232)}</div>
        </div>
      </>
    );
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
      {covers(size.width)}
    </>
  );
}

function ShelfBlock({
  card,
  shelfId,
  size,
}: {
  card: PlayerCardData;
  shelfId: string | undefined;
  size: BlockSize;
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
      <CoverRow games={games} label={(game) => game.name} size={size} />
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

/** "Normal" or "Full width", both always in sight. */
function SizePicker({
  wide,
  onPick,
}: {
  wide: boolean;
  onPick: (wide: boolean) => void;
}) {
  const choices: [boolean, string, LucideIcon][] = [
    [false, t("Normal"), Columns2],
    [true, t("Full width"), MoveHorizontal],
  ];
  return (
    <div className="mr-1 flex gap-0.5 border-r border-border pr-1">
      {choices.map(([value, label, Icon]) => (
        <button
          key={label}
          type="button"
          aria-pressed={wide === value}
          onClick={() => onPick(value)}
          className={cn(
            "flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-semibold",
            wide === value
              ? "bg-accent/20 text-accent-ink"
              : "text-text-muted hover:bg-surface-hover hover:text-text",
          )}
        >
          <Icon size={14} className="shrink-0" />
          {label}
        </button>
      ))}
    </div>
  );
}

function Tools({
  block,
  first,
  last,
  shelfId,
  wide,
  onResize,
  onMove,
  onHide,
  onPickFavorite,
}: {
  block: ShowcaseBlock;
  first: boolean;
  last: boolean;
  shelfId: string | undefined;
  wide: boolean;
  /** Absent: there is no room for "Full width". */
  onResize?: (wide: boolean) => void;
  onMove: (step: -1 | 1) => void;
  onHide: () => void;
  onPickFavorite: () => void;
}) {
  const tool =
    "grid h-[30px] w-[30px] place-items-center rounded-md hover:bg-surface-hover disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div className="absolute -top-[19px] right-3.5 z-10 flex gap-0.5 rounded-[9px] border border-accent/45 bg-surface p-[3px] text-text shadow-raised">
      {onResize ? <SizePicker wide={wide} onPick={onResize} /> : null}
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
  onOpenTiers,
}: {
  editing: boolean;
  onDone: () => void;
  /** The app's Tier list page; the website has none. */
  onOpenTiers?: OpenTiers;
}) {
  const card = usePlayerCard((state) => state.card);
  const profile = useAppStore((state) => state.playerProfile);
  const update = useAppStore((state) => state.updatePlayerProfile);
  const [pickingFavorite, setPickingFavorite] = useState(false);
  // The showcase's own width decides how many blocks fit in a row, and how
  // many covers in a block.
  const [rowsNode, setRowsNode] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!rowsNode) return;
    const measure = () => setWidth(rowsNode.clientWidth);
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
  const places = showcasePlaces(width);
  const roomy = width >= ROOMY;
  const picked = profile.wide ?? [];
  const wide = roomy ? picked : [];
  // The favorite game takes two places next to others.
  const share = (row: ShowcaseBlock[], block: ShowcaseBlock) =>
    block === "favorite" && row.length > 1 ? 2 : 1;
  /** The width inside a block: its share of what the row has left after the
   *  gaps and every block's edge, as flex gives it. */
  const blockWidth = (row: ShowcaseBlock[], block: ShowcaseBlock) => {
    let free = width - GAP * (row.length - 1);
    let shares = 0;
    for (const entry of row) {
      free -= entry === "favorite" && favorite ? FAVORITE_EDGE : BLOCK_EDGE;
      shares += share(row, entry);
    }
    return (free * share(row, block)) / shares;
  };
  const resize = (block: ShowcaseBlock, full: boolean) =>
    update({
      wide: full
        ? [...picked, block]
        : picked.filter((entry) => entry !== block),
    });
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
              {t("Move, resize, hide or add blocks. The same on all your PCs.")}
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
          {showcaseRows(shown, places, wide).map((row) => (
            <div key={row.join()} className="flex items-stretch gap-4">
              {row.map((block) => {
                const index = shown.indexOf(block);
                const content = hasContent(block, card, favorite, shelfGames);
                const size: BlockSize = {
                  width: blockWidth(row, block),
                  wide: wide.includes(block),
                };
                return (
                  <Panel
                    key={block}
                    data-showcase-block={block}
                    className={cn(
                      "relative min-w-0",
                      share(row, block) === 2 ? "flex-[2_1_0%]" : "flex-[1_1_0%]",
                      block === "places" && "flex flex-col",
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
                        wide={size.wide}
                        onResize={
                          roomy ? (full) => resize(block, full) : undefined
                        }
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
                      <FavoriteBlock
                        game={favorite}
                        roomy={roomy}
                        alone={row.length === 1}
                      />
                    ) : block === "tiers" ? (
                      <TiersBlock
                        card={card}
                        size={size}
                        onOpenTiers={onOpenTiers}
                      />
                    ) : block === "places" ? (
                      <PlacesBlock card={card} wide={size.wide} />
                    ) : block === "top" ? (
                      <TopBlock card={card} size={size} />
                    ) : block === "finished" ? (
                      <FinishedBlock card={card} size={size} />
                    ) : (
                      <ShelfBlock
                        card={card}
                        shelfId={profile.shelfId}
                        size={size}
                      />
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
