import type { Game, IdentifierFlagReason } from "@playcounter/shared";
import {
  AlertTriangle,
  AppWindow,
  Ban,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Gamepad2,
  PenLine,
  Search,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatLocalizedSearchPlatforms } from "../../../igdbTerms";
import { useGameDetails } from "../../../gameDetails";
import { useAppStore, type Toast } from "../../../store";
import {
  dismissAmbiguousMatch,
  linkServerKnownFiles,
  localDatabaseGame,
  markCommunitySuggestionRejected,
  reportNegativeMatch,
  selectAmbiguousCommunitySuggestion,
  selectAmbiguousCustomGame,
  selectAmbiguousMatch,
  sendSharedFileGame,
  type LocalProcessIgnoreOutcome,
  type NegativeReportOutcome,
} from "../../../tracker";
import { sentForReviewDetail } from "../../sharedFileReview";
import { Panel, SourceBadge } from "../../components";
import { GameCover } from "../../GameCover";
import { Button, Input } from "../../primitives";
import { CommunitySuggestionForm } from "../CommunitySuggestionForm";
import { formatClock } from "../ActiveGameHero";
import { sortMatchCandidates } from "../matchCheckModel";
import { ambiguousMatchCopy, formatAgo } from "./ambiguousMatchCopy";
import { useCommunityGameCorrection } from "../../useCommunityGameCorrection";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import { gameFolderName } from "@playcounter/core/library/genericExeLinks";
import { notifyFolderIgnored } from "../folderIgnoredToast";
import { ignoreAppAsSoftware, SoftwareDialog } from "../../SoftwareDialog";
import { ReportWrongMatchDialog } from "../../ReportWrongMatchDialog";
import { exeProductName, useExeDetails } from "../../exeDetails";
import { TourSampleSearch } from "../../tour/TourSampleSearch";
import { appLocale, getT } from "../../../i18n";

const t = getT("nowPlaying");

/** What the player chose on a guide's sample card. */
export type AmbiguousSampleChoice =
  | { kind: "game" | "custom"; name: string }
  | { kind: "software" | "ignored" | "reported" };

/* One executable PlayCounter would not match on its own ─────────────────────
   Header asks the question, body offers the database's candidates as cover
   tiles, footer holds every other way out. Same skeleton as the emulator
   picker card so the two "tell me what this is" moments look alike. */

