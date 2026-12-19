import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { createExeCache } from "./exeCache";

/* Product name and publisher from an executable's version info, read on this
   PC only. Budget up to 1 KiB per path on average for three short labels. */

export type ExeDetails = {
  productName?: string;
  fileDescription?: string;
  companyName?: string;
};

const cache = createExeCache(
  (exePath) => invoke<ExeDetails>("get_exe_details", { exePath }),
  1024,
  1024 * 1024,
  (details) =>
    (details.productName?.length ?? 0) +
    (details.fileDescription?.length ?? 0) +
    (details.companyName?.length ?? 0),
);

export const loadExeDetails = cache.load;

/** Details already read for a path, without waiting. */
export function peekExeDetails(exePath: string | null | undefined) {
  return exePath ? cache.peek(exePath) : null;
}

export function useExeDetails(exePath: string | null | undefined) {
  const [details, setDetails] = useState(() => peekExeDetails(exePath));
  useEffect(() => {
    let cancelled = false;
    setDetails(peekExeDetails(exePath));
    if (!exePath) return;
    void loadExeDetails(exePath).then((next) => {
      if (!cancelled) setDetails(next);
    });
    return () => {
      cancelled = true;
    };
  }, [exePath]);
  return details;
}

function clean(value: string | undefined) {
  const text = value?.replace(/[®™©]/g, "").replace(/\s+/g, " ").trim();
  return text || null;
}

/**
 * The name people know the program by, if the file declares one. The
 * description is the most precise ("PostgreSQL Server", "Windows Explorer")
 * where the product is a suite ("PostgreSQL", "Windows Operating System"),
 * unless it only repeats the file name.
 */
export function exeProductName(details: ExeDetails | null, exeName?: string) {
  const description = clean(details?.fileDescription);
  const product = clean(details?.productName);
  const stem = exeName?.replace(/\.exe$/i, "").toLowerCase();
  if (description && description.toLowerCase() !== stem) return description;
  return product ?? description;
}

export function exePublisher(details: ExeDetails | null) {
  return clean(details?.companyName);
}
