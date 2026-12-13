import { Check, ImageIcon, RefreshCw, Search, Sparkles, ZoomIn, ZoomOut } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import type { CardGame } from "@playcounter/core/account/playerCard";
import { usePlayerCard } from "../../account/playerCardStore";
import {
  profileGameRef,
  ZOOM_MAX,
  type PlayerProfile,
} from "@playcounter/core/account/profile";
import { getT } from "../../i18n";
import { useCoverLookup } from "../../pickedCovers";
import { useAppStore } from "../../store";
import { cn } from "../cn";
import { GameCover } from "../GameCover";
import { Button, Input, Modal } from "../primitives";
import { pictureColorStyle, usePictureColor } from "./pictureColor";
import {
  AUTOMATIC_CROP,
  cropStyle,
  ProfileBannerArt,
  useCoverWall,
  useLibraryCovers,
  useProfileArt,
  useWideArt,
} from "./profileArt";

const t = getT("accounts");

/** Games a page: 4 rows of banners, about 4 rows of covers. Only the page
 *  shown is built, and only its banners are looked up. */
const BANNER_PAGE = 12;
const COVER_PAGE = 28;
const CIRCLE = 180;

function Picked() {
  return (
    <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-accent text-accent-fg">
      <Check size={13} strokeWidth={3} />
    </span>
  );
}

const tile =
  "relative overflow-hidden rounded-lg bg-surface-hover shadow-[inset_0_0_0_1px_rgb(var(--color-border))] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";
const tileOn = "shadow-[0_0_0_2px_rgb(var(--color-accent))]";

/** The library's games to pick from, with search: most played first, a page
 *  at a time. `first`: tiles the grid puts before the games on the first
 *  page while nothing is searched ("Automatic"); they take a place of the
 *  page, so its rows stay full. */
export function useGameSearch(
  library: readonly CardGame[],
  pageSize: number,
  first = 0,
) {
  const [query, setQuery] = useState("");
  const [wanted, setPage] = useState(1);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? library.filter((game) => game.name.toLowerCase().includes(needle))
      : library;
  }, [library, query]);
  const before = query.trim() ? 0 : first;
  const pageCount = Math.max(
    1,
    Math.ceil((matches.length + before) / pageSize),
  );
  // A library that shrank keeps the page in range.
  const page = Math.min(wanted, pageCount);
  const start = Math.max(0, (page - 1) * pageSize - before);
  return {
    query,
    setQuery: (value: string) => {
      setQuery(value);
      setPage(1);
    },
    games: matches.slice(start, page * pageSize - before),
    /** Whether the tiles before the games show: first page, no search. */
    showsFirst: before > 0 && page === 1,
    page,
    pageCount,
    setPage,
    none: matches.length === 0,
  };
}

/** Previous and Next under a grid, while there is more than one page. */
function Pager({
  page,
  pageCount,
  setPage,
}: {
  page: number;
  pageCount: number;
  setPage: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-3 text-sm text-text-muted">
      <Button
        variant="ghost"
        disabled={page === 1}
        onClick={() => setPage(page - 1)}
      >
        {t("Previous")}
      </Button>
      <span>{t("Page {{page}} of {{pageCount}}", { page, pageCount })}</span>
      <Button
        variant="ghost"
        disabled={page === pageCount}
        onClick={() => setPage(page + 1)}
      >
        {t("Next")}
      </Button>
    </div>
  );
}

export function GameSearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Search
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
      />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t("Search your games")}
        aria-label={t("Search your games")}
        className="pl-9"
      />
    </div>
  );
}

