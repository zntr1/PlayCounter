import type { Game } from "@playcounter/shared";
import { AlertTriangle, Gamepad2, Loader2, Radio, Timer } from "lucide-react";
import { useEffect, useState } from "react";
import { creditableSeconds, finishedPlays } from "../../../emulators/resolve";
import { adapterFor } from "@playcounter/core/emulators/registry";
import type { EmulatorObservation } from "@playcounter/core/emulators/types";
import { useAppStore, useIsOffline } from "../../../store";
import {
  addCustomEmulatorGame,
  dismissEmulatorHostNotice,
  ignoreEmulatorContent,
  selectEmulatorGame,
  shareEmulatorMapping,
} from "../../../tracker";
import { Panel, formatDuration } from "../../components";
import { Button } from "../../primitives";
import { EmulatorGamePicker } from "./EmulatorGamePicker";
import {
  emulatorPickerCopy,
  emulatorPickerPhase,
  canShareEmulatorObservation,
  guestPlatformLabel,
  initialEmulatorPlatform,
} from "./emulatorPickerModel";
import { getT } from "../../../i18n";

const t = getT("emulators");

export function EmulatorPickerCard({
  observation,
}: {
  observation: EmulatorObservation;
}) {
  const addToast = useAppStore((state) => state.addToast);
  const [busy, setBusy] = useState(false);
  const installUuid = useAppStore((state) => state.installUuid);
  const offline = useIsOffline();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (observation.kind !== "content" || !observation.runningSince) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [observation]);

  if (observation.kind === "host-notice") {
    const unidentifiedHint = adapterFor(
      observation.emulatorId,
    )?.unidentifiedHint;
    return (
      <Panel className="overflow-hidden border-warning-border">
        <div className="flex items-start gap-4 p-5">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-warning-border bg-warning-tint text-warning">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-warning">
              {t("No game detected")}
            </div>
            <h2 className="mt-1 font-semibold text-text">
              {t("{{label}} is running", { label: observation.label })}
            </h2>
            <p className="mt-1 text-sm text-text-muted">
              {t(
                "PlayCounter cannot tell which game is loaded. Start a game in the emulator, and it shows up here as soon as PlayCounter recognizes it.",
              )}
            </p>
            {unidentifiedHint ? (
              <p className="mt-1 text-sm text-text-muted">{unidentifiedHint}</p>
            ) : null}
            <Button
              className="mt-3"
              variant="ghost"
              onClick={() => dismissEmulatorHostNotice(observation.key)}
            >
              {t("Dismiss")}
            </Button>
          </div>
        </div>
      </Panel>
    );
  }

  const platformLabel = guestPlatformLabel(
    observation.emulatorId,
    observation.contentValue,
  );
  const systemLabel = adapterFor(observation.emulatorId)?.systemLabel?.(
    observation.contentValue,
  );
  const copy = emulatorPickerCopy(observation, platformLabel);
  // A play under a minute makes no session, as anywhere else.
  const pendingSeconds = observation.endedAt
    ? finishedPlays(observation, now).reduce(
        (sum, play) => sum + play.seconds,
        0,
      )
    : creditableSeconds(observation, now);
  const isSaved = observation.endedAt !== undefined && pendingSeconds > 0;
  const phase = emulatorPickerPhase(observation);

  async function applyGame(game: Game, share: boolean) {
    if (busy || observation.kind !== "content") return;
    setBusy(true);
    try {
      await selectEmulatorGame(observation.key, game);
      const shareOutcome = share
        ? await shareEmulatorMapping(observation.key)
        : null;
      // Another game was picked while the server answered: it has its own message.
      const linkedNow = useAppStore
        .getState()
        .emulatorMappings.get(observation.key);
      if (share && linkedNow?.gameId !== game.id) return;
      const shareDetail =
        shareOutcome?.kind === "shared"
          ? shareOutcome.share.status === "already_curated"
            ? t("Already in the Community database.")
            : shareOutcome.share.status === "rejected"
              ? t(
                  "This match was reviewed before. The reason is in Notifications, and your own link still works.",
                )
              : t(
                  "Sent for review. You'll get a notification once it's reviewed.",
                )
          : shareOutcome
            ? t(
                "The link works. You can share it later from the emulator page.",
              )
            : null;
      addToast({
        tone: "success",
        title: isSaved
          ? t("{{name}} added to History", { name: game.name })
          : t("Now tracking {{name}}", { name: game.name }),
        detail: [
          isSaved
            ? t("Saved {{duration}} of playtime.", {
                duration: formatDuration(pendingSeconds),
              })
            : t("{{file}} is now linked on this PC.", {
                file: observation.display,
              }),
          shareDetail,
        ]
          .filter(Boolean)
          .join(" "),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not link game"),
        detail: error instanceof Error ? error.message : String(error),
      });
      setBusy(false);
    }
  }

  async function applyCustom(name: string) {
    if (busy || observation.kind !== "content") return;
    setBusy(true);
    try {
      await addCustomEmulatorGame(observation.key, name);
      addToast({
        tone: "success",
        title: isSaved
          ? t("{{name}} added to History", { name })
          : t("Now tracking {{name}}", { name }),
        detail: isSaved
          ? t("Saved {{duration}} of playtime.", {
              duration: formatDuration(pendingSeconds),
            })
          : t("This name stays on this PC."),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Could not add custom game"),
        detail: error instanceof Error ? error.message : String(error),
      });
      setBusy(false);
    }
  }

  return (
    <Panel
      className={`overflow-hidden ${copy.tone === "warning" ? "border-warning-border" : "border-accent/30"}`}
    >
      <div className="border-b border-border bg-gradient-to-br from-accent/10 via-surface to-surface p-5">
        <div className="flex items-start gap-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-accent/20 bg-accent/10 text-accent-ink">
            <Gamepad2 size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-wider text-accent-ink">
              {copy.eyebrow}
            </div>
            <h2
              className="mt-1 break-words text-xl font-semibold text-text"
              title={copy.headline}
            >
              {copy.headline}
            </h2>
            <p className="mt-1 text-sm text-text-muted">{copy.description}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {systemLabel ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg/60 px-2.5 py-1 text-xs font-medium text-text-muted">
                  <Gamepad2 size={13} /> {systemLabel}
                </span>
              ) : null}
              {observation.runningSince ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-success-border bg-success-tint px-2.5 py-1 text-xs font-medium text-success">
                  <Radio size={13} /> {t("Tracking now")}
                </span>
              ) : null}
              {pendingSeconds >= 60 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-warning-border bg-warning-tint px-2.5 py-1 text-xs font-medium text-warning">
                  <Timer size={13} />{" "}
                  {t("{{duration}} waiting to be saved", {
                    duration: formatDuration(pendingSeconds),
                  })}
                </span>
              ) : null}
            </div>
          </div>
          {phase === "resolving" ? (
            <Loader2
              size={20}
              className="shrink-0 animate-spin text-accent-ink"
            />
          ) : null}
        </div>
      </div>
      <div className="p-5">
        <EmulatorGamePicker
          emulatorId={observation.emulatorId}
          initialPlatform={initialEmulatorPlatform(observation)}
          platformLabel={platformLabel}
          contentDisplay={observation.display}
          initialQuery={observation.searchHint ?? observation.display}
          suggested={observation.candidates}
          variant="card"
          busy={busy}
          onSelect={(game) => void applyGame(game, false)}
          onSelectAndShare={
            // Without a way to share, the plain choice stays.
            canShareEmulatorObservation(observation) && !offline && installUuid
              ? (game) => void applyGame(game, true)
              : undefined
          }
          onSelectCustom={(name) => void applyCustom(name)}
        />
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border bg-bg/40 px-5 py-3">
        <p className="text-xs text-text-faint">
          {t("Your choice is remembered on this PC.")}
        </p>
        <Button
          variant="ghost"
          disabled={busy}
          title={t(
            "PlayCounter stops tracking this game. You can restore it under Ignored games.",
          )}
          onClick={() => {
            void ignoreEmulatorContent(observation.key).then(() =>
              addToast({
                tone: "info",
                title: t("{{display}} is no longer tracked", {
                  display: observation.display,
                }),
                detail: t("You can restore it under Ignored games."),
              }),
            );
          }}
        >
          {t("Don't track this")}
        </Button>
      </div>
    </Panel>
  );
}
