import {
  Download,
  FolderInput,
  FolderOpen,
  RotateCcw,
  Trash2,
  Upload,
} from "lucide-react";
import { useState } from "react";
import type { AddPreview } from "../../../account/addPreview";
import { addBackupToLibrary } from "../../../account/runtime";
import { useAccount } from "../../../account/session";
import { exportLocalData, importLocalData } from "../../../backup";
import { getT } from "../../../i18n";
import { useAppStore } from "../../../store";
import { AddLibraryQuestion } from "../../account/AddLibraryQuestion";
import { offDuringVisitText, useVisiting } from "../../account/VisitParts";
import { Button, Modal } from "../../primitives";
import { ResetPlayCounterDialog } from "../../ResetPlayCounterDialog";
import { ResetSettingsDialog } from "../../ResetSettingsDialog";
import { SettingsRow, type SettingsRowProps } from "./SettingsKit";
import { formatError, setSettingsOp, useSettingsOps } from "./settingsOps";

const t = getT("settings");
const accountsT = getT("accounts");

export function ExportDataRow({ level, disabled: off }: SettingsRowProps) {
  const visiting = useVisiting();
  const disabled = off || visiting;
  const exporting = useSettingsOps((state) => state.exporting);
  const addToast = useAppStore((state) => state.addToast);

  async function handleExport() {
    setSettingsOp({ exporting: true });
    try {
      const result = await exportLocalData();
      if ("cancelled" in result) return;
      addToast({
        tone: "success",
        title: t("Backup exported"),
        detail: result.path,
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Export failed"),
        detail: formatError(error),
      });
    } finally {
      setSettingsOp({ exporting: false });
    }
  }

  return (
    <SettingsRow
      id="exportData"
      dataTour="settings-backup-export"
      level={level}
      disabled={disabled}
      title={t("Export data")}
      description={
        visiting
          ? offDuringVisitText()
          : t(
              "Save your history, notes, playthroughs, shelves, game cache, and settings to a JSON file you can copy to another PC.",
            )
      }
      control={
        <Button
          icon={Download}
          data-controller-ignore=""
          loading={exporting}
          disabled={disabled}
          onClick={() => void handleExport()}
        >
          {t("Export")}
        </Button>
      }
    />
  );
}

