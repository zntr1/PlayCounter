import { LIBRARY_PROVIDER_LABELS } from "@playcounter/shared";
import { useEffect, useMemo, useState } from "react";
import { resolveEmulatorLaunchTarget } from "@playcounter/core/emulatorLaunch";
import { emulatorLaunchErrorMessage } from "../../../emulatorLaunchErrorText";
import {
  findManualLaunchTarget,
  launchTargetsForGame,
} from "@playcounter/core/gameLaunch";
import {
  launchErrorDetail,
  launchErrorMessage,
} from "../../../launchErrorText";
import { hideToTrayWhenGameStarts } from "../../../hideToTrayOnLaunch";
import {
  isLaunchable,
  launchableEmulatorMappings,
} from "@playcounter/core/launchable";
import {
  findLaunchArguments,
  findLaunchWayChoice,
  pickLaunchWay,
} from "@playcounter/core/launchWay";
import { forgetUninstalledLibraryInstalls } from "../../../library/installRecheck";
import {
  libraryLaunchErrorMessage,
  shouldForgetLibraryInstallOnLaunchError,
} from "../../../library/launchErrors";
import { currentPlatform } from "../../../platform";
import { returnToRunningGame } from "../../../returnToGame";
import { selectLibraryExeCache, useAppStore } from "../../../store";
import { markLaunchedGameSeen } from "../../newGamesRow";
import {
  launchEmulatorGame,
  launchGame,
  scanProcessesNow,
} from "../../../tracker";
import type { GameSummary } from "../MyGamesView";
import { getT } from "../../../i18n";

const t = getT("games");

/* The library banner's Play button. It starts the game the way a game
   card's Play does (Start with, else Automatic: see launchWay.ts) and shares
   the view-wide launch lock, so the banner and a card can never start two
   games at once. The card keeps its wider menu (open in launcher, forget
   launch file, …); the banner only plays. */

type LaunchLock = {
  launchKey: string;
  launchBlocked: boolean;
  onAcquireLaunch: (key: string) => boolean;
  onReleaseLaunch: (key: string) => void;
};

