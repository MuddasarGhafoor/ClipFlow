import { useCallback, useState } from "react";

export type ViewMode = "grid" | "list";

/**
 * Grid or list, remembered per screen. Each tab keeps its own preference —
 * a wall of playlist cards and a dense phase table suit different jobs.
 */
export function useViewMode(key: string, fallback: ViewMode = "grid") {
  const storageKey = `clipflow.view.${key}`;

  const [mode, setMode] = useState<ViewMode>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved === "grid" || saved === "list" ? saved : fallback;
    } catch {
      return fallback;
    }
  });

  const change = useCallback(
    (next: ViewMode) => {
      setMode(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // A private-mode browser without storage is not worth failing over.
      }
    },
    [storageKey],
  );

  return [mode, change] as const;
}
