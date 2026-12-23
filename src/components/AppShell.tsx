import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarDays,
  CloudUpload,
  CheckCircle2,
  Download,
  LayoutDashboard,
  Library,
  Lock,
  Moon,
  Repeat,
  Search,
  Settings as SettingsIcon,
  Sun,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import logo from "../assets/logo.svg";
import { api } from "../lib/api";
import { useApp } from "../lib/app-context";
import { cn, STATUS_META, TYPE_META } from "../lib/utils";
import { ExportDialog } from "./ExportDialog";
import { Button } from "./ui";

/**
 * `isActive` matches on the path, so Library needs its own test - every
 * `/library/<tab>` should keep the one nav item lit.
 */
const NAV = [
  {
    to: "/",
    label: "Home",
    icon: LayoutDashboard,
    isActive: (path: string) => path === "/",
  },
  {
    to: "/upload",
    label: "Upload",
    icon: CloudUpload,
    isActive: (path: string) => path.startsWith("/upload"),
  },
  {
    to: "/calendar",
    label: "Calendar",
    icon: CalendarDays,
    isActive: (path: string) => path.startsWith("/calendar"),
  },
  {
    to: "/library/content",
    label: "Library",
    icon: Library,
    isActive: (path: string) => path.startsWith("/library"),
  },
  {
    to: "/reports",
    label: "Reports",
    icon: BarChart3,
    isActive: (path: string) => path.startsWith("/reports"),
  },
  {
    to: "/settings",
    label: "Settings",
    icon: SettingsIcon,
    isActive: (path: string) => path.startsWith("/settings"),
  },
];

/**
 * Leave the channel now, not when the backend gets back to us. Writing the
 * current channel to null swaps the whole app over to the picker on this
 * render, which also unmounts every channel-scoped query - waiting on the
 * round trip first left the old screen up while its queries failed one by
 * one against a database that was already closing.
 */
export function useSwitchChannel() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.setQueryData(["channel", "current"], null);
    api.closeChannel().catch(() => undefined);
    // Nothing is evicted here on purpose: the picker's own query is already in
    // flight by now, and clearing the cache underneath it leaves it pending for
    // ever. Opening a channel wipes the cache, which is the moment that matters.
  };
}

export function Sidebar() {
  const { pathname } = useLocation();
  const switchChannel = useSwitchChannel();
  const [exportOpen, setExportOpen] = useState(false);
  const { data: channel } = useQuery({
    queryKey: ["channel", "current"],
    queryFn: api.currentChannel,
    staleTime: Infinity,
  });

  return (
    <aside className="flex w-48 shrink-0 flex-col border-r border-border bg-surface">
      <div className="flex h-12 items-center gap-2.5 border-b border-border px-3">
        <img
          src={logo}
          alt=""
          className="h-7 w-7 shrink-0 rounded-md"
        />
        <div className="min-w-0 leading-tight">
          <p className="text-[13px] font-semibold">ClipFlow</p>
          {/* The channel you are inside - the app is otherwise identical. */}
          <p
            className="mt-1 truncate text-[10px] uppercase tracking-wide text-fg-subtle"
            title={channel?.name}
          >
            {channel?.name ?? "Content manager"}
          </p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-2">
        {NAV.map(({ to, label, icon: Icon, isActive }) => (
          <Link
            key={to}
            to={to}
            className={cn(
              "mb-0.5 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors",
              isActive(pathname)
                ? "bg-accent-soft font-medium text-accent"
                : "text-fg-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            <Icon size={16} className="shrink-0" />
            <span className="flex-1">{label}</span>
          </Link>
        ))}
      </nav>

      {/* The foot of the sidebar: reachable from any page, nothing else. */}
      <Button size="sm" className="justify-center m-2" onClick={() => setExportOpen(true)}>
        <Download size={13} /> Export
      </Button>

      <div className="flex flex-col gap-1.5 border-t border-border p-2">
        <Button
          size="sm"
          variant="ghost"
          className="justify-center"
          title="Pick a different channel"
          onClick={switchChannel}
        >
          <Repeat size={13} /> Switch Channel
        </Button>
      </div>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
    </aside>
  );
}

/** Search with results attached under the field - never a floating panel. */
export function GlobalSearch() {
  const [term, setTerm] = useState("");
  const [focused, setFocused] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setFocused(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  useEffect(() => {
    setTerm("");
    setFocused(false);
  }, [location.pathname]);

  const { data } = useQuery({
    queryKey: ["search", term],
    queryFn: () => api.listContent({ search: term, limit: 8 }),
    enabled: term.trim().length > 0,
  });

  const results = data?.items ?? [];
  const open = focused && term.trim().length > 0;

  return (
    <div ref={ref} className="relative w-72">
      <div className="flex h-8 items-center gap-2 rounded-md border border-border bg-surface px-2.5">
        <Search size={14} className="shrink-0 text-fg-subtle" />
        <input
          ref={inputRef}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onFocus={() => setFocused(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && term.trim()) {
              navigate(`/library/content?q=${encodeURIComponent(term.trim())}`);
              setFocused(false);
            }
            if (e.key === "Escape") setFocused(false);
          }}
          placeholder="Search content"
          className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-subtle"
        />
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-md border border-border bg-elevated shadow-lg">
          {results.length === 0 ? (
            <p className="px-3 py-3 text-[12px] text-fg-muted">No matches.</p>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  navigate(`/library/content?open=${item.id}`);
                  setFocused(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-2"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: STATUS_META[item.status].color }}
                />
                <span className="w-9 shrink-0 text-[11px] tabular-nums text-fg-subtle">
                  {TYPE_META[item.contentType].short}
                  {item.contentNumber}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px]">
                  {item.title || "Untitled"}
                </span>
              </button>
            ))
          )}
          {results.length > 0 && (
            <button
              onClick={() => {
                navigate(`/library/content?q=${encodeURIComponent(term.trim())}`);
                setFocused(false);
              }}
              className="w-full border-t border-border px-3 py-1.5 text-left text-[11px] text-accent hover:bg-surface-2"
            >
              See all results
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function TopBar({ title, actions }: { title: string; actions?: React.ReactNode }) {
  const { settings, setSetting, lock } = useApp();
  const dark = settings.theme === "dark";

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-4">
      <h1 className="text-[14px] font-semibold">{title}</h1>
      <div className="flex-1" />
      <GlobalSearch />
      {actions}
      <Button
        variant="ghost"
        size="icon"
        title={dark ? "Switch to light theme" : "Switch to dark theme"}
        onClick={() => setSetting("theme", dark ? "light" : "dark")}
      >
        {dark ? <Sun size={16} /> : <Moon size={16} />}
      </Button>
      {settings.password_set === "true" && (
        <Button variant="ghost" size="icon" title="Lock now" onClick={lock}>
          <Lock size={16} />
        </Button>
      )}
    </header>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex flex-col gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismissToast(t.id)}
          className={cn(
            "animate-in pointer-events-auto flex max-w-sm items-center gap-2 rounded-lg border px-3.5 py-2.5 text-left text-[13px] shadow-lg",
            t.tone === "error"
              ? "border-[var(--danger)]/40 bg-[var(--danger)]/12 text-[var(--danger)]"
              : t.tone === "success"
                ? "border-[var(--ok)]/40 bg-[var(--ok)]/12 text-[var(--ok)]"
                : "border-border bg-elevated text-fg",
          )}
        >
          {t.tone === "success" && <CheckCircle2 size={15} />}
          {t.message}
        </button>
      ))}
    </div>
  );
}