/** Covers of the library to pick one from; `automatic` comes first. */
export function CoverGrid({
  library,
  selectedKey,
  onPick,
  automatic,
}: {
  library: readonly CardGame[];
  selectedKey: string | null;
  onPick: (game: CardGame) => void;
  automatic?: { label: string; text: string; selected: boolean; onPick: () => void };
}) {
  const coverOf = useCoverLookup();
  const search = useGameSearch(library, COVER_PAGE, automatic ? 1 : 0);
  return (
    <div className="grid gap-3">
      <GameSearchField value={search.query} onChange={search.setQuery} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-2.5">
        {automatic && search.showsFirst ? (
          <button
            type="button"
            aria-pressed={automatic.selected}
            onClick={automatic.onPick}
            className={cn(
              tile,
              "grid aspect-[3/4] place-content-center justify-items-center gap-1 p-2 text-center text-[11.5px] leading-tight text-text-muted",
              automatic.selected && tileOn,
            )}
          >
            <Sparkles size={20} className="text-accent" />
            <b className="text-[12.5px] text-text">{automatic.label}</b>
            <span>{automatic.text}</span>
            {automatic.selected ? <Picked /> : null}
          </button>
        ) : null}
        {search.games.map((game) => (
          <button
            key={game.key}
            type="button"
            title={game.name}
            aria-label={game.name}
            aria-pressed={game.key === selectedKey}
            onClick={() => onPick(game)}
            className={cn(tile, "aspect-[3/4]", game.key === selectedKey && tileOn)}
          >
            <GameCover
              src={coverOf({ ...game, gameName: game.name }, game.coverUrl)}
              alt=""
              className="h-full w-full object-cover"
            />
            {game.key === selectedKey ? <Picked /> : null}
          </button>
        ))}
      </div>
      {search.none ? (
        <p className="text-sm text-text-faint">{t("No game matches.")}</p>
      ) : null}
      <Pager
        page={search.page}
        pageCount={search.pageCount}
        setPage={search.setPage}
      />
    </div>
  );
}

/** The circle that shows the picture's part: drag moves it. */
function CropCircle({
  src,
  crop,
  onMove,
}: {
  src: string;
  crop: { x: number; y: number; zoom: number };
  onMove: (x: number, y: number) => void;
}) {
  const start = useRef<{ x: number; y: number; cx: number; cy: number } | null>(
    null,
  );
  const clamp = (value: number) => Math.min(100, Math.max(0, value));
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = start.current;
    if (!from) return;
    const scale = (100 / CIRCLE / crop.zoom) * 1.5;
    onMove(
      clamp(from.cx - (event.clientX - from.x) * scale),
      clamp(from.cy - (event.clientY - from.y) * scale),
    );
  };
  return (
    <div
      className="h-[180px] w-[180px] cursor-grab touch-none overflow-hidden rounded-full bg-surface-hover shadow-[0_0_0_3px_rgb(var(--pa)/0.85)] active:cursor-grabbing"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, y: event.clientY, cx: crop.x, cy: crop.y };
      }}
      onPointerMove={move}
      onPointerUp={() => (start.current = null)}
      onPointerCancel={() => (start.current = null)}
    >
      {src ? (
        <GameCover
          src={src}
          alt=""
          draggable={false}
          large
          className="pointer-events-none h-full w-full select-none object-cover"
          style={cropStyle(crop)}
        />
      ) : null}
    </div>
  );
}

/** One game's wide art; it is looked up once the tile comes into view. */
function BannerTile({
  game,
  selected,
  onPick,
}: {
  game: CardGame;
  selected: boolean;
  onPick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") return setSeen(true);
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);
  const { art, cover } = useWideArt(game, seen);
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={selected}
      onClick={onPick}
      className={cn(tile, "aspect-[16/7]", selected && tileOn)}
    >
      {art ? (
        <img src={art} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : cover ? (
        <GameCover
          src={cover}
          alt=""
          className="absolute -inset-[20%] h-[140%] w-[140%] max-w-none object-cover opacity-50 blur-[14px]"
        />
      ) : null}
      <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-b from-transparent to-black/75 px-2 pb-1 pt-3.5 text-left text-xs font-semibold text-white">
        {game.name}
      </span>
      {selected ? <Picked /> : null}
    </button>
  );
}

