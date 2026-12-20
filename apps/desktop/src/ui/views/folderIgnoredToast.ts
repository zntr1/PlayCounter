import type { Toast } from "../../store";
import { getT } from "../../i18n";
import { gameFolderName } from "@playcounter/core/library/genericExeLinks";

const t = getT("discovered");

/** Only one folder's Game.exe was ignored; nothing was reported. */
export function notifyFolderIgnored(
  exeName: string,
  folder: string,
  addToast: (toast: Omit<Toast, "id">) => void,
) {
  const folderName = gameFolderName(folder) ?? folder;
  addToast({
    tone: "success",
    title: t("{{exeName}} ignored in {{folderName}}", { exeName, folderName }),
    detail: t(
      "Ignored only in this folder on this PC. Other games with this file name stay unaffected, and nothing was reported.",
    ),
  });
}
