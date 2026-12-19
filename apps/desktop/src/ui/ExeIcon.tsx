import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { createExeCache } from "./exeCache";

// Rust requests 32px icons. Even 512 incompressible 32x32 RGBA PNGs
// (roughly 5.5 KiB each as base64) fit in an 8 MiB UTF-16 budget.
const { load: loadExeIcon } = createExeCache(
  async (exePath) => {
    const png = await invoke<string>("get_exe_icon", { exePath });
    return `data:image/png;base64,${png}`;
  },
  512,
  8 * 1024 * 1024,
  (url) => url.length,
);

export function ExeIcon({
  exePath,
  className,
  fallback = null,
}: {
  exePath: string | null;
  className?: string;
  fallback?: ReactNode;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    if (!exePath) return;
    void loadExeIcon(exePath).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [exePath]);

  if (!src) return <>{fallback}</>;
  return <img src={src} alt="" className={className} />;
}