function BannerGrid({
  library,
  selectedKey,
  picture,
  wall,
  onPick,
}: {
  library: readonly CardGame[];
  selectedKey: string | null;
  picture: string;
  /** "Automatic": the wall of the player's covers, once drawn. */
  wall: string | null;
  onPick: (game: CardGame | null) => void;
}) {
  const search = useGameSearch(library, BANNER_PAGE, 1);
  return (
    <div className="grid gap-3">
      <GameSearchField value={search.query} onChange={search.setQuery} />
      <div className="grid grid-cols-3 gap-2.5">
        {search.showsFirst ? (
          <button
            type="button"
            aria-pressed={selectedKey === null}
            onClick={() => onPick(null)}
            className={cn(tile, "grid aspect-[16/7] place-content-center", selectedKey === null && tileOn)}
          >
            {wall ? (
              <img
                src={wall}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-30"
              />
            ) : picture ? (
              <GameCover
                src={picture}
                alt=""
                className="absolute -inset-[20%] h-[140%] w-[140%] max-w-none object-cover opacity-45 blur-[14px]"
              />
            ) : null}
            <span className="relative grid justify-items-center gap-0.5 text-[11.5px] text-text-muted">
              <Sparkles size={20} className="text-accent" />
              <b className="text-[12.5px] text-text">{t("Automatic")}</b>
              {t("A wall of your covers")}
            </span>
            {selectedKey === null ? <Picked /> : null}
          </button>
        ) : null}
        {search.games.map((game) => (
          <BannerTile
            key={game.key}
            game={game}
            selected={game.key === selectedKey}
            onPick={() => onPick(game)}
          />
        ))}
      </div>
      {search.none ? (
        <p className="text-sm text-text-faint">{t("No game matches.")}</p>
      ) : null}
      <Pager
        page={search.page}
        pageCount={search.pageCount}
        setPage={search.setPage}
      />
    </div>
  );
}

function Tab({
  selected,
  onSelect,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        "-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition",
        selected
          ? "border-accent text-text"
          : "border-transparent text-text-muted hover:text-text",
      )}
    >
      {children}
    </button>
  );
}

