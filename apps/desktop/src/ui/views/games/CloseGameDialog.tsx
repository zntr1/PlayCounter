import { Loader2, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { selectControllerItem } from "../../../controllerBridge";
import { getT } from "../../../i18n";
import type { ActiveSession } from "../../../store";
import { closeRunningGame, type CloseGameOutcome } from "../../../tracker";
import { Button, Modal } from "../../primitives";

const t = getT("myGames");

type Step =
  | { kind: "confirm" }
  | { kind: "closing"; index: number }
  | { kind: "stillRunning"; index: number }
  | { kind: "blocked"; index: number };

/** One button of a close step. `safe` closes nothing (Cancel, OK). */
export type CloseGameAction = {
  label: string;
  tone: "danger" | "secondary" | "ghost" | "primary";
  safe: boolean;
  onClick: () => void;
};

/** The steps of closing running games, one after the other: first like
 *  their ✕, then by force if one is still running. With `nextGameName`, it
 *  is the "Close A and start B?" question and `onStart` starts B. Shared by
 *  My Games' dialog and console mode's own look. */
export function useCloseGameSteps({
  sessions,
  nextGameName,
  onStart,
  onClose,
}: {
  sessions: ActiveSession[];
  nextGameName?: string;
  onStart?: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "confirm" });
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function closeFrom(index: number, force: boolean) {
    for (let current = index; current < sessions.length; current += 1) {
      setStep({ kind: "closing", index: current });
      let outcome: CloseGameOutcome;
      try {
        outcome = await closeRunningGame(
          sessions[current].id,
          force && current === index,
        );
      } catch (error) {
        console.warn("close game failed", error);
        outcome = "blocked";
      }
      if (!open.current) return;
      if (outcome !== "closed") {
        setStep({ kind: outcome, index: current });
        return;
      }
    }
    onClose();
    onStart?.();
  }

  const session = step.kind === "confirm" ? sessions[0] : sessions[step.index];
  const gameName = session.gameName;
  const cancel: CloseGameAction = {
    label: t("Cancel"),
    tone: "ghost",
    safe: true,
    onClick: onClose,
  };

  let title: string;
  let body: string[];
  let actions: CloseGameAction[];
  if (step.kind === "confirm" && nextGameName) {
    title =
      sessions.length === 1
        ? t("{{gameName}} is running", { gameName })
        : t("{{count}} games are running", { count: sessions.length });
    body = [
      sessions.length === 1
        ? t("Stop it first, or start {{nextGameName}} alongside it.", {
            nextGameName,
          })
        : t("Stop them first, or start {{nextGameName}} alongside them.", {
            nextGameName,
          }),
    ];
    actions = [
      {
        label:
          sessions.length === 1
            ? t("Stop {{gameName}} and start {{nextGameName}}", {
                gameName,
                nextGameName,
              })
            : t("Stop {{count}} games and start {{nextGameName}}", {
                count: sessions.length,
                nextGameName,
              }),
        tone: "danger",
        safe: false,
        onClick: () => void closeFrom(0, false),
      },
      {
        label: t("Start {{nextGameName}} anyway", { nextGameName }),
        tone: "secondary",
        safe: false,
        onClick: () => {
          onClose();
          onStart?.();
        },
      },
      cancel,
    ];
  } else if (step.kind === "confirm") {
    title = t("Stop {{gameName}}?", { gameName });
    body = [
      t(
        "PlayCounter asks the game to close, like clicking its ✕. Save first if the game doesn't save when it closes.",
      ),
    ];
    if (session.emulator) {
      body.push(
        t("This closes {{emulator}}.", { emulator: session.emulator.label }),
      );
    }
    actions = [
      {
        label: t("Stop game"),
        tone: "danger",
        safe: false,
        onClick: () => void closeFrom(0, false),
      },
      cancel,
    ];
  } else if (step.kind === "closing") {
    title = t("Stopping {{gameName}}…", { gameName });
    body = [t("Waiting for the game to close.")];
    actions = [cancel];
  } else if (step.kind === "stillRunning") {
    title = t("{{gameName}} is still running", { gameName });
    body = [t("Force stop ends it right away. Unsaved progress is lost.")];
    const index = step.index;
    actions = [
      {
        label: t("Force stop"),
        tone: "danger",
        safe: false,
        onClick: () => void closeFrom(index, true),
      },
      cancel,
    ];
  } else {
    title = t("PlayCounter can't stop {{gameName}}", { gameName });
    body = [
      t(
        "It may run as administrator or be protected by anti-cheat. Close it in the game.",
      ),
    ];
    actions = [
      { label: t("OK"), tone: "primary", safe: true, onClick: onClose },
    ];
  }
  return { step, title, body, actions };
}

/** Closes running games from My Games (useCloseGameSteps). The safe button
 *  has the focus at every step, so a stray A / Cross closes nothing. */
export function CloseGameDialog({
  sessions,
  nextGameName,
  onStart,
  onClose,
}: {
  sessions: ActiveSession[];
  nextGameName?: string;
  onStart?: () => void;
  onClose: () => void;
}) {
  const { step, title, body, actions } = useCloseGameSteps({
    sessions,
    nextGameName,
    onStart,
    onClose,
  });
  const footerRef = useRef<HTMLDivElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    selectControllerItem(
      footerRef.current?.querySelector<HTMLElement>("[data-autofocus]"),
    );
  }, [step.kind]);

  return (
    <Modal
      size="sm"
      labelId="close-game-dialog-title"
      eyebrow={t("My Games")}
      title={title}
      icon={step.kind === "closing" ? Loader2 : Square}
      iconSpin={step.kind === "closing"}
      onClose={onClose}
      footer={
        // One full-width row per button: the labels are long in some languages.
        <div ref={footerRef} className="grid gap-2">
          {actions.map((action) => (
            <Button
              key={action.label}
              data-controller-item="dialog-action"
              variant={action.tone}
              data-autofocus={action.safe ? true : undefined}
              onClick={action.onClick}
            >
              {action.label}
            </Button>
          ))}
        </div>
      }
    >
      {body.map((paragraph, index) => (
        <p
          key={paragraph}
          className={
            index === 0
              ? "text-sm leading-6 text-text-muted"
              : "mt-2 text-sm leading-6 text-text-muted"
          }
        >
          {paragraph}
        </p>
      ))}
    </Modal>
  );
}
