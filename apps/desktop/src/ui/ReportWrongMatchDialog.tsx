import {
  AppWindow,
  ArrowLeft,
  Ban,
  ChevronRight,
  CircleHelp,
  EyeOff,
  Files,
  Flag,
  ArrowLeftRight,
  Unlink,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import { type GameIdentityRef, useAppStore, useIsOffline } from "../store";
import {
  fileIgnoreHistory,
  type FileIgnoreHistory,
} from "../library/fileIgnoreHistory";
import { thisPcName } from "../thisPc";
import { playtimeHidden } from "../playtimeVisibility";
import { formatDuration } from "./components";
import { GameCover } from "./GameCover";
import { Button, Modal } from "./primitives";
import { GameFileList } from "./views/games/GameFileList";
import {
  canReportFile,
  fileRunStatus,
  type GameFile,
} from "./views/games/gameFiles";
import { getT } from "../i18n";

const t = getT("dialogs");
const myGamesT = getT("myGames");

type Choice =
  | "not-a-game"
  | "not-playing"
  | "app"
  | "not-this-game"
  | "shared-file";

// What each ignoring choice does, shown before it runs. Both are undone
// from Discovered, where ignored files can be restored.
function confirmCopy(): Record<
  Exclude<Choice, "app" | "not-this-game" | "shared-file">,
  { title: string; points: string[]; action: string }
> {
  return {
    "not-a-game": {
      title: t("Ignore and report this file?"),
      points: [
        t("PlayCounter stops tracking it and ignores it on this PC."),
        t("An anonymous report goes to community review."),
        t("You can restore it anytime in Discovered."),
      ],
      action: t("Ignore and report"),
    },
    "not-playing": {
      title: t("Ignore this file on this PC?"),
      points: [
        t("PlayCounter stops tracking it and ignores it on this PC."),
        t("Nothing is reported."),
        t("You can restore it anytime in Discovered."),
      ],
      action: t("Ignore on this PC"),
    },
  };
}

// "It's an app, ignore it": ignored on this PC, never reported.
function ignoreAppCopy() {
  return {
    title: t("Ignore this app?"),
    points: [
      t("PlayCounter stops tracking it on this PC."),
      t("Nothing is reported."),
      t("You can restore it anytime in Discovered."),
    ],
    action: t("Ignore app"),
  };
}

// "It doesn't belong to <game>": the file leaves this game only. Game.exe and
// co. only leave this game's folders; they, and the user's own files, are
// never reported.
function notThisGameCopy(gameName: string, exeName: string, reported: boolean) {
  const generic = isGenericExeName(exeName);
  return {
    title: t("Remove this file from {{gameName}}?", { gameName }),
    points: [
      generic
        ? t(
            "PlayCounter stops counting {{exeName}} in this game's folder for {{gameName}}.",
            { exeName, gameName },
          )
        : t("PlayCounter stops counting it for {{gameName}} on this PC.", {
            gameName,
          }),
      reported
        ? t(
            "It's reported to community review: this file isn't {{gameName}}'s.",
            { gameName },
          )
        : t("Nothing is reported."),
      t(
        "If it runs, it shows up in Discovered. Linking it to {{gameName}} yourself undoes this.",
        { gameName },
      ),
    ],
    action: t("Remove from game"),
  };
}

// "Several games use this file name": reported, and linked per folder on this
// PC at once.
function sharedFileCopy(exeName: string) {
  return {
    title: t("Do several games use {{exeName}}?", { exeName }),
    points: [
      t(
        "We know this problem: some games share a file name, so PlayCounter mixes them up.",
      ),
      t(
        "All we need from you is this report. It sends the file name and the game it currently counts as, so we can fix it for everyone.",
      ),
      t(
        "On this PC, it takes effect right away: PlayCounter will ask once per folder which game {{exeName}} is.",
        { exeName },
      ),
      t("Playtime you already saved stays with its game."),
    ],
    action: t("Report {{exeName}}", { exeName }),
  };
}

// Game.exe and co.: only this file in its folder is ignored, and nothing is
// ever reported. The words name the file: "Ignore this folder" read as the
// whole folder, every game in it included.
function genericFolderCopy(exeName: string, folder?: string) {
  return {
    title: t("Ignore only this {{exeName}}?", { exeName }),
    points: [
      ...(folder
        ? [
            t("PlayCounter stops tracking {{exeName}} in {{folder}}.", {
              exeName,
              folder,
            }),
            t("Everything else in {{folder}} stays tracked, games included.", {
              folder,
            }),
          ]
        : [
            t("PlayCounter stops tracking {{exeName}} in this game's folder.", {
              exeName,
            }),
          ]),
      t("Other games with their own {{exeName}} stay tracked.", { exeName }),
      t("Nothing is reported."),
      t("You can restore it anytime in Discovered."),
    ],
    action: t("Ignore only {{exeName}}", { exeName }),
  };
}

export function ReportWrongMatchDialog({
  exeName,
  gameName,
  historyGame,
  coverUrl,
  files,
  onPickFile,
  onCancel,
  onDifferentGame,
  onNotAGame,
  onNotPlaying,
  onSoftware,
  onIgnoreApp,
  onNotThisGame,
  onSharedFile,
  unidentified = false,
  folder,
  demo = false,
}: {
  /** The file to report. Empty: the user picks one of `files` first. */
  exeName: string;
  gameName: string;
  /** Only a known game can offer to delete this file's saved sessions. */
  historyGame?: GameIdentityRef;
  coverUrl?: string;
  /** The card's database files and how they ran here. With two or more that
   *  can be reported, the user says which one is wrong. */
  files?: readonly GameFile[];
  /** The user picked a file from `files`; the caller passes it back as
   *  `exeName`. */
  onPickFile?: (exeName: string) => void;
  onCancel: () => void;
  /** Every choice names the one file it is about. */
  onDifferentGame?: (exeName: string) => void;
  onNotAGame: (exeName: string, deleteHistory?: FileIgnoreHistory) => void;
  /** Only offered while the file is running, e.g. in Now Playing. */
  onNotPlaying?: (exeName: string, deleteHistory?: FileIgnoreHistory) => void;
  /** "It's an app, count its time": counted on the Software page, time
   *  included. */
  onSoftware?: (exeName: string) => void;
  /** "It's an app, ignore it": software, ignored on this PC. */
  onIgnoreApp?: (exeName: string) => void;
  /** "It doesn't belong to <game>": the file leaves this game, reported. */
  onNotThisGame?: (exeName: string) => void;
  /** "Several games use this file name": reported, linked per folder. Not
   *  shown for a file that already is. */
  onSharedFile?: (exeName: string) => void;
  /** A file with no game yet (Now Playing's unidentified card): only what
   *  the file is, with the same choices and confirm steps. */
  unidentified?: boolean;
  /** The folder a Game.exe-like file runs from, named when ignoring it. */
  folder?: string;
  demo?: boolean;
}) {
  const reportable = files?.filter(canReportFile) ?? [];
  const canPickOther = reportable.length > 1 && onPickFile !== undefined;
  const [picking, setPicking] = useState(() => !exeName && canPickOther);
  const [confirmation, setConfirmation] = useState<{
    choice: Choice;
    history?: FileIgnoreHistory;
  } | null>(null);
  const confirming = confirmation?.choice;
  const history = confirmation?.history;
  const savedSeconds =
    history?.sessions.reduce(
      (sum, session) => sum + (session.durationSeconds ?? 0),
      0,
    ) ?? 0;
  const stopsSession = useAppStore(
    (state) =>
      !!history &&
      state.activeSessions.some(
        (session) =>
          !session.timer &&
          !session.console &&
          session.exeName.toLowerCase() === exeName.toLowerCase(),
      ),
  );
  const [lastChoice, setLastChoice] = useState<Choice | null>(null);
  const isOffline = useIsOffline();
  const exeFacts = files?.find((item) => item.exeName === exeName);
  const label = exeFacts
    ? `${exeName} · ${fileRunStatus(exeFacts)}`
    : exeName || t("this app");
  const game = gameName || t("this game");
  // Only a file IGDB or the community matched is reported. Without `files`
  // (Now Playing) the caller only offers database games.
  const reportsNotThisGame =
    !isOffline &&
    !isGenericExeName(exeName) &&
    (files ? exeFacts !== undefined && canReportFile(exeFacts) : true);
  const copy =
    picking || !confirming
      ? null
      : confirming === "not-this-game"
        ? notThisGameCopy(game, exeName, reportsNotThisGame)
        : confirming === "shared-file"
          ? sharedFileCopy(exeName)
          : isGenericExeName(exeName)
            ? genericFolderCopy(exeName, folder)
            : confirming === "app"
              ? ignoreAppCopy()
              : confirmCopy()[confirming];
  const confirmAction =
    confirming === "not-a-game"
      ? onNotAGame
      : confirming === "app"
        ? onIgnoreApp
        : confirming === "not-this-game"
          ? onNotThisGame
          : confirming === "shared-file"
            ? onSharedFile
            : onNotPlaying;

  function setConfirming(choice: Choice) {
    const history =
      !demo &&
      !unidentified &&
      historyGame &&
      (choice === "not-a-game" || choice === "not-playing")
        ? fileIgnoreHistory(
            useAppStore.getState(),
            historyGame,
            exeName,
            thisPcName(),
          )
        : undefined;
    setConfirmation({ choice, history });
  }

  function back() {
    setLastChoice(confirming ?? null);
    setConfirmation(null);
  }

  const backButton = (
    <Button variant="ghost" icon={ArrowLeft} onClick={back} autoFocus>
      {t("Back")}
    </Button>
  );

  // Software is counted per file name; Game.exe would turn every game in its
  // folders into software.
  const generic = isGenericExeName(exeName);
  // Ignore comes first: users who skim click the first app card, and a
  // mistaken "count its time" files a software suggestion.
  const appCards = (
    <>
      {onIgnoreApp && !generic ? (
        <ChoiceCard
          icon={EyeOff}
          title={t("It's an app, ignore it")}
          description={t("An app you don't want counted. Ignored on this PC.")}
          autoFocus={lastChoice === "app"}
          onClick={() => setConfirming("app")}
        />
      ) : null}
      {onSoftware && !generic ? (
        <ChoiceCard
          icon={AppWindow}
          title={t("It's an app, count its time")}
          description={t(
            "Discord, VS Code, a launcher. Its time moves to the Software page.",
          )}
          onClick={() => onSoftware(exeName)}
        />
      ) : null}
    </>
  );
  const partOfGameCard = (
    <ChoiceCard
      icon={Ban}
      title={
        unidentified
          ? t("It's part of a game, not the game")
          : t("It's part of the game, not the game")
      }
      description={t(
        "A crash reporter, anti-cheat, installer or updater. Ignored and reported.",
      )}
      autoFocus={lastChoice === "not-a-game"}
      onClick={() => setConfirming("not-a-game")}
    />
  );
  const notSureCard = onNotPlaying ? (
    <ChoiceCard
      icon={CircleHelp}
      title={t("Not sure, just ignore it")}
      description={t("Ignored on this PC. Nothing is reported.")}
      autoFocus={lastChoice === "not-playing"}
      onClick={() => setConfirming("not-playing")}
    />
  ) : null;

  return (
    <Modal
      dataTour={demo ? "demo-report-dialog" : undefined}
      backdropDataTour={demo ? "demo-library-modal" : undefined}
      size="md"
      labelId="wrong-match-dialog-title"
      eyebrow={unidentified ? t("Not a game") : t("Report wrong match")}
      title={unidentified ? exeName : gameName || t("Wrong match")}
      subtitle={picking || unidentified ? undefined : label}
      icon={Flag}
      media={
        coverUrl ? (
          <GameCover
            src={coverUrl}
            alt=""
            className="h-[72px] w-[54px] shrink-0 rounded-lg object-cover shadow-raised ring-1 ring-white/10"
          />
        ) : undefined
      }
      onClose={onCancel}
      footer={
        copy ? (
          <div className={history ? "grid gap-2" : "flex justify-end gap-2"}>
            {!history && backButton}
            <Button variant="primary" onClick={() => confirmAction?.(exeName)}>
              {history ? t("Ignore and keep playtime") : copy.action}
            </Button>
            {history ? (
              <>
                <Button
                  variant="danger"
                  onClick={() => confirmAction?.(exeName, history)}
                >
                  {myGamesT("Ignore + delete {{count}} sessions", {
                    count: history.sessions.length,
                  })}
                </Button>
                {backButton}
              </>
            ) : null}
          </div>
        ) : !picking && canPickOther ? (
          <div className="flex justify-start">
            <Button
              variant="ghost"
              icon={ArrowLeft}
              onClick={() => setPicking(true)}
            >
              {t("Other file")}
            </Button>
          </div>
        ) : undefined
      }
    >
      {demo ? (
        <p className="mb-3 text-xs text-text-muted">
          {t("Practice only · no report will be submitted.")}
        </p>
      ) : null}
      {picking && files ? (
        <div>
          <h3 className="text-sm font-semibold text-text">
            {t("Which file is wrong?")}
          </h3>
          <div className="mt-3">
            <GameFileList
              files={files}
              canPick={canReportFile}
              onPick={(picked) => {
                onPickFile?.(picked);
                setLastChoice(null);
                setPicking(false);
              }}
            />
          </div>
        </div>
      ) : copy ? (
        <div>
          <h3 className="text-sm font-semibold text-text">{copy.title}</h3>
          <ul className="mt-3 grid gap-2 text-sm leading-6 text-text-muted">
            {copy.points.map((point) => (
              <li key={point} className="flex gap-2.5">
                <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                {point}
              </li>
            ))}
            {stopsSession ? (
              <li className="flex items-start gap-2.5 text-warning">
                <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                {t("The running session will stop without being saved.")}
              </li>
            ) : null}
          </ul>
          {history ? (
            <div className="mt-4 rounded-xl border border-border bg-bg px-3 py-3">
              <p className="text-sm font-medium text-text">
                {t("Recorded with this file")} ·{" "}
                {t("{{count}} sessions", { count: history.sessions.length })} ·{" "}
                {savedSeconds < 60 && !playtimeHidden()
                  ? getT("common")("{{seconds}}s", { seconds: savedSeconds })
                  : formatDuration(savedSeconds)}
              </p>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                {t(
                  "Deleting sessions is permanent and also removes them from synced devices.",
                )}
              </p>
            </div>
          ) : null}
        </div>
      ) : unidentified ? (
        <div>
          <h3 className="text-sm font-semibold text-text">
            {t("What is it?")}
          </h3>
          <div className="mt-3 grid gap-2">
            {appCards}
            {partOfGameCard}
            {notSureCard}
          </div>
        </div>
      ) : (
        <div>
          {/* Two directions: the file is fine and the game is wrong, or the
              game is fine and the file is not one of its game files. */}
          <h3 className="text-sm font-semibold text-text">
            {exeName
              ? t("{{game}} is the wrong match for {{file}}", {
                  game,
                  file: exeName,
                })
              : t("{{game}} is the wrong match for this file", { game })}
          </h3>
          <div className="mt-3 grid gap-2">
            {onDifferentGame ? (
              <ChoiceCard
                icon={ArrowLeftRight}
                title={t("It's a different game")}
                description={t("Pick the right game for this file.")}
                onClick={() => onDifferentGame(exeName)}
              />
            ) : null}
            {onSharedFile && exeName && !generic ? (
              <ChoiceCard
                icon={Files}
                title={t("Several games use this file name")}
                description={
                  isOffline && !demo
                    ? t("You need to be online to report this.")
                    : t(
                        "More than one game uses {{file}}. Report it so each folder counts as its own game.",
                        { file: exeName },
                      )
                }
                autoFocus={lastChoice === "shared-file"}
                disabled={isOffline && !demo}
                onClick={() => setConfirming("shared-file")}
              />
            ) : null}
            {appCards}
          </div>
          <h3 className="mt-5 text-sm font-semibold text-text">
            {exeName
              ? t("{{file}} isn't {{game}}'s game file", {
                  file: exeName,
                  game,
                })
              : t("This file isn't {{game}}'s game file", { game })}
          </h3>
          <div className="mt-3 grid gap-2">
            {onNotThisGame ? (
              <ChoiceCard
                icon={Unlink}
                title={t("It doesn't belong to {{game}}", { game })}
                description={
                  reportsNotThisGame
                    ? t(
                        "Not one of its files. Removed from this game and reported.",
                      )
                    : t(
                        "Not one of its files. Removed from this game on this PC.",
                      )
                }
                autoFocus={lastChoice === "not-this-game"}
                onClick={() => setConfirming("not-this-game")}
              />
            ) : null}
            {partOfGameCard}
          </div>
          {notSureCard ? (
            <div className="mt-5 grid gap-2">{notSureCard}</div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

function ChoiceCard({
  icon: Icon,
  title,
  description,
  autoFocus,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  autoFocus?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      disabled={disabled}
      onClick={onClick}
      className="group flex w-full items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-left transition enabled:hover:border-accent/60 enabled:hover:bg-accent-tint disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface-hover text-text-muted transition group-enabled:group-hover:text-accent-ink">
        <Icon size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-text">{title}</span>
        <span className="block text-xs text-text-muted">{description}</span>
      </span>
      <ChevronRight
        size={16}
        className="shrink-0 text-text-faint transition group-enabled:group-hover:text-accent-ink"
      />
    </button>
  );
}