export function AmbiguousMatchCard({
  exeName,
  exePath,
  candidates,
  hiddenCandidateCount = 0,
  elapsedSeconds,
  ended,
  flagReason,
  sample,
}: {
  exeName: string;
  exePath: string | null;
  candidates: Game[];
  /** Database games past the first ones shown; the user searches for them. */
  hiddenCandidateCount?: number;
  elapsedSeconds: number;
  ended: boolean;
  flagReason?: IdentifierFlagReason;
  /** A guide's sample card: every way out is only reported here, the search
   *  shows bundled results, and nothing reaches the tracker. */
  sample?: { onChoice: (choice: AmbiguousSampleChoice) => void };
}) {
  const addToast = useAppStore((state) => state.addToast);
  const trackTools = useAppStore((state) => state.settings.trackTools === true);
  const [softwareOpen, setSoftwareOpen] = useState(false);
  const [notAGameOpen, setNotAGameOpen] = useState(false);
  const exeDetails = useExeDetails(softwareOpen ? exePath : null);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const [customEntryOpen, setCustomEntryOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [candidatesExpanded, setCandidatesExpanded] = useState(false);
  const correction = useCommunityGameCorrection({
    exeName,
    context: { origin: "ambiguous_picker" },
    onKnownGame: (game) => {
      selectAmbiguousMatch(exeName, game);
      closeSuggestion();
      addToast({
        tone: "success",
        title: t("Already in IGDB"),
        detail: t(
          "{{name}} is a known IGDB match for {{exeName}} and was applied directly.",
          { name: game.name, exeName },
        ),
      });
    },
    onRejected: (id, reviewNote, { selection }) => {
      selectAmbiguousCommunitySuggestion(
        exeName,
        selection.name,
        selection.coverUrl,
        id,
        false,
        selection.igdbId,
      );
      markCommunitySuggestionRejected(exeName, reviewNote);
      closeSuggestion();
      addToast({
        tone: "info",
        title: t("Suggestion already reviewed"),
        detail: reviewNote ?? t("This suggestion was not accepted."),
      });
    },
    onSuggested: (id, verified, { selection }) => {
      selectAmbiguousCommunitySuggestion(
        exeName,
        selection.name,
        selection.coverUrl,
        id,
        verified,
        selection.igdbId,
      );
      closeSuggestion();
      addToast({
        tone: "success",
        title: t("Game added and shared"),
        detail: t(
          "{{exeName}} is now tracked as a custom game while approval is pending.",
          { exeName },
        ),
      });
    },
  });
  const isOffline = correction.isOffline && !sample;
  // Known software on this file name leads; with Track software off, only
  // the games are offered.
  const software = trackTools
    ? candidates.find((candidate) => candidate.kind === "tool")
    : undefined;
  const games = candidates.filter((candidate) => candidate.kind !== "tool");
  const orderedCandidates = [
    ...(software ? [software] : []),
    ...sortMatchCandidates(games),
  ];
  // The community verified this executable name as non-game software, so the
  // card leads with "not a game" and keeps the database matches folded away.
  const reportedNotAGame = flagReason === "not_a_game";
  const showCandidates =
    orderedCandidates.length > 0 && (!reportedNotAGame || candidatesExpanded);
  // Game.exe and co.: linked to this folder; a database pick goes to review
  // from it.
  const genericName = isGenericExeName(exeName);
  const folder =
    genericName && exePath ? exePath.replace(/[\\/][^\\/]*$/, "") : null;
  const copy = ambiguousMatchCopy({
    candidateCount: games.length + hiddenCandidateCount,
    candidateName: games[0]?.name,
    flagReason,
    genericName,
    softwareName: software?.name,
  });
  const HeaderIcon = reportedNotAGame ? AlertTriangle : CircleHelp;

  function closeSuggestion() {
    setSuggestionOpen(false);
    correction.reset();
  }

  function openSearch() {
    // Game.exe says nothing; its folder is the best search term.
    const folderName = folder ? gameFolderName(folder) : undefined;
    if (folderName) correction.setSearch(folderName);
    setSuggestionOpen(true);
  }

  async function addSearchedGameToFolder() {
    const selection = correction.selection;
    if (!selection?.coverUrl) return;
    const game = localDatabaseGame(exeName, exePath, {
      ...selection,
      coverUrl: selection.coverUrl,
    });
    selectAmbiguousMatch(exeName, game);
    void linkServerKnownFiles(game);
    closeSuggestion();
    const sent = await sendSharedFileGame(exeName, game, {
      origin: "ambiguous_picker",
    });
    addToast({
      tone: "success",
      title: t("Match selected"),
      detail: sent
        ? sentForReviewDetail(exeName, game.name)
        : t("{{exeName}} in this folder will be tracked as {{name}}.", {
            exeName,
            name: game.name,
          }),
    });
  }

  function submitCustomGame() {
    const name = customName.trim();
    if (!name) return;
    if (sample) return sample.onChoice({ kind: "custom", name });
    selectAmbiguousCustomGame(exeName, name);
    addToast({
      tone: "success",
      title: t("Custom game added"),
      detail: t("{{exeName}} will be tracked as {{name}}.", { exeName, name }),
    });
  }

  async function handleNegativeReport() {
    if (sample) return sample.onChoice({ kind: "reported" });
    const outcome = await reportNegativeMatch(exeName, [exePath]);
    notifyNegativeReportOutcome(exeName, outcome, addToast);
  }

  async function handleDismiss() {
    if (sample) return sample.onChoice({ kind: "ignored" });
    const outcome = await dismissAmbiguousMatch(exeName);
    notifyDismissOutcome(exeName, outcome, addToast);
  }

  return (
    <Panel className="overflow-hidden rounded-xl border-l-[3px] border-l-warning">
      <div className="flex items-start gap-4 p-5">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-warning-border bg-warning-tint text-warning">
          <HeaderIcon size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-warning">
            {copy.eyebrow}
          </div>
          <h2 className="mt-1 break-words text-xl font-semibold text-text">
            <Headline template={copy.headline} exeName={exeName} />
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-text-muted">
            {copy.description}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span
              title={exePath ?? exeName}
              className="truncate rounded-md border border-border/60 bg-surface-hover/50 px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide text-text-muted"
            >
              {exeName}
            </span>
            {folder ? (
              <span
                title={folder}
                className="min-w-0 max-w-full truncate font-mono text-[11px] text-text-faint"
              >
                {folder}
              </span>
            ) : null}
            {ended ? (
              <span
                title={t(
                  "This time is not saved yet. Choosing a game assigns it.",
                )}
                className="rounded-md border border-warning-border bg-warning-tint px-2 py-0.5 font-medium tabular-nums text-warning"
              >
                {t("Closed · {{clock}} unsaved", {
                  clock: formatClock(elapsedSeconds),
                })}
              </span>
            ) : (
              <span className="text-text-faint">
                {t("Detected {{ago}}", { ago: formatAgo(elapsedSeconds) })}
              </span>
            )}
          </div>
        </div>
        {reportedNotAGame && orderedCandidates.length > 0 ? (
          <Button
            variant="ghost"
            icon={candidatesExpanded ? ChevronUp : ChevronDown}
            onClick={() => setCandidatesExpanded((open) => !open)}
            className="shrink-0"
          >
            {candidatesExpanded
              ? t("Hide possible matches")
              : orderedCandidates.length === 1
                ? t("Show 1 possible match")
                : t("Show {{count}} possible matches", {
                    count: orderedCandidates.length,
                  })}
          </Button>
        ) : null}
      </div>

      {showCandidates ? (
        <div className="px-5 pb-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-text-faint">
              {orderedCandidates.length === 1
                ? t("Did you launch this game?")
                : t("Did you launch one of these?")}
            </div>
            {/* Above the tiles: with 30 of them the card's buttons are far
                below. */}
            {hiddenCandidateCount > 0 ? (
              <div className="flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
                <span>
                  {t("First {{count}} of {{count2}}", {
                    count: games.length,
                    count2: (
                      games.length + hiddenCandidateCount
                    ).toLocaleString(appLocale()),
                  })}
                </span>
                {!isOffline ? (
                  <button
                    type="button"
                    onClick={openSearch}
                    className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium text-accent-ink transition hover:bg-accent-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <Search size={14} />
                    {t("Search for yours")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <div
            data-tour="ambiguous-candidates"
            className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-3"
          >
            {orderedCandidates.map((game) => (
              <CandidateTile
                key={`${game.source}:${game.id}`}
                exeName={exeName}
                game={game}
                ended={ended}
                onSelect={
                  sample
                    ? (picked) =>
                        sample.onChoice({ kind: "game", name: picked.name })
                    : undefined
                }
              />
            ))}
          </div>
        </div>
      ) : null}

      {customEntryOpen || isOffline ? (
        <form
          className="flex items-center gap-2 border-t border-border px-5 py-3"
          onSubmit={(event) => {
            event.preventDefault();
            submitCustomGame();
          }}
        >
          <PenLine size={15} className="shrink-0 text-text-faint" />
          <Input
            value={customName}
            onChange={(event) => setCustomName(event.target.value)}
            maxLength={120}
            autoFocus={customEntryOpen}
            placeholder={
              isOffline
                ? t("Offline: track it under a name you type…")
                : t("Track it under a name you type…")
            }
            className="h-9 min-w-0 flex-1"
          />
          <Button
            variant="primary"
            type="submit"
            disabled={!customName.trim()}
            className="h-9 shrink-0"
          >
            {t("Add")}
          </Button>
        </form>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-bg/40 px-5 py-3">
        <p className="text-xs text-text-faint">
          {t("Your choice is remembered on this PC.")}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!isOffline ? (
            <Button
              variant="secondary"
              icon={Search}
              title={
                genericName
                  ? t(
                      "Search the database. Your choice applies to this folder and will be sent for review.",
                    )
                  : t("Search the database and send the match in for review.")
              }
              onClick={openSearch}
            >
              {t("Search database")}
            </Button>
          ) : null}
          {!isOffline ? (
            <Button
              variant="secondary"
              icon={PenLine}
              title={t(
                "Track it under a name you type yourself. Stays on this PC only.",
              )}
              onClick={() => setCustomEntryOpen((open) => !open)}
            >
              {t("Custom name")}
            </Button>
          ) : null}
          {/* The same choices as Report wrong match: an app (counted or
              ignored), part of a game, or not sure. */}
          <Button
            variant={reportedNotAGame ? "primary" : "secondary"}
            icon={Ban}
            title={t(
              "{{exeName}} is an app, part of a game, or you're not sure: choose what it is.",
              { exeName },
            )}
            onClick={() => setNotAGameOpen(true)}
          >
            {t("Not a game…")}
          </Button>
        </div>
      </div>

      {notAGameOpen ? (
        <ReportWrongMatchDialog
          unidentified
          demo={Boolean(sample)}
          exeName={exeName}
          folder={folder ?? undefined}
          gameName=""
          onCancel={() => setNotAGameOpen(false)}
          // Known software already has its own tile above.
          onSoftware={
            software
              ? undefined
              : () => {
                  setNotAGameOpen(false);
                  if (sample) sample.onChoice({ kind: "software" });
                  else setSoftwareOpen(true);
                }
          }
          onIgnoreApp={() => {
            setNotAGameOpen(false);
            if (sample) sample.onChoice({ kind: "ignored" });
            else void ignoreAppAsSoftware(exeName, exePath, addToast);
          }}
          onNotAGame={() => {
            setNotAGameOpen(false);
            void handleNegativeReport();
          }}
          onNotPlaying={() => {
            setNotAGameOpen(false);
            void handleDismiss();
          }}
        />
      ) : null}
      {softwareOpen ? (
        <SoftwareDialog
          exeName={exeName}
          suggestedName={exeProductName(exeDetails, exeName)}
          tracked={{}}
          isOffline={isOffline}
          onClose={() => setSoftwareOpen(false)}
        />
      ) : null}
      {suggestionOpen && sample ? (
        <TourSampleSearch
          share
          exeName={exeName}
          onClose={closeSuggestion}
          onConfirm={(choice) => {
            closeSuggestion();
            sample.onChoice({ kind: "game", name: choice.name });
          }}
        />
      ) : suggestionOpen ? (
        <CommunitySuggestionForm
          candidates={correction.candidates}
          exeName={exeName}
          hasMore={correction.hasMore}
          message={correction.message}
          search={correction.search}
          selection={correction.selection}
          state={correction.state}
          isOffline={isOffline}
          onApplyCandidate={correction.applyCandidate}
          onCancel={closeSuggestion}
          onLoadMore={(options) => void correction.loadMore(options)}
          onSearch={(options) => void correction.searchFirstPage(options)}
          onSearchChange={correction.setSearch}
          onSearchOptionsChange={correction.resetResults}
          onSubmit={() =>
            void (genericName ? addSearchedGameToFolder() : correction.submit())
          }
        />
      ) : null}
    </Panel>
  );
}

// "Which game is {exe}?" with the executable set in monospace.
function Headline({
  template,
  exeName,
}: {
  template: string;
  exeName: string;
}): ReactNode {
  const [before, after] = template.split("{exe}");
  return (
    <>
      {before}
      <span className="font-mono">{exeName}</span>
      {after}
    </>
  );
}

export function CandidateTile({
  exeName,
  game,
  ended,
  onSelect,
}: {
  exeName: string;
  game: Game;
  ended: boolean;
  onSelect?: (game: Game) => void;
}) {
  const addToast = useAppStore((state) => state.addToast);
  const isSoftware = game.kind === "tool";
  // Saved pickers and older servers can lack dates or platforms. Only mounted
  // choices use the batched details loader, never the tour's sample games.
  const missingDetails = !game.releaseYear || !game.platforms?.length;
  const details = useGameDetails(
    !onSelect && !isSoftware && missingDetails ? game.igdbId : undefined,
  );
  const fallback =
    details.status === "ready" && details.details.igdbId === game.igdbId
      ? details.details
      : undefined;
  const year = game.releaseYear ?? fallback?.releaseYear;
  const platforms = isSoftware
    ? null
    : formatLocalizedSearchPlatforms(
        game.platforms?.length ? game.platforms : fallback?.platforms,
        4,
      );
  const title = [
    year ? `${game.name} (${year})` : game.name,
    platforms?.tooltip,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      aria-label={
        isSoftware
          ? t("Track {{exeName}} as the software {{name}}", {
              exeName,
              name: game.name,
            })
          : t("Track {{exeName}} as {{name}}", { exeName, name: title })
      }
      title={
        isSoftware
          ? t("Count on the Software page as {{name}}", { name: game.name })
          : ended
            ? t("Save this time as {{name}}", { name: title })
            : t("Track as {{name}}", { name: title })
      }
      onClick={() => {
        if (onSelect) return onSelect(game);
        selectAmbiguousMatch(exeName, game);
        void linkServerKnownFiles(game);
        addToast(
          isSoftware
            ? {
                tone: "success",
                title: t("Tracking {{name}} as software", { name: game.name }),
                detail: t("It counts on the Software page now."),
              }
            : {
                tone: "success",
                title: t("Match selected"),
                detail: t("{{exeName}} will be tracked as {{name}}.", {
                  exeName,
                  name: game.name,
                }),
              },
        );
      }}
      className="group flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface text-left transition hover:-translate-y-0.5 hover:border-accent hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <div className="relative aspect-[3/4] w-full bg-surface-hover">
        {game.coverUrl ? (
          <GameCover
            src={game.coverUrl}
            alt=""
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="grid h-full place-items-center text-text-faint">
            {isSoftware ? (
              <AppWindow size={28} className="opacity-50" />
            ) : (
              <Gamepad2 size={28} className="opacity-50" />
            )}
          </div>
        )}
        <div className="absolute left-2 top-2">
          {isSoftware ? (
            <span className="rounded-md border border-border bg-surface/90 px-1.5 py-0.5 text-[11px] font-semibold text-text-muted">
              {t("Software")}
            </span>
          ) : (
            <SourceBadge source={game.source} variant="mark" />
          )}
        </div>
      </div>
      <div className="flex w-full flex-1 flex-col gap-1 p-2.5">
        <span
          className="line-clamp-2 text-sm font-medium leading-tight text-text"
          title={game.name}
        >
          {game.name}
        </span>
        {platforms ? (
          <span
            className="line-clamp-2 break-words text-xs text-text-muted"
            title={platforms.tooltip}
          >
            {platforms.summary}
          </span>
        ) : null}
        <span className="mt-auto text-xs text-text-faint">{year ?? ""}</span>
      </div>
    </button>
  );
}

export function notifyNegativeReportOutcome(
  exeName: string,
  outcome: NegativeReportOutcome,
  addToast: (toast: Omit<Toast, "id">) => void,
) {
  if (outcome.folder) {
    notifyFolderIgnored(exeName, outcome.folder, addToast);
    return;
  }
  if (!outcome.localBlockApplied) {
    addToast({
      tone: "error",
      title: t("Could not ignore {{exeName}}", { exeName }),
      detail: t("PlayCounter could not ignore it on this PC. Try again."),
    });
    return;
  }
  if (!outcome.ignoreFileUpdated) {
    addToast({
      tone: "error",
      title: t("{{exeName}} ignored", { exeName }),
      detail: t(
        "It will come back when you restart PlayCounter because the ignore list couldn't be saved.",
      ),
    });
    return;
  }
  if (outcome.report === "failed" || outcome.report === "skipped") {
    addToast({
      tone: "info",
      title: t("Fixed on this PC"),
      detail: t("The community report could not be sent."),
    });
    return;
  }
  addToast({
    tone: "success",
    title: t("Wrong match reported"),
    detail:
      outcome.report === "already_reviewed"
        ? t(
            "{{exeName}} is no longer tracked here. Your earlier report was already reviewed.",
            { exeName },
          )
        : t(
            "{{exeName}} is no longer tracked here. Your report is queued for review.",
            { exeName },
          ),
  });
}

export function notifyDismissOutcome(
  exeName: string,
  outcome: LocalProcessIgnoreOutcome,
  addToast: (toast: Omit<Toast, "id">) => void,
) {
  if (outcome.folder) {
    notifyFolderIgnored(exeName, outcome.folder, addToast);
    return;
  }
  if (!outcome.localBlockApplied) {
    addToast({
      tone: "error",
      title: t("Could not ignore {{exeName}}", { exeName }),
      detail: t("PlayCounter could not ignore it on this PC. Try again."),
    });
    return;
  }
  addToast({
    tone: outcome.ignoreFileUpdated ? "success" : "info",
    title: t("{{exeName}} ignored", { exeName }),
    detail: outcome.ignoreFileUpdated
      ? t("Only on this PC. Nothing was reported.")
      : t(
          "It will come back when you restart PlayCounter because the ignore list couldn't be saved.",
        ),
  });
}
