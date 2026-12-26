import {
  emulatorSearchPlatform,
  emulatorSearchPlatforms,
  stripEmulatorTags,
  type Game,
  type GameSource,
} from "@playcounter/shared";
import { adapterFor } from "@playcounter/core/emulators/registry";
import { splitContentExtension } from "@playcounter/core/emulators/retroarchSystems";
import clsx from "clsx";
import { cn } from "../../cn";
import {
  ChevronDown,
  ChevronUp,
  Gamepad2,
  Search,
  Send,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useIsOffline } from "../../../store";
import { searchEmulatorGames } from "../../../tracker";
import { Button, IconButton, Input } from "../../primitives";
import { Trans } from "react-i18next";
import { getT } from "../../../i18n";
import { EmulatorPlatformSelect } from "./EmulatorPlatformSelect";

const t = getT("emulators");

type SearchState = "idle" | "loading" | "done" | "error";

function useEmulatorGameSearch(emulatorId: string) {
  const [state, setState] = useState<SearchState>("idle");
  const [results, setResults] = useState<Game[]>([]);
  const [lastQuery, setLastQuery] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async (rawQuery: string, platform: string) => {
      const value = rawQuery.trim();
      if (!value) return;
      const id = ++requestId.current;
      setState("loading");
      setLastQuery(value);
      setMessage("");
      try {
        const games = await searchEmulatorGames(
          emulatorId,
          value,
          platform || undefined,
        );
        if (!mounted.current || id !== requestId.current) return;
        setResults(games);
        setState("done");
      } catch (error) {
        if (!mounted.current || id !== requestId.current) return;
        setResults([]);
        setMessage(error instanceof Error ? error.message : String(error));
        setState("error");
      }
    },
    [emulatorId],
  );

  const reset = useCallback(() => {
    requestId.current += 1;
    setState("idle");
    setResults([]);
    setLastQuery("");
    setMessage("");
  }, []);

  return { state, results, lastQuery, message, run, reset };
}

