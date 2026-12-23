import type {
  ContentType,
  Phase,
  PhaseDayOverrideInput,
  PhaseSlotInput,
} from "./types";
import { addDays, daysBetween, weekdayIndex } from "./utils";

/** One column of the upload grid: a type and the time it goes out. */
export interface Column {
  contentType: ContentType;
  slotTime: string;
  /** The series this upload time belongs to, carried through an edit. */
  seriesId?: number | null;
}

/** A one-off upload on a single day, at a time the phase has no column for. */
export interface Extra {
  time: string;
  contentType: ContentType;
}

/** Cleared circles, keyed `date|columnIndex`. Everything else is on. */
export type OffSet = Set<string>;

export const cellKey = (date: string, index: number) => `${date}|${index}`;

/** Times handed out to new columns, in the order they are created. */
const TIME_LADDER = [
  "13:00",
  "18:00",
  "22:00",
  "09:00",
  "11:00",
  "16:00",
  "20:00",
  "07:00",
  "15:00",
  "23:00",
];

export function defaultTime(index: number): string {
  return TIME_LADDER[index] ?? `${String((6 + index) % 24).padStart(2, "0")}:00`;
}

/**
 * Columns for the given per-day counts, keeping the times already chosen.
 * Shorts come first, then videos — the order the grid reads left to right.
 */
export function buildColumns(
  shortsPerDay: number,
  videosPerDay: number,
  existing: Column[] = [],
): Column[] {
  const previous = (type: ContentType) => existing.filter((c) => c.contentType === type);
  const out: Column[] = [];
  let ladder = 0;

  for (const [type, count] of [
    ["short", Math.max(0, shortsPerDay)],
    ["video", Math.max(0, videosPerDay)],
  ] as const) {
    const kept = previous(type);
    for (let i = 0; i < count; i++) {
      out.push({
        contentType: type,
        slotTime: kept[i]?.slotTime ?? defaultTime(ladder),
        seriesId: kept[i]?.seriesId ?? null,
      });
      ladder++;
    }
  }
  return out;
}

/**
 * Carry cleared circles over to a new set of columns. They are keyed by column
 * position, and changing the per-day counts moves the columns: the second
 * Short has to stay the second Short, the first video the first video.
 */
export function remapOff(before: Column[], after: Column[], off: OffSet): OffSet {
  const nth = (cols: Column[], index: number) =>
    cols.slice(0, index).filter((c) => c.contentType === cols[index].contentType).length;
  const moved = new Map<number, number>();
  before.forEach((col, i) => {
    const rank = nth(before, i);
    const to = after.findIndex(
      (c, j) => c.contentType === col.contentType && nth(after, j) === rank,
    );
    if (to !== -1) moved.set(i, to);
  });

  const out: OffSet = new Set();
  for (const key of off) {
    const [day, index] = key.split("|");
    const to = moved.get(Number(index));
    if (to !== undefined) out.add(cellKey(day, to));
  }
  return out;
}

/** Every date in the phase, inclusive. Empty when the range is inverted. */
export function daysInRange(startDate: string, endDate: string): string[] {
  const span = daysBetween(startDate, endDate);
  if (Number.isNaN(span) || span < 0 || span > 730) return [];
  return Array.from({ length: span + 1 }, (_, i) => addDays(startDate, i));
}

/** "13:00=short" — always explicit, so nothing depends on matching by time. */
const encodeEntry = (time: string, contentType: ContentType) => `${time}=${contentType}`;

function parseEntry(entry: string): { time: string; contentType: ContentType | null } {
  const [time, kind] = entry.split("=").map((p) => p.trim());
  return {
    time,
    contentType: kind === "short" || kind === "video" ? kind : null,
  };
}

/**
 * Turn the grid into exception days. Only days that differ from the default
 * — every column on, nothing extra — produce a row.
 */
export function gridToOverrides(
  days: string[],
  columns: Column[],
  off: OffSet,
  extras: Record<string, Extra[]>,
  notes: Record<string, string>,
): PhaseDayOverrideInput[] {
  const out: PhaseDayOverrideInput[] = [];

  for (const day of days) {
    const on = columns.filter((_, i) => !off.has(cellKey(day, i)));
    const dayExtras = extras[day] ?? [];
    const note = notes[day] ?? "";
    const untouched =
      on.length === columns.length && dayExtras.length === 0 && note.trim() === "";
    if (untouched) continue;

    const entries = [
      ...on.map((c) => encodeEntry(c.slotTime, c.contentType)),
      ...dayExtras.map((e) => encodeEntry(e.time, e.contentType)),
    ].sort();

    out.push({
      day,
      shorts:
        on.filter((c) => c.contentType === "short").length +
        dayExtras.filter((e) => e.contentType === "short").length,
      videos:
        on.filter((c) => c.contentType === "video").length +
        dayExtras.filter((e) => e.contentType === "video").length,
      times: entries.join(", "),
      note,
    });
  }
  return out;
}

export interface GridState {
  columns: Column[];
  off: OffSet;
  extras: Record<string, Extra[]>;
  notes: Record<string, string>;
}

/**
 * Rebuild the grid from a saved phase. Each override's times are matched
 * against the columns one by one; whatever is left over is an extra upload.
 */
export function phaseToGrid(phase: Phase): GridState {
  const slots = [
    ...phase.slots.filter((s) => s.contentType === "short"),
    ...phase.slots.filter((s) => s.contentType === "video"),
  ];
  const columns: Column[] = slots.map((s) => ({
    contentType: s.contentType,
    slotTime: s.slotTime,
    seriesId: s.seriesId,
  }));

  const off: OffSet = new Set();
  const extras: Record<string, Extra[]> = {};
  const notes: Record<string, string> = {};

  // A slot that only runs on some weekdays is cleared on the others.
  const special = new Set(phase.overrides.map((o) => o.day));
  for (const day of daysInRange(phase.startDate, phase.endDate)) {
    if (special.has(day)) continue;
    slots.forEach((s, i) => {
      if (!(s.daysMask & (1 << weekdayIndex(day)))) off.add(cellKey(day, i));
    });
  }

  for (const over of phase.overrides) {
    if (over.note) notes[over.day] = over.note;

    const entries = over.times
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .map(parseEntry);

    if (entries.length === 0) {
      // Counts-only exception: the first N columns of each type run, which is
      // what the backend does when no times are given.
      const budget = { short: over.shorts, video: over.videos };
      columns.forEach((col, i) => {
        if (budget[col.contentType] > 0) budget[col.contentType] -= 1;
        else off.add(cellKey(over.day, i));
      });
      continue;
    }

    const claimed = new Array(entries.length).fill(false);
    columns.forEach((col, i) => {
      const match = entries.findIndex(
        (e, ei) =>
          !claimed[ei] &&
          e.time === col.slotTime &&
          (e.contentType === null || e.contentType === col.contentType),
      );
      if (match === -1) off.add(cellKey(over.day, i));
      else claimed[match] = true;
    });

    const leftover = entries
      .filter((_, i) => !claimed[i])
      .map((e) => ({ time: e.time, contentType: e.contentType ?? "short" }));
    if (leftover.length > 0) extras[over.day] = leftover;
  }

  return { columns, off, extras, notes };
}

export function columnsToSlots(columns: Column[]): PhaseSlotInput[] {
  return columns.map((c) => ({
    contentType: c.contentType,
    slotTime: c.slotTime,
    // The grid decides which days run, so the weekday mask stays wide open.
    daysMask: 127,
    seriesId: c.seriesId ?? null,
  }));
}
