import type { EmulatorMapping } from "./emulators/types";
import { adapterFor } from "./emulators/registry";
import {
  isAbsoluteWindowsPath,
  launchErrorKind,
  launchFileBaseName,
  type LaunchErrorKind,
  type LaunchPathStatus,
} from "./gameLaunch";

export type EmulatorBinaryEntry = {
  emulatorId: string;
  exePath: string;
  setAt: string;
};

export type EmulatorLaunchTarget = {
  contentKey: string;
  emulatorId: string;
  filePath: string;
  setAt: string;
};

export type EmulatorLaunchCandidate = EmulatorLaunchTarget & {
  displayName: string;
};

export type EmulatorLaunchOutcome =
  | { kind: "spawned"; pid?: number }
  | { kind: "hostRunning"; instanceCount: number }
  | { kind: "busy" };

export function resolveEmulatorBinary(
  emulatorId: string,
  auto: ReadonlyMap<string, EmulatorBinaryEntry>,
  manual: ReadonlyMap<string, EmulatorBinaryEntry>,
) {
  return manual.get(emulatorId) ?? auto.get(emulatorId);
}

export function resolveEmulatorLaunchTarget(
  contentKey: string,
  auto: ReadonlyMap<string, EmulatorLaunchTarget>,
  manual: ReadonlyMap<string, EmulatorLaunchTarget>,
) {
  return manual.get(contentKey) ?? auto.get(contentKey);
}

export function isValidEmulatorBinaryPath(
  emulatorId: string,
  path: string | null | undefined,
): path is string {
  if (!isAbsoluteWindowsPath(path)) return false;
  const baseName = launchFileBaseName(path).toLowerCase();
  return adapterFor(emulatorId)?.exeNames.includes(baseName) === true;
}

export function isValidEmulatorContentPath(
  emulatorId: string,
  path: string | null | undefined,
): path is string {
  if (!isAbsoluteWindowsPath(path)) return false;
  return (
    adapterFor(emulatorId)?.launch?.isValidContentFile(
      launchFileBaseName(path),
      path,
    ) === true
  );
}

export function emulatorTargetCompatibility(
  mapping: EmulatorMapping,
  filePath: string,
) {
  const adapter = adapterFor(mapping.emulatorId);
  if (
    !adapter?.launch ||
    !isValidEmulatorContentPath(mapping.emulatorId, filePath)
  ) {
    return { valid: false, reason: "unsupported-content-file" } as const;
  }
  return adapter.launch.validateTargetForMapping(mapping, {
    kind: "file",
    filePath,
  });
}

export function shouldForgetEmulatorPath(status: LaunchPathStatus) {
  return status === "missing" || status === "notAFile" || status === "invalid";
}

export function shouldForgetEmulatorOnLaunchError(error: unknown) {
  const kind = launchErrorKind(error);
  return kind === "notFound" || kind === "notAFile" || kind === "invalidPath";
}