export function useHeroLauncher(game: GameSummary, lock: LaunchLock) {
  const { launchKey, launchBlocked, onAcquireLaunch, onReleaseLaunch } = lock;
  const [launching, setLaunching] = useState(false);
  const addToast = useAppStore((state) => state.addToast);
  const removeLibraryInstall = useAppStore(
    (state) => state.removeLibraryInstall,
  );
  const launchTargets = useAppStore((state) => state.launchTargets);
  const manualLaunchTargets = useAppStore((state) => state.manualLaunchTargets);
  const launchWayChoices = useAppStore((state) => state.launchWayChoices);
  const launchArguments = useAppStore((state) => state.launchArguments);
  const emulatorMappings = useAppStore((state) => state.emulatorMappings);
  const emulatorAutoLaunchTargets = useAppStore(
    (state) => state.emulatorAutoLaunchTargets,
  );
  const emulatorManualLaunchTargets = useAppStore(
    (state) => state.emulatorManualLaunchTargets,
  );
  const exeCache = useAppStore(selectLibraryExeCache);
  const scopedExeLinks = useAppStore((state) => state.scopedExeLinks);
  const launcherEnabled = useAppStore(
    (state) => state.settings.gameLaunchingEnabled === true,
  );
  const installInSteamEnabled = useAppStore(
    (state) => state.settings.showInstallInSteam === true,
  );
  const hasActiveSession = useAppStore((state) =>
    state.activeSessions.some((session) =>
      game.aliases.some(
        (alias) =>
          session.gameId === alias.gameId &&
          (session.source ?? null) === alias.source,
      ),
    ),
  );
  const runningSessionId = useAppStore(
    (state) =>
      state.activeSessions.find(
        (session) =>
          !session.timer &&
          !session.console &&
          game.aliases.some(
            (alias) =>
              session.gameId === alias.gameId &&
              (session.source ?? null) === alias.source,
          ),
      )?.id,
  );
  const canLaunchExecutables =
    currentPlatform() === "windows" && launcherEnabled;
  const canReturnToGame =
    canLaunchExecutables && runningSessionId !== undefined;

  const manualTarget = useMemo(
    () => findManualLaunchTarget(game.aliases, manualLaunchTargets),
    [game.aliases, manualLaunchTargets],
  );
  const ownedLaunchTargets = useMemo(() => {
    const auto = launchTargetsForGame({
      exeNames: game.exeNames,
      aliases: game.aliases,
      launchTargets,
      exeCache,
      scopedExeLinks,
    });
    if (!manualTarget) return auto;
    const manualKey = manualTarget.exeName.toLowerCase();
    return [
      manualTarget,
      ...auto.filter((target) => target.exeName.toLowerCase() !== manualKey),
    ];
  }, [
    exeCache,
    game.aliases,
    game.exeNames,
    launchTargets,
    manualTarget,
    scopedExeLinks,
  ]);
  const primaryLaunchTarget = ownedLaunchTargets[0];
  const steamImportEntry = game.libraryImports.find(
    (entry) => entry.provider === "steam",
  );
  const steamLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "steam" && entry.installed,
  );
  const xboxLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "xbox" && entry.installed,
  );
  const epicLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "epic" && entry.installed,
  );
  // GOG games start their own start file, so Play reads as a direct start.
  const gogLaunchEntry = game.libraryImports.find(
    (entry) => entry.provider === "gog" && entry.installed,
  );
  const emulatorMapping = useMemo(() => {
    const mappings = launchableEmulatorMappings(
      game.emulatorContentKeys,
      emulatorMappings,
    );
    return mappings.length === 1 ? mappings[0] : undefined;
  }, [emulatorMappings, game.emulatorContentKeys]);
  const emulatorTarget = emulatorMapping
    ? resolveEmulatorLaunchTarget(
        emulatorMapping.contentKey,
        emulatorAutoLaunchTargets,
        emulatorManualLaunchTargets,
      )
    : undefined;

  const canLaunch =
    canLaunchExecutables &&
    isLaunchable(game, {
      launchTargets,
      manualLaunchTargets,
      exeCache,
      scopedExeLinks,
      emulatorMappings,
      emulatorAutoLaunchTargets,
      emulatorManualLaunchTargets,
    });
  // An imported Steam game that is no longer installed offers Steam's
  // installer instead of a Play that would only open it.
  const canInstall =
    installInSteamEnabled &&
    canLaunchExecutables &&
    !canLaunch &&
    Boolean(steamImportEntry) &&
    !steamLaunchEntry;
  const launchWay = pickLaunchWay(
    {
      setFile: Boolean(manualTarget),
      xbox: Boolean(xboxLaunchEntry),
      steam: Boolean(steamLaunchEntry),
      epic: Boolean(epicLaunchEntry),
      gog: Boolean(gogLaunchEntry),
      file: Boolean(primaryLaunchTarget),
      emulator: Boolean(emulatorMapping && emulatorTarget),
    },
    findLaunchWayChoice(game.aliases, launchWayChoices),
  );
  // Which way Play goes. The banner reads it, never the label.
  const launchVia: "xbox" | "steam" | "epic" | "direct" =
    launchWay === "xbox" || launchWay === "steam" || launchWay === "epic"
      ? launchWay
      : "direct";
  const launchLabel =
    launchVia === "xbox"
      ? t("Play on Xbox")
      : launchVia === "steam"
        ? t("Play in Steam")
        : launchVia === "epic"
          ? t("Play in Epic Games")
          : t("Play");

  // Same feedback windows as the card: a launch that never shows up as a
  // session releases the lock after 8s, one that did lets the overlay linger.
  useEffect(() => {
    if (!launching) return;
    const timeout = window.setTimeout(
      () => {
        setLaunching(false);
        onReleaseLaunch(launchKey);
        if (!hasActiveSession) {
          addToast({
            tone: "info",
            title: t("Launch request sent"),
            detail: t(
              "{{name}} has not appeared in PlayCounter yet. It may still be starting or waiting on its own launcher.",
              { name: game.name },
            ),
          });
        }
      },
      hasActiveSession ? 10_000 : 8_000,
    );
    return () => window.clearTimeout(timeout);
  }, [
    addToast,
    game.name,
    hasActiveSession,
    launchKey,
    launching,
    onReleaseLaunch,
  ]);
  useEffect(
    () => () => onReleaseLaunch(launchKey),
    [launchKey, onReleaseLaunch],
  );

  async function launch() {
    if (hasActiveSession) {
      addToast({
        tone: "info",
        title: t("{{name}} is already running", { name: game.name }),
        detail: t("PlayCounter is already tracking this game."),
      });
      return;
    }
    if (launching || launchBlocked || !onAcquireLaunch(launchKey)) {
      addToast({
        tone: "info",
        title: t("A game is already starting"),
        detail: t("Wait for PlayCounter to finish the current launch first."),
      });
      return;
    }
    setLaunching(true);
    let keepLaunchFeedback = false;
    try {
      const provider =
        launchWay === "xbox" ||
        launchWay === "steam" ||
        launchWay === "epic" ||
        launchWay === "gog"
          ? launchWay
          : undefined;
      const launcherEntry = provider
        ? {
            xbox: xboxLaunchEntry,
            steam: steamLaunchEntry,
            epic: epicLaunchEntry,
            gog: gogLaunchEntry,
          }[provider]
        : undefined;
      if (launchWay === "file" && primaryLaunchTarget) {
        const outcome = await launchGame(
          primaryLaunchTarget,
          findLaunchArguments(game.aliases, launchArguments),
        );
        if (outcome === "busy") {
          addToast({
            tone: "info",
            title: t("{{name}} is starting", { name: game.name }),
            detail: t("PlayCounter already sent the launch request."),
          });
          return;
        }
      } else if (provider && launcherEntry) {
        try {
          const module = await import("../../../library/providers");
          const library = await module.loadLibraryProvider(provider);
          await library.launch(
            launcherEntry.externalId,
            "play",
            provider === "steam"
              ? findLaunchArguments(game.aliases, launchArguments)
              : undefined,
          );
        } catch (error) {
          if (shouldForgetLibraryInstallOnLaunchError(error)) {
            removeLibraryInstall(provider, launcherEntry.externalId);
          }
          addToast({
            tone: "error",
            ...libraryLaunchErrorMessage(
              error,
              game.name,
              LIBRARY_PROVIDER_LABELS[provider],
            ),
          });
          return;
        }
      } else if (launchWay === "emulator" && emulatorMapping) {
        try {
          const outcome = await launchEmulatorGame(emulatorMapping);
          if (outcome.kind === "busy") {
            addToast({
              tone: "info",
              title: t("{{name}} is starting", { name: game.name }),
              detail: t("PlayCounter already sent the launch request."),
            });
            return;
          }
          if (outcome.kind === "hostRunning") {
            addToast({
              tone: "info",
              title: t("{{label}} is still busy", {
                label: emulatorMapping.label,
              }),
              detail: t(
                "Stop the current emulated game first. PlayCounter only replaces {{label}} automatically when it is safely idle.",
                { label: emulatorMapping.label },
              ),
            });
            return;
          }
        } catch (error) {
          addToast({
            tone: "error",
            ...emulatorLaunchErrorMessage(error, game.name),
          });
          return;
        }
      } else {
        return;
      }
      keepLaunchFeedback = true;
      hideToTrayWhenGameStarts(game.aliases);
      markLaunchedGameSeen(game);
      void scanProcessesNow().catch((error) =>
        console.warn("post-launch process scan failed", error),
      );
    } catch (error) {
      addToast({ tone: "error", ...launchErrorMessage(error, game.name) });
      void forgetUninstalledLibraryInstalls(error, game.libraryImports);
    } finally {
      if (!keepLaunchFeedback) {
        setLaunching(false);
        onReleaseLaunch(launchKey);
      }
    }
  }

  async function install() {
    if (!steamImportEntry) return;
    try {
      const module = await import("../../../library/providers");
      const library = await module.loadLibraryProvider("steam");
      await library.launch(steamImportEntry.externalId, "install");
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not open {{name}} in Steam", { name: game.name }),
        detail: launchErrorDetail(error),
      });
    }
  }

  async function returnToGame() {
    if (runningSessionId === undefined) return;
    await returnToRunningGame(runningSessionId, game.name);
  }

  return {
    launching,
    hasActiveSession,
    canReturnToGame,
    returnToGame,
    canLaunch,
    canInstall,
    install,
    launchVia,
    launchLabel,
    launchTargets: ownedLaunchTargets,
    launch,
  };
}
