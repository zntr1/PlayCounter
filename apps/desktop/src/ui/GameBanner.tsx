import clsx from "clsx";
import type { GameDetails } from "@playcounter/shared";
import {
  Download,
  Expand,
  History,
  Info,
  Loader2,
  MoreHorizontal,
  Pin,
  PinOff,
  Play,
  Shrink,
  Sparkles,
  Star,
  EyeOff,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ArtImage } from "./ArtImage";
import { artSrcSet } from "./artSrcSet";
import { useGameDetails } from "../gameDetails";
import {
  markCoverUnavailable,
  useCoverUrl,
  usePickedBanner,
} from "../pickedCovers";
import { useAppStore } from "../store";
import { GameCover } from "./GameCover";
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  IconButton,
  useAnchoredMenu,
} from "./primitives";
import { SoftLight } from "./SoftLight";
import { useGameJournal } from "./useGameJournal";
import { openGameDetails } from "./openGameDetails";
import { useHeroLauncher } from "./views/games/useHeroLauncher";
import type { GameSummary } from "./views/MyGamesView";
import { getT } from "../i18n";
import { igdbTerm } from "../igdbTerms";

const t = getT("myGames");

/* One banner for the library, shelves, and other views. The compact variant
   keeps the same artwork, actions, and fallback behavior in less space. */

/** The banner is a fixed height, so a long summary is the part of the column
 *  that gives way. It shows as many whole lines as fit and ends the last one
 *  with "…", never half a line. An invisible copy of the full text sizes the
 *  box (so it can grow back when there is room again); the visible copy on
 *  top is clamped to the lines that box holds. */
function BannerSummary({ text }: { text: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState(0);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(box).lineHeight);
      if (!lineHeight) return;
      setLines(Math.floor(box.clientHeight / lineHeight + 0.01));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={boxRef}
      className="relative mt-4 max-h-[7.5rem] min-h-0 max-w-[500px] overflow-hidden text-[15px] leading-[1.5]"
    >
      <p aria-hidden lang="en" className="invisible">
        {text}
      </p>
      {lines > 0 ? (
        <p
          lang="en"
          className="absolute inset-x-0 top-0 overflow-hidden text-text/85"
          style={{
            display: "-webkit-box",
            WebkitBoxOrient: "vertical",
            WebkitLineClamp: lines,
          }}
        >
          {text}
        </p>
      ) : null}
    </div>
  );
}

/** Wide art for a game, best source first: hand-picked, SteamGridDB hero,
 *  IGDB artwork, IGDB screenshot. The banner and the details dialog share
 *  this so a game looks the same in both. `undefined` means "use the cover". */
export function heroArtwork(
  pickedArt: string | undefined,
  details: GameDetails | null,
) {
  return (
    pickedArt ??
    details?.heroUrls?.[0] ??
    details?.artworkUrls?.[0] ??
    details?.screenshotUrls?.[0]
  );
}

type GameBannerProps = {
  game: GameSummary;
  pinned: boolean;
  variant?: "full" | "compact";
  shelfName?: string;
  onArtworkChange: (artwork: string | null) => void;
  launchKey: string;
  launchBlocked: boolean;
  onAcquireLaunch: (key: string) => boolean;
  onReleaseLaunch: (key: string) => void;
  onPin: () => void;
  onUnpin: () => void;
  onHide: () => void;
  /** Switch between the compact card and the full details. Only banners
   *  outside My Games offer this; the library banner is always full. */
  onToggleDetails?: () => void;
};

