import { invoke } from "@tauri-apps/api/core";
import { useLayoutEffect, useRef } from "react";
import { appLanguage, getT } from "../i18n";
import { useAppStore } from "../store";
import type { InstallProgress, RequiredNotice } from "../updater";
import { useVisiting } from "./account/VisitParts";
import { Button, Modal } from "./primitives";
import { formatInstallProgress, installShare } from "./UpdateNotice";

const t = getT("shell");

const WEBSITE_URL = "https://playcounter.app/";
const ignoreClose = () => undefined;

/** docs/release-notes.md, "Required": the window for an update a player has
 *  to install. It has no x and ignores Escape; only a failed update offers a
 *  way past it. */
export function RequiredUpdateDialog({
  installedVersion,
  version,
  notice,
  installing,
  progress,
  failed,
  onInstall,
  onPostpone,
}: {
  installedVersion: string | null;
  version: string;
  notice: RequiredNotice;
  installing: boolean;
  progress: InstallProgress | null;
  failed: boolean;
  onInstall: () => void;
  onPostpone: () => void;
}) {
  // Installing starts PlayCounter again, and a new start ends a visit.
  const visiting = useVisiting();
  const addToast = useAppStore((state) => state.addToast);
  const actionsRef = useRef<HTMLDivElement>(null);
  const own = notice[appLanguage()];
  const title =
    own?.title ?? notice.en?.title ?? t("Important security update");
  const text =
    own?.text ??
    notice.en?.text ??
    t(
      "Your version has a security hole, and this update closes it. PlayCounter restarts afterwards. Your games and playtime stay as they are.",
    );
  const share = installShare(progress);

  // The buttons change with each step. Focus follows them, or it would fall
  // back to the page behind the window.
  useLayoutEffect(() => {
    const actions = actionsRef.current;
    if (!actions) return;
    (
      actions.querySelector<HTMLElement>("[data-autofocus]") ??
      actions.closest<HTMLElement>('[role="dialog"]')
    )?.focus();
  }, [installing, failed]);

  function download() {
    invoke("open_external_url", { url: WEBSITE_URL }).catch((error) =>
      addToast({
        tone: "error",
        title: t("Could not open {{label}}", {
          label: t("PlayCounter website"),
        }),
        detail: error instanceof Error ? error.message : String(error),
      }),
    );
  }

  return (
    <Modal
      labelId="required-update-title"
      title={title}
      onClose={ignoreClose}
      closeOnBackdrop={false}
      className="max-w-[420px] text-center"
      bodyClassName="p-0 sm:p-0"
      header={<></>}
    >
      <div data-required-update>
        <div className="bg-[radial-gradient(ellipse_70%_90%_at_50%_0,rgb(var(--color-accent)/0.17),transparent)] px-9 pt-[30px]">
          <img
            src={
              installing
                ? "/brand/playcounter-loader.svg"
                : "/brand/playcounter-loader-static.svg"
            }
            alt=""
            className="mx-auto mb-4 block w-[124px]"
          />
          <h2
            id="required-update-title"
            className="text-balance break-words text-[23px] font-bold leading-[1.3] text-text"
          >
            {title}
          </h2>
          {failed ? null : (
            <p className="mt-2.5 text-balance break-words leading-[1.65] text-text-muted">
              {text}
            </p>
          )}
          {visiting && !installing ? (
            <p className="mt-2.5 text-balance text-sm text-text-muted">
              {t(
                "Installing this update will end guest mode and restart PlayCounter.",
              )}
            </p>
          ) : null}
        </div>
        <div
          ref={actionsRef}
          data-modal-footer
          className="grid gap-3 px-9 pb-[26px] pt-6"
        >
          {installing ? (
            <div className="text-[12.5px] text-text-muted">
              <div
                aria-hidden="true"
                className="h-1.5 overflow-hidden rounded-full bg-border/70"
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-200"
                  style={{ width: `${share ?? 0}%` }}
                />
              </div>
              <div className="mt-2 tabular-nums first-letter:uppercase">
                {formatInstallProgress(progress)}
              </div>
            </div>
          ) : failed ? (
            <>
              <div
                role="alert"
                className="rounded-lg border border-danger-border bg-danger-tint px-3 py-2.5 text-left text-[13px] text-text"
              >
                <b className="block font-semibold text-danger">
                  {t("The update didn't work")}
                </b>
                {t(
                  "Check your internet connection and try again, or download it yourself.",
                )}
              </div>
              <Button
                variant="primary"
                data-autofocus
                onClick={onInstall}
                className="rounded-[9px] py-3 text-[15px] font-semibold"
              >
                {t("Try again")}
              </Button>
              <div className="flex flex-wrap gap-2 [&>button]:flex-auto">
                <Button variant="secondary" onClick={download}>
                  {t("Download it yourself")}
                </Button>
                <Button variant="ghost" onClick={onPostpone}>
                  {t("Continue for now")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button
                variant="primary"
                data-autofocus
                onClick={onInstall}
                className="rounded-[9px] py-3 text-[15px] font-semibold"
              >
                {t("Update now")}
              </Button>
              {installedVersion ? (
                <div className="text-[12.5px] text-text-muted">
                  {`${installedVersion} → ${version}`}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