export function EmulatorGamePicker({
  emulatorId,
  platformLabel,
  contentDisplay,
  initialQuery,
  initialPlatform,
  suggested,
  currentGame,
  variant,
  busy,
  onSelect,
  onSelectAndShare,
  onSelectCustom,
}: {
  emulatorId: string;
  platformLabel: string;
  contentDisplay: string;
  initialQuery: string;
  initialPlatform?: string;
  suggested?: Game[];
  currentGame?: { id: number; source?: GameSource; name: string };
  variant: "card" | "dialog";
  busy: boolean;
  onSelect: (game: Game) => void;
  onSelectAndShare?: (game: Game) => void;
  onSelectCustom: (name: string) => void;
}) {
  const isOffline = useIsOffline();
  const adapter = adapterFor(emulatorId);
  // A hint can already be a title. The display fallback can be a file name.
  // Only clean the initial value so players can search for any spelling.
  const [query, setQuery] = useState(() => {
    let name = initialQuery.trim();
    if (
      adapter?.id === "retroarch" ||
      adapter?.launch?.isValidContentFile(name)
    ) {
      // The core also knows compound extensions such as .nds.zst and .iso.gz.
      const { stem, known } = splitContentExtension(name);
      if (known) name = stem;
      else if (adapter.id !== "retroarch") name = name.replace(/\.[^.]+$/, "");
    }
    return stripEmulatorTags(name) || name;
  });
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const customId = useId();
  const search = useEmulatorGameSearch(emulatorId);
  const [chosenPlatform, setChosenPlatform] = useState<string>();
  const detected =
    initialPlatform && emulatorSearchPlatform(emulatorId, initialPlatform)
      ? initialPlatform
      : "";
  const platform = chosenPlatform ?? detected;
  const multiple = Object.keys(emulatorSearchPlatforms(emulatorId)).length > 0;
  const searchLabel = multiple
    ? emulatorSearchPlatform(emulatorId, platform)?.label
    : platformLabel;
  const showSuggested =
    platform === detected &&
    search.state === "idle" &&
    Boolean(suggested?.length);
  const changePlatform = (next: string) => {
    if (platform === next) return;
    setChosenPlatform(next);
    // Never submit an unsent local playlist label or a draft on filter changes.
    if (search.lastQuery && search.lastQuery === query.trim()) {
      void search.run(query, next);
    } else search.reset();
  };
  const broaden = platform && (
    <Button
      variant="secondary"
      className="mt-3 mr-2"
      disabled={busy || isOffline}
      onClick={() => {
        setChosenPlatform("");
        setQuery(search.lastQuery);
        void search.run(search.lastQuery, "");
      }}
    >
      {t("Search all platforms")}
    </Button>
  );

  const select = (game: Game) => {
    if (
      busy ||
      (currentGame &&
        currentGame.id === game.id &&
        currentGame.source === game.source)
    ) {
      return;
    }
    onSelect(game);
  };

  const selectAndShare = onSelectAndShare
    ? (game: Game) => {
        if (
          busy ||
          (currentGame &&
            currentGame.id === game.id &&
            currentGame.source === game.source)
        ) {
          return;
        }
        onSelectAndShare(game);
      }
    : undefined;

  const openCustomWith = (value = "") => {
    setCustomName(value);
    setCustomOpen(true);
  };

  return (
    <div className={clsx("relative grid gap-5", busy && "opacity-70")}>
      <section>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!isOffline && !busy) void search.run(query, platform);
          }}
        >
          <div className="relative min-w-0 flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-faint"
            />
            <Input
              data-autofocus={variant === "dialog" ? "true" : undefined}
              value={query}
              disabled={isOffline || busy}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                multiple
                  ? t("Search games by title or IGDB ID")
                  : t("Search {{platformLabel}} games by title or IGDB ID", {
                      platformLabel,
                    })
              }
              className="w-full px-9"
            />
            {query && !isOffline && !busy ? (
              <IconButton
                icon={X}
                aria-label={t("Clear search")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 border-transparent"
                onClick={() => {
                  setQuery("");
                  search.reset();
                }}
              />
            ) : null}
          </div>
          <EmulatorPlatformSelect
            emulatorId={emulatorId}
            value={platform}
            disabled={isOffline || busy}
            onChange={changePlatform}
          />
          <Button
            type="submit"
            icon={Search}
            loading={search.state === "loading"}
            disabled={!query.trim() || isOffline || busy}
          >
            {t("Search")}
          </Button>
        </form>
        <p className="mt-2 text-xs text-text-faint">
          {!searchLabel
            ? t("Searches the IGDB game database.")
            : t(
                "Searches the IGDB game database for {{platformLabel}} games. Up to 50 results.",
                { platformLabel: searchLabel },
              )}
        </p>
      </section>

      {showSuggested && suggested && (
        <section>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-faint">
            {t("Best guesses from the database")}
          </div>
          <GameGrid
            games={suggested}
            contentDisplay={contentDisplay}
            platformLabel={multiple ? undefined : platformLabel}
            currentGame={currentGame}
            busy={busy}
            onSelect={select}
            onSelectAndShare={selectAndShare}
          />
        </section>
      )}

      <div role="status" aria-live="polite" className="empty:hidden">
        {isOffline ? (
          <StatePanel tone="warning">
            {t(
              "Search needs an internet connection. You can still add the game by name.",
            )}
          </StatePanel>
        ) : search.state === "loading" ? (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-busy>
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className="h-24 animate-pulse rounded-xl border border-border bg-surface-hover"
              />
            ))}
            <span className="sr-only">{t("Searching…")}</span>
          </div>
        ) : search.state === "error" ? (
          <StatePanel tone="danger">
            <div>
              {t("Game search failed: {{message}}", {
                message: search.message,
              })}
            </div>
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => void search.run(search.lastQuery, platform)}
            >
              {t("Try again")}
            </Button>
            {broaden}
          </StatePanel>
        ) : search.state === "done" && search.results.length === 0 ? (
          <StatePanel>
            <div className="font-medium text-text">
              {!searchLabel
                ? t("No game found for “{{lastQuery}}”.", {
                    lastQuery: search.lastQuery,
                  })
                : t("No {{platformLabel}} game found for “{{lastQuery}}”.", {
                    platformLabel: searchLabel,
                    lastQuery: search.lastQuery,
                  })}
            </div>
            <div className="mt-1">
              {t(
                "Check the spelling, try the English name, or add it as a custom game.",
              )}
            </div>
            {broaden}
            <Button
              className="mt-3"
              variant="secondary"
              onClick={() => openCustomWith(search.lastQuery)}
            >
              {t("Add “{{lastQuery}}” as custom game", {
                lastQuery: search.lastQuery,
              })}
            </Button>
          </StatePanel>
        ) : search.state === "done" ? (
          <section>
            <div className="mb-2 text-xs text-text-muted">
              {t("{{count}} results for “{{query}}”", {
                count: search.results.length,
                query: search.lastQuery,
              })}
            </div>
            <GameGrid
              games={search.results}
              contentDisplay={contentDisplay}
              platformLabel={searchLabel}
              currentGame={currentGame}
              busy={busy}
              onSelect={select}
              onSelectAndShare={selectAndShare}
            />
          </section>
        ) : showSuggested ? null : (
          <StatePanel>
            <Trans
              t={t}
              i18nKey="Search for the game inside <strong>{{content}}</strong>."
              values={{ content: contentDisplay }}
              components={{ strong: <strong /> }}
            />
          </StatePanel>
        )}
      </div>

      <section className="border-t border-border pt-4">
        <button
          type="button"
          aria-expanded={customOpen}
          aria-controls={customId}
          className="flex items-center gap-2 text-sm font-medium text-text-muted transition hover:text-text"
          onClick={() => setCustomOpen((open) => !open)}
        >
          {customOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {t("Not in the database? Add it by name")}
        </button>
        {customOpen ? (
          <form
            id={customId}
            className="mt-3 rounded-xl border border-border bg-bg/60 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              const value = customName.trim();
              if (value && !busy) onSelectCustom(value);
            }}
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={customName}
                maxLength={120}
                disabled={busy}
                onChange={(event) => setCustomName(event.target.value)}
                placeholder={t("e.g. Chrono Trigger (fan translation)")}
                className="min-w-0 flex-1"
              />
              <Button
                type="submit"
                variant="secondary"
                disabled={!customName.trim() || busy}
              >
                {t("Add custom game")}
              </Button>
            </div>
            <p className="mt-2 text-xs text-text-faint">
              {t("Stays on this PC only.")}
            </p>
          </form>
        ) : null}
      </section>
    </div>
  );
}

