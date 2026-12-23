import { useQuery, useQueryClient } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api, errorMessage } from "./api";
import type { Settings } from "./types";
import { ACCENTS } from "./utils";

// ------------------------------------------------------------- toasts

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
}

interface AppContextValue {
  settings: Settings;
  setSetting: (key: string, value: string) => Promise<void>;
  refreshSettings: () => void;
  toasts: Toast[];
  notify: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
  copy: (value: string, label?: string) => Promise<void>;
  /** The open channel's settings are in, so its lock is known. */
  ready: boolean;
  locked: boolean;
  lock: () => void;
  unlock: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  accent: "indigo",
  density: "comfortable",
  default_content_type: "short",
  default_status: "pending",
  auto_lock_minutes: "0",
  notifications_enabled: "true",
  password_set: "false",
};

export function AppProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [toasts, setToasts] = useState<Toast[]>([]);
  /** The channel whose password has been given, or that never needed one. */
  const [unlockedFor, setUnlockedFor] = useState<string | null>(null);
  const toastId = useRef(0);

  const { data: channel } = useQuery({
    queryKey: ["channel", "current"],
    queryFn: api.currentChannel,
    staleTime: Infinity,
  });
  const channelId = channel?.id ?? null;

  // Every channel has its own settings, so they are cached per channel too.
  const settingsQuery = useQuery({
    queryKey: ["settings", channelId],
    queryFn: api.getSettings,
    staleTime: 60_000,
    enabled: channelId !== null,
  });

  // The channel picker has no settings of its own: it keeps the look of the
  // channel you just left.
  const lastSettings = useRef<Settings>({});
  if (settingsQuery.data) lastSettings.current = settingsQuery.data;
  const settings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, ...(settingsQuery.data ?? lastSettings.current) }),
    [settingsQuery.data],
  );

  const ready = settingsQuery.data !== undefined || settingsQuery.isError;
  const hasPassword = settingsQuery.data?.password_set === "true";
  const locked = hasPassword && unlockedFor !== channelId;

  // A channel opened without a password stays open when one is set from
  // inside. Leaving a channel locks it again.
  useEffect(() => {
    if (channelId === null) setUnlockedFor(null);
    else if (settingsQuery.data && !hasPassword) setUnlockedFor(channelId);
  }, [channelId, settingsQuery.data, hasPassword]);

  const notify = useCallback((message: string, tone: Toast["tone"] = "info") => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(
      () => setToasts((prev) => prev.filter((t) => t.id !== id)),
      tone === "error" ? 6000 : 2800,
    );
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const setSetting = useCallback(
    async (key: string, value: string) => {
      try {
        await api.setSetting(key, value);
        queryClient.setQueryData<Settings>(["settings", channelId], (prev) => ({
          ...(prev ?? {}),
          [key]: value,
        }));
      } catch (err) {
        notify(errorMessage(err), "error");
      }
    },
    [queryClient, notify, channelId],
  );

  const copy = useCallback(
    async (value: string, label = "Copied") => {
      if (!value) {
        notify("Nothing to copy", "error");
        return;
      }
      try {
        await writeText(value);
        notify(label, "success");
      } catch {
        // Browser preview (outside Tauri) falls back to the web clipboard.
        try {
          await navigator.clipboard.writeText(value);
          notify(label, "success");
        } catch (err) {
          notify(errorMessage(err), "error");
        }
      }
    },
    [notify],
  );

  // The theme is light or dark and nothing else - the app never follows the OS.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", settings.theme === "dark");
  }, [settings.theme]);

  // Databases written before "match system" was dropped still hold it. Resolve
  // it once, against what the OS says at that moment, and write the answer back.
  useEffect(() => {
    if (!settingsQuery.data) return;
    if (settings.theme === "light" || settings.theme === "dark") return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    void setSetting("theme", dark ? "dark" : "light");
  }, [settingsQuery.data, settings.theme, setSetting]);

  useEffect(() => {
    const hex = ACCENTS[settings.accent] ?? ACCENTS.indigo;
    document.documentElement.style.setProperty("--accent", hex);
    document.documentElement.classList.toggle(
      "density-compact",
      settings.density === "compact",
    );
  }, [settings.accent, settings.density]);

  // Auto-lock after inactivity, when a password is set.
  useEffect(() => {
    const minutes = Number(settings.auto_lock_minutes ?? 0);
    if (!minutes || settings.password_set !== "true") return;
    let timer = window.setTimeout(() => setUnlockedFor(null), minutes * 60_000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setUnlockedFor(null), minutes * 60_000);
    };
    const events = ["mousemove", "keydown", "mousedown", "wheel"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [settings.auto_lock_minutes, settings.password_set]);

  const value = useMemo<AppContextValue>(
    () => ({
      settings,
      setSetting,
      refreshSettings: () =>
        void queryClient.invalidateQueries({ queryKey: ["settings"] }),
      toasts,
      notify,
      dismissToast,
      copy,
      ready,
      locked,
      lock: () => setUnlockedFor(null),
      unlock: () => setUnlockedFor(channelId),
    }),
    [settings, setSetting, queryClient, toasts, notify, dismissToast, copy, ready, locked, channelId],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
