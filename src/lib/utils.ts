import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

import type { ContentStatus, ContentType, PhaseStatus } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ------------------------------------------------------------- labels

export const STATUS_ORDER: ContentStatus[] = [
  "pending",
  "ready",
  "scheduled",
  "published",
  "cancelled",
];

export const STATUS_META: Record<
  ContentStatus,
  { label: string; color: string; hint: string }
> = {
  pending: {
    label: "Pending",
    color: "#d97706",
    hint: "Not finished - something is still missing",
  },
  ready: {
    label: "Ready",
    color: "#14b8a6",
    hint: "Everything done, waiting to go up",
  },
  scheduled: {
    label: "Scheduled",
    color: "#a855f7",
    hint: "On YouTube, still private",
  },
  published: { label: "Published", color: "#16a34a", hint: "Live on YouTube" },
  cancelled: { label: "Cancelled", color: "#ef4444", hint: "Dropped" },
};

/** On YouTube one way or another. */
export const DONE_STATUSES: ContentStatus[] = ["scheduled", "published"];
export const OPEN_STATUSES: ContentStatus[] = ["pending", "ready"];

/**
 * Published and cancelled items are finished with - they archive themselves
 * and only come back when "Show archived" is on. Everything else is live work.
 */
export const LIVE_STATUSES: ContentStatus[] = ["pending", "ready", "scheduled"];
export const SELF_ARCHIVING_STATUSES: ContentStatus[] = ["published", "cancelled"];

export const PHASE_STATUS_META: Record<PhaseStatus, { label: string; color: string }> = {
  upcoming: { label: "Upcoming", color: "#8b91a1" },
  active: { label: "Active", color: "#22c55e" },
  completed: { label: "Completed", color: "#6366f1" },
};

/** The same rule the backend applies: dates decide, nobody types it in. */
export function phaseStatusFor(startDate: string, endDate: string): PhaseStatus {
  const today = todayISO();
  if (endDate < today) return "completed";
  if (startDate > today) return "upcoming";
  return "active";
}

export const TYPE_META: Record<ContentType, { label: string; short: string }> = {
  short: { label: "Short", short: "S" },
  video: { label: "Video", short: "V" },
};

export const ACCENTS: Record<string, string> = {
  indigo: "#6366f1",
  violet: "#8b5cf6",
  blue: "#3b82f6",
  cyan: "#06b6d4",
  emerald: "#059669",
  amber: "#d97706",
  rose: "#e11d48",
  slate: "#475569",
};

// --------------------------------------------------------- date/time

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function todayISO(): string {
  return toISODate(new Date());
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Parse a YYYY-MM-DD string as a local date (never UTC-shifted). */
export function fromISODate(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function addDays(value: string, days: number): string {
  const d = fromISODate(value);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round(
    (fromISODate(b).getTime() - fromISODate(a).getTime()) / 86_400_000,
  );
}

export function formatDate(value?: string | null, style: "short" | "long" = "short") {
  if (!value) return "-";
  const d = fromISODate(value.slice(0, 10));
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, {
    day: "2-digit",
    month: style === "long" ? "long" : "short",
    year: "numeric",
  });
}

export function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "13:00" → "1:00 PM". Stored times stay 24-hour; only display changes. */
export function formatTime(value?: string | null) {
  if (!value) return "-";
  const [h, m] = value.slice(0, 5).split(":");
  const hour = Number(h);
  if (Number.isNaN(hour)) return value;
  const suffix = hour < 12 ? "AM" : "PM";
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve}:${m ?? "00"} ${suffix}`;
}

export function relativeDay(value?: string | null): string {
  if (!value) return "";
  const diff = daysBetween(todayISO(), value.slice(0, 10));
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff > 1) return `in ${diff} days`;
  return `${Math.abs(diff)} days ago`;
}

/** Monday-first weekday index, matching the backend's day mask. */
export function weekdayIndex(value: string): number {
  return (fromISODate(value).getDay() + 6) % 7;
}

export function maskToDays(mask: number): string {
  if (mask === 127) return "Every day";
  const on = WEEKDAYS.filter((_, i) => mask & (1 << i));
  if (on.length === 0) return "No days";
  if (on.length === 5 && mask === 0b0011111) return "Weekdays";
  if (on.length === 2 && mask === 0b1100000) return "Weekends";
  return on.join(", ");
}

// ------------------------------------------------------------- misc

export function pct(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((done / total) * 100));
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function splitTags(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const t = part.trim();
    if (t && !out.some((e) => e.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out;
}

/** YouTube caps descriptions at 5000 and the tag field at 500 characters. */
/** Markers the backend swaps for an item's own details on save. */
export const FILL_HINT =
  "{number}, {title}, {series}, {phase} and {type} are filled in when you save.";

export const LIMITS = { title: 100, description: 5000, tags: 500 };

export function downloadFileName(prefix: string, ext: string) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `${prefix}-${stamp}.${ext}`;
}