function GameGrid({
  games,
  contentDisplay,
  platformLabel,
  currentGame,
  busy,
  onSelect,
  onSelectAndShare,
}: {
  games: Game[];
  contentDisplay: string;
  /** For a game that does not say its own. */
  platformLabel?: string;
  currentGame?: { id: number; source?: GameSource };
  busy: boolean;
  onSelect: (game: Game) => void;
  onSelectAndShare?: (game: Game) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {games.map((game) => {
        const current =
          currentGame?.id === game.id && currentGame.source === game.source;
        const canShareCandidate = Boolean(
          onSelectAndShare && game.id > 0 && game.source !== "custom",
        );
        const platformsLabel = game.platforms?.length
          ? game.platforms.slice(0, 3).join(", ")
          : platformLabel;
        const platformsTitle = game.platforms?.length
          ? game.platforms.join(", ")
          : undefined;
        // Two games of one name differ only in these.
        const details = [game.releaseYear, platformsLabel]
          .filter(Boolean)
          .join(" · ");
        const name = details ? `${game.name} (${details})` : game.name;
        const content = (
          <div className="flex min-w-0 items-center gap-3 p-3">
            {game.coverUrl ? (
              <img
                src={game.coverUrl}
                alt=""
                className="h-16 w-12 shrink-0 rounded-md bg-surface-hover object-cover"
              />
            ) : (
              <span className="grid h-16 w-12 shrink-0 place-items-center rounded-md bg-surface-hover text-text-faint">
                <Gamepad2 size={20} />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span
                className="block truncate font-medium text-text"
                title={game.name}
              >
                {game.name}
              </span>
              <span
                className="mt-1 block truncate text-xs text-text-faint"
                title={platformsTitle}
              >
                {details}
              </span>
              <span className="mt-2 block text-xs font-medium text-accent-ink">
                {current
                  ? t("Currently linked")
                  : canShareCandidate
                    ? t("From the database")
                    : t("Select this game")}
              </span>
            </span>
          </div>
        );
        const className = clsx(
          "min-w-0 overflow-hidden rounded-xl border text-left transition",
          current
            ? "border-border bg-surface-hover/60 opacity-75"
            : "border-border bg-bg",
        );
        return current ? (
          <div key={`${game.source}:${game.id}`} className={className}>
            {content}
          </div>
        ) : canShareCandidate && onSelectAndShare ? (
          <div key={`${game.source}:${game.id}`} className={className}>
            {content}
            <div className="border-t border-border bg-surface/40 p-2">
              <Button
                variant="primary"
                icon={Send}
                disabled={busy}
                aria-label={t(
                  "Add {{contentDisplay}} as {{name}} and share the match",
                  { contentDisplay, name },
                )}
                className="w-full min-w-0 px-2 text-xs font-semibold"
                onClick={() => onSelectAndShare(game)}
              >
                {t("Add & Share")}
              </Button>
            </div>
          </div>
        ) : (
          <button
            key={`${game.source}:${game.id}`}
            type="button"
            disabled={busy}
            aria-label={t("Track {{contentDisplay}} as {{name}}", {
              contentDisplay,
              name,
            })}
            className={cn(
              className,
              "hover:border-accent/50 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
            )}
            onClick={() => onSelect(game)}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}

function StatePanel({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "warning" | "danger";
  children: React.ReactNode;
}) {
  return (
    <div
      className={clsx(
        "rounded-xl border border-dashed p-5 text-sm",
        tone === "warning"
          ? "border-warning-border bg-warning-tint text-warning"
          : tone === "danger"
            ? "border-danger-border bg-danger-tint text-danger"
            : "border-border bg-bg/60 text-text-muted",
      )}
    >
      {children}
    </div>
  );
}