export function GameBanner({
  game,
  pinned,
  variant = "full",
  shelfName,
  onArtworkChange,
  launchKey,
  launchBlocked,
  onAcquireLaunch,
  onReleaseLaunch,
  onPin,
  onUnpin,
  onHide,
  onToggleDetails,
}: GameBannerProps) {
  const compact = variant === "compact";
  const menu = useAnchoredMenu();
  const details = useGameDetails(game.igdbId);
  const journal = useGameJournal({ ...game, gameName: game.name });
  const setActiveView = useAppStore((state) => state.setActiveView);
  const setHistoryQuery = useAppStore((state) => state.setHistoryQuery);
  const setHistoryGameKey = useAppStore((state) => state.setHistoryGameKey);
  const launcher = useHeroLauncher(game, {
    launchKey,
    launchBlocked,
    onAcquireLaunch,
    onReleaseLaunch,
  });

  const ready = details.status === "ready" ? details.details : null;
  const pickedArt = usePickedBanner(game);
  const artwork = heroArtwork(pickedArt, ready);
  const coverUrl = useCoverUrl({ ...game, gameName: game.name }, game.coverUrl);
  const facts = ready
    ? [
        ready.releaseYear?.toString() ??
          (ready.releaseDate ? ready.releaseDate.slice(0, 4) : null),
        ready.genres.length > 0
          ? ready.genres.slice(0, 3).map(igdbTerm).join(" · ")
          : null,
      ].filter((part): part is string => Boolean(part))
    : [];
  // One image continues through the title bar, card, and surrounding backdrop.
  const backdropArt = artwork ?? (coverUrl || null);
  useEffect(() => {
    onArtworkChange(backdropArt);
    return () => onArtworkChange(null);
  }, [onArtworkChange, backdropArt]);
  const played = game.hasLastPlayedEvidence || game.sessionCount > 0;
  const eyebrow = shelfName
    ? `${shelfName} · ${pinned ? t("Shelf banner") : t("Library banner")}`
    : pinned
      ? t("Featured")
      : played
        ? t("Last played")
        : t("Newest");
  const playLabel =
    launcher.launchVia === "direct" && played
      ? t("Continue Playing")
      : launcher.launchLabel;

  function showHistory() {
    menu.close();
    // The game shows as a chip in the search box, so no search text.
    setHistoryQuery("");
    setHistoryGameKey(game.historyGameKey, game.name);
    setActiveView("history");
  }

  const bannerCard = (
    <section
      aria-label={`${eyebrow}: ${game.name}`}
      data-tour={compact ? undefined : "library-hero"}
      data-banner-variant={variant}
      className="library-hero relative isolate h-[var(--banner-height)] overflow-hidden rounded-2xl border border-border/60 bg-surface shadow-raised"
    >
      <div aria-hidden className="absolute inset-0">
        {/* The blurred cover: the art's placeholder while it loads (the art
            fades in over it), and the backdrop of a game without art. */}
        {coverUrl ? (
          <SoftLight
            key={coverUrl}
            src={coverUrl}
            blur={64}
            colors="saturate(1.5)"
            onError={() => markCoverUnavailable(coverUrl)}
            style={{
              top: "calc(var(--hero-lead, 0px) * -1)",
              height:
                "calc(var(--banner-height) + var(--hero-lead, 0px) + var(--art-tail))",
            }}
            className="library-banner-art hero-backdrop soft-light absolute scale-125"
          />
        ) : null}
        {artwork ? (
          <ArtImage
            key={artwork}
            src={artwork}
            srcSet={artSrcSet(artwork)}
            sizes="100vw"
            decoding="async"
            fetchPriority="high"
            onError={() => markCoverUnavailable(artwork)}
            style={{
              top: "calc(var(--hero-lead, 0px) * -1)",
              height:
                "calc(var(--banner-height) + var(--hero-lead, 0px) + var(--art-tail))",
            }}
            className="library-banner-art library-hero-art absolute object-cover object-[72%_0%]"
          />
        ) : null}
        <div className="library-hero-shade absolute inset-0" />
      </div>

      <div
        className={clsx(
          "relative grid h-full gap-6",
          compact ? "px-6 py-5" : "px-9 py-8",
          !compact &&
            !artwork &&
            coverUrl &&
            "sm:grid-cols-[minmax(0,1fr)_170px]",
        )}
      >
        <div
          className={clsx(
            "flex min-h-0 min-w-0 flex-col justify-center",
            compact ? "max-w-[760px]" : "max-w-[560px]",
          )}
        >
          <div
            className={clsx(
              "flex shrink-0 items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-accent-ink",
              compact ? "mb-2" : "mb-3",
            )}
          >
            {pinned ? <Pin size={13} /> : <Sparkles size={13} />}
            <span className="min-w-0 truncate">
              {!shelfName && pinned ? t("Pinned game") : eyebrow}
            </span>
            {!compact && journal.favorite ? (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <Star size={11} fill="currentColor" />
                {t("Favorite")}
              </span>
            ) : null}
          </div>
          <h2
            className={clsx(
              "library-hero-title shrink-0 break-words font-serif font-bold tracking-tight text-text drop-shadow-md",
              compact
                ? "line-clamp-2 text-[28px] leading-tight"
                : "text-balance text-[44px] leading-[1.05]",
            )}
            title={compact ? game.name : undefined}
          >
            {game.name}
          </h2>
          {!compact && facts.length > 0 ? (
            <p className="mt-3 shrink-0 text-[11px] font-semibold uppercase tracking-[0.22em] text-text-muted">
              {facts.join("   •   ")}
            </p>
          ) : null}
          {!compact && ready?.summary ? (
            <BannerSummary text={ready.summary} />
          ) : null}
          <div
            className={clsx(
              "flex shrink-0 flex-wrap items-center gap-3",
              compact ? "mt-4" : "mt-6",
            )}
          >
            {launcher.canLaunch ? (
              <Button
                variant="primary"
                icon={launcher.launching ? Loader2 : Play}
                disabled={
                  launcher.launching ||
                  (launcher.hasActiveSession && !launcher.canReturnToGame)
                }
                title={
                  launcher.canReturnToGame
                    ? t("Return to game")
                    : launcher.hasActiveSession
                      ? t("Already running")
                      : launcher.launching
                        ? t("Starting…")
                        : playLabel
                }
                aria-label={
                  launcher.canReturnToGame
                    ? `${t("Return to game")}: ${game.name}`
                    : `${playLabel}: ${game.name}`
                }
                onClick={() =>
                  void (launcher.canReturnToGame
                    ? launcher.returnToGame()
                    : launcher.launch())
                }
                className={clsx(
                  "library-hero-play rounded-lg font-semibold shadow-[0_8px_24px_rgb(var(--color-accent)/0.35)]",
                  compact ? "h-9 px-4 text-sm" : "h-12 px-6 text-[15px]",
                )}
              >
                {launcher.canReturnToGame
                  ? t("Return to game")
                  : launcher.hasActiveSession
                    ? t("Running")
                    : launcher.launching
                      ? t("Starting…")
                      : playLabel}
              </Button>
            ) : launcher.canInstall ? (
              <Button
                variant="primary"
                icon={Download}
                aria-label={t("Install {{name}} in Steam", { name: game.name })}
                onClick={() => void launcher.install()}
                className={clsx(
                  "library-hero-play rounded-lg font-semibold shadow-[0_8px_24px_rgb(var(--color-accent)/0.35)]",
                  compact ? "h-9 px-4 text-sm" : "h-12 px-6 text-[15px]",
                )}
              >
                {t("Install in Steam")}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              icon={Info}
              // My Games opens it with the card's dialogs, so it has every
              // action the card's Details has.
              onClick={() => openGameDetails(game)}
              className={clsx(
                "rounded-lg border-2 border-text/25 bg-bg/40 font-normal backdrop-blur hover:border-text/50 hover:bg-bg/60",
                compact ? "h-9 px-4 text-sm" : "h-12 px-5 text-[15px]",
              )}
            >
              {t("More Info")}
            </Button>
            <IconButton
              ref={menu.anchorRef}
              aria-label={t("More banner options")}
              aria-haspopup="menu"
              aria-expanded={menu.open}
              title={t("More")}
              icon={MoreHorizontal}
              onClick={menu.toggle}
              className={clsx(
                "rounded-lg border-2 border-text/25 bg-bg/40 backdrop-blur hover:border-text/50 hover:bg-bg/60",
                compact ? "h-9 w-9" : "h-12 w-12",
              )}
            />
          </div>
        </div>
        {!compact && !artwork && coverUrl ? (
          <div className="hidden items-center justify-end sm:flex">
            <GameCover
              src={coverUrl}
              alt=""
              highRes
              large
              loading="eager"
              className="aspect-[3/4] w-[170px] rounded-xl object-cover shadow-card-hover ring-1 ring-white/10"
            />
          </div>
        ) : null}
      </div>

      <ContextMenu
        open={menu.open}
        position={menu.position}
        onClose={menu.close}
        anchorRef={menu.anchorRef}
      >
        {pinned ? (
          <ContextMenuItem
            icon={PinOff}
            onClick={() => {
              menu.close();
              onUnpin();
            }}
          >
            {shelfName
              ? t("Use library banner")
              : t("Show last played game instead")}
          </ContextMenuItem>
        ) : (
          <ContextMenuItem
            icon={Pin}
            onClick={() => {
              menu.close();
              onPin();
            }}
          >
            {shelfName
              ? t("Keep this game for this shelf")
              : t("Keep this game in the banner")}
          </ContextMenuItem>
        )}
        <ContextMenuItem
          icon={History}
          disabled={game.sessionCount === 0}
          onClick={showHistory}
        >
          {t("Show history")}
        </ContextMenuItem>
        {onToggleDetails ? (
          <ContextMenuItem
            icon={compact ? Expand : Shrink}
            onClick={() => {
              menu.close();
              onToggleDetails();
            }}
          >
            {compact ? t("Show more banner details") : t("Hide banner details")}
          </ContextMenuItem>
        ) : null}
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={EyeOff}
          onClick={() => {
            menu.close();
            onHide();
          }}
        >
          {t("Hide banner")}
        </ContextMenuItem>
      </ContextMenu>
    </section>
  );

  return (
    <div className="library-banner relative mb-6" data-banner-layout={variant}>
      {backdropArt ? (
        <div
          aria-hidden="true"
          className="library-banner-continuation pointer-events-none absolute -z-10"
        >
          {/* A blurred copy carries the colors on down the tail. */}
          <SoftLight
            key={`soft:${backdropArt}`}
            src={backdropArt}
            blur={64}
            colors="saturate(1.3)"
            className="library-banner-soft soft-light absolute inset-0 h-full w-full scale-110"
          />
          <ArtImage
            key={backdropArt}
            src={backdropArt}
            srcSet={artSrcSet(backdropArt)}
            data-no-shimmer
            sizes="100vw"
            decoding="async"
            onError={() => markCoverUnavailable(backdropArt)}
            style={{
              top: "calc(var(--hero-lead, 0px) * -1)",
              height:
                "calc(var(--banner-height) + var(--hero-lead, 0px) + var(--art-tail))",
            }}
            className="library-banner-sharp absolute inset-x-0 w-full object-cover object-[72%_0%]"
          />
        </div>
      ) : null}
      {bannerCard}
    </div>
  );
}