export function ImportDataRow({ level, disabled: off }: SettingsRowProps) {
  const visiting = useVisiting();
  const disabled = off || visiting;
  const importing = useSettingsOps((state) => state.importing);
  const addToast = useAppStore((state) => state.addToast);
  const [confirming, setConfirming] = useState(false);
  // With an account the file is added to the library, which is the
  // account's: nothing is replaced (docs/account-merge-plan.md).
  const signedIn = useAccount((state) => state.session !== null);
  /** What the file would add, shown before anything changes. */
  const [adding, setAdding] = useState<{
    preview: AddPreview;
    answer: (yes: boolean) => void;
  } | null>(null);

  async function handleImport() {
    setSettingsOp({ importing: true });
    try {
      const result =
        (await addBackupToLibrary(
          ({ preview }) =>
            new Promise<boolean>((resolve) =>
              setAdding({
                preview,
                answer: (yes) => {
                  setAdding(null);
                  resolve(yes);
                },
              }),
            ),
        )) ??
        // No account on this PC: the file replaces what is here.
        (await importLocalData());
      if ("cancelled" in result) return;
      // On success the window reloads, so this toast is best-effort.
      addToast({
        tone: "success",
        title: t("Backup imported"),
        detail: t("{{sessions}} sessions restored. Reloading…", {
          sessions: result.sessions,
        }),
      });
    } catch (error) {
      addToast({
        tone: "error",
        title: t("Import failed"),
        detail: formatError(error),
      });
    } finally {
      setSettingsOp({ importing: false });
    }
  }

  return (
    <>
      <SettingsRow
        id="importData"
        dataTour="settings-backup-import"
        level={level}
        disabled={disabled}
        title={t("Import data")}
        description={
          visiting
            ? offDuringVisitText()
            : signedIn
              ? t(
                  "Add a backup file to your library. Nothing is replaced, and your current data is backed up automatically first.",
                )
              : t(
                  "Replace all local data with a backup file. Your current data is backed up automatically first.",
                )
        }
        control={
          <Button
            icon={Upload}
            data-controller-ignore=""
            loading={importing}
            disabled={disabled}
            onClick={() => setConfirming(true)}
          >
            {t("Import")}
          </Button>
        }
      />
      {confirming ? (
        <Modal
          size="sm"
          labelId="import-data-dialog-title"
          eyebrow={t("Settings")}
          title={t("Import backup?")}
          icon={FolderInput}
          onClose={() => setConfirming(false)}
          footer={
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {t("Cancel")}
              </Button>
              <Button
                variant="primary"
                icon={FolderOpen}
                data-controller-ignore=""
                onClick={() => {
                  setConfirming(false);
                  void handleImport();
                }}
              >
                {t("Choose file")}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-6 text-text-muted">
            {signedIn
              ? t(
                  "This adds what the backup file has and your library lacks, here and in your account. Nothing is replaced or deleted. You see what is added before anything changes.",
                )
              : t(
                  "This replaces your current play history, game cache, and settings with the contents of the backup file. Your current data is saved to a backup file first, and PlayCounter reloads when the import finishes.",
                )}
          </p>
        </Modal>
      ) : null}
      {adding ? (
        <AddBackupDialog preview={adding.preview} answer={adding.answer} />
      ) : null}
    </>
  );
}

/** What a backup file would add to the library, before anything changes. */
function AddBackupDialog({
  preview,
  answer,
}: {
  preview: AddPreview;
  answer: (yes: boolean) => void;
}) {
  const nothing =
    preview.games.length === 0 &&
    preview.after.games === preview.before.games &&
    preview.after.sessions === preview.before.sessions &&
    preview.after.playtimeSeconds === preview.before.playtimeSeconds;
  return (
    <Modal
      size="lg"
      labelId="add-backup-dialog-title"
      eyebrow={t("Settings")}
      title={accountsT("Add this backup to your library")}
      icon={FolderInput}
      onClose={() => answer(false)}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {nothing ? null : (
            <span className="mr-auto text-[12.5px] text-text-faint">
              {accountsT("Your library is saved to a backup file first.")}
            </span>
          )}
          <Button variant="ghost" onClick={() => answer(false)}>
            {t("Cancel")}
          </Button>
          {nothing ? null : (
            <Button
              variant="primary"
              data-autofocus
              data-controller-ignore=""
              onClick={() => answer(true)}
            >
              {accountsT("Add to my library")}
            </Button>
          )}
        </div>
      }
    >
      <p className="mb-4 leading-6 text-text-muted">
        {nothing
          ? accountsT("This file has nothing your library lacks.")
          : accountsT(
              "Nothing in your library is replaced or deleted. What is added also goes to your account.",
            )}
      </p>
      <AddLibraryQuestion
        preview={preview}
        from={accountsT("From this file")}
      />
    </Modal>
  );
}

export function ResetSettingsRow({ level, disabled }: SettingsRowProps) {
  const blocked = useSettingsOps(
    (state) =>
      state.startupSyncing ||
      state.importing ||
      state.exporting ||
      state.installingUpdate,
  );
  const addToast = useAppStore((state) => state.addToast);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <SettingsRow
        id="resetSettings"
        level={level}
        disabled={disabled}
        title={t("Restore default settings")}
        description={t(
          "Reset app preferences while keeping your games, play history, and backup preferences.",
        )}
        control={
          <Button
            icon={RotateCcw}
            disabled={disabled || blocked}
            onClick={() => setConfirming(true)}
          >
            {t("Reset settings")}
          </Button>
        }
      />
      {confirming ? (
        <ResetSettingsDialog
          onCancel={() => setConfirming(false)}
          onReset={() => {
            setConfirming(false);
            addToast({
              tone: "success",
              title: t("Settings reset"),
              detail: t("Default app settings have been restored."),
            });
          }}
        />
      ) : null}
    </>
  );
}

export function ResetAllRow({ level, disabled: off }: SettingsRowProps) {
  // A reset would erase the owner's PlayCounter waiting aside.
  const visiting = useVisiting();
  const disabled = off || visiting;
  const blocked = useSettingsOps(
    (state) => state.importing || state.exporting || state.installingUpdate,
  );
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <SettingsRow
        id="resetAll"
        level={level}
        disabled={disabled}
        title={t("Start over")}
        description={
          visiting
            ? offDuringVisitText()
            : t(
                "Clear your library, history, and app settings, then restart PlayCounter. Your backup files are preserved.",
              )
        }
        control={
          <Button
            variant="danger"
            icon={Trash2}
            disabled={disabled || blocked}
            onClick={() => setConfirming(true)}
          >
            {t("Reset PlayCounter")}
          </Button>
        }
      />
      {confirming ? (
        <ResetPlayCounterDialog onCancel={() => setConfirming(false)} />
      ) : null}
    </>
  );
}