/** "Picture and banner": both picked from the player's own games. */
export function ProfileArtDialog({
  tab: firstTab,
  name,
  onClose,
}: {
  tab: "picture" | "banner";
  name: string;
  onClose: () => void;
}) {
  const saved = useAppStore((state) => state.playerProfile);
  const update = useAppStore((state) => state.updatePlayerProfile);
  const library = usePlayerCard((state) => state.card?.library) ?? [];
  const [tab, setTab] = useState(firstTab);
  const [draft, setDraft] = useState<PlayerProfile>(() => ({
    picture: saved.picture,
    banner: saved.banner,
  }));
  const art = useProfileArt(draft);
  const color = usePictureColor(art.picture);
  // The automatic banner (docs/profile-redesign-mockups.html).
  const wall = useCoverWall(useLibraryCovers());
  const pictureKey = draft.picture && art.pictureGame ? art.pictureGame.key : null;
  const crop = draft.picture ?? AUTOMATIC_CROP;

  return (
    <Modal
      size="wide"
      anchor="top"
      labelId="profile-art-title"
      title={t("Picture and banner")}
      icon={ImageIcon}
      onClose={onClose}
      bodyClassName="p-0 sm:p-0"
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto flex items-center gap-1.5 text-[12.5px] text-text-faint">
            <RefreshCw size={13} />
            {t("The same on all your PCs.")}
          </span>
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              update({ picture: draft.picture, banner: draft.banner });
              onClose();
            }}
          >
            {t("Save")}
          </Button>
        </div>
      }
    >
      <div style={pictureColorStyle(color)} className="profile-color">
        <div className="relative mx-5 mt-5 h-[150px] overflow-hidden rounded-xl bg-bg sm:mx-6">
          <ProfileBannerArt
            bannerGame={art.bannerGame}
            bannerY={art.bannerY}
            picture={art.picture}
            wall={wall}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-surface/40 to-surface/95" />
          <div className="absolute bottom-3.5 left-4 flex items-center gap-3.5">
            <span className="h-[76px] w-[76px] shrink-0 overflow-hidden rounded-full bg-surface-hover shadow-[0_0_0_3px_rgb(var(--color-surface)),0_0_0_5px_rgb(var(--pa)/0.85)]">
              {art.picture ? (
                <GameCover
                  src={art.picture}
                  alt=""
                  className="h-full w-full object-cover"
                  style={cropStyle(art.crop)}
                />
              ) : null}
            </span>
            <b className="truncate text-xl font-bold tracking-tight text-text">
              {name}
            </b>
          </div>
        </div>
        <div role="tablist" className="mt-3 flex gap-1 border-b border-border/60 px-5 sm:px-6">
          <Tab selected={tab === "picture"} onSelect={() => setTab("picture")}>
            {t("Picture")}
          </Tab>
          <Tab selected={tab === "banner"} onSelect={() => setTab("banner")}>
            {t("Banner")}
          </Tab>
        </div>
        {tab === "picture" ? (
          <div className="grid items-start gap-6 p-5 sm:grid-cols-[200px_minmax(0,1fr)] sm:p-6">
            <div className="grid justify-items-center gap-3 sm:sticky sm:top-0">
              <CropCircle
                src={art.picture}
                crop={crop}
                onMove={(x, y) =>
                  draft.picture &&
                  setDraft({ ...draft, picture: { ...draft.picture, x, y } })
                }
              />
              <label className="flex w-full items-center gap-2 text-text-muted">
                <ZoomOut size={15} />
                <input
                  type="range"
                  min={1}
                  max={ZOOM_MAX}
                  step={0.05}
                  value={crop.zoom}
                  disabled={!draft.picture}
                  aria-label={t("Zoom")}
                  onChange={(event) =>
                    draft.picture &&
                    setDraft({
                      ...draft,
                      picture: { ...draft.picture, zoom: Number(event.target.value) },
                    })
                  }
                  className="min-w-0 flex-1 accent-[rgb(var(--color-accent))]"
                />
                <ZoomIn size={15} />
              </label>
              <p className="text-center text-[12.5px] text-text-faint">
                {draft.picture
                  ? t("Drag the picture to move it.")
                  : t("Pick a game to move and zoom its cover.")}
              </p>
            </div>
            <CoverGrid
              library={library}
              selectedKey={pictureKey}
              onPick={(game) =>
                setDraft({
                  ...draft,
                  picture: { game: profileGameRef(game), x: 50, y: 30, zoom: 1 },
                })
              }
              automatic={{
                label: t("Automatic"),
                text: t("Your most played game"),
                selected: !draft.picture,
                onPick: () => setDraft({ ...draft, picture: undefined }),
              }}
            />
          </div>
        ) : (
          <div className="grid gap-4 p-5 sm:p-6">
            {draft.banner ? (
              <label className="flex items-center gap-3 text-sm text-text-muted">
                {t("Position")}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={draft.banner.y}
                  aria-label={t("Position")}
                  onChange={(event) =>
                    draft.banner &&
                    setDraft({
                      ...draft,
                      banner: { ...draft.banner, y: Number(event.target.value) },
                    })
                  }
                  className="min-w-0 flex-1 accent-[rgb(var(--color-accent))]"
                />
              </label>
            ) : null}
            <BannerGrid
              library={library}
              selectedKey={draft.banner && art.bannerGame ? art.bannerGame.key : null}
              picture={art.picture}
              wall={wall}
              onPick={(game) =>
                setDraft({
                  ...draft,
                  banner: game ? { game: profileGameRef(game), y: 40 } : undefined,
                })
              }
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
