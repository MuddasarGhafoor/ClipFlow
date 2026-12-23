import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Eraser,
  Eye,
  Lightbulb,
  ListPlus,
  ListVideo,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { TopBar } from "../components/AppShell";
import { ContentListModal } from "../components/ContentListModal";
import { DetailBlock, DetailCard, DetailRow } from "../components/Detail";
import { SectionToolbar } from "../components/SectionToolbar";
import { TemplatePicker, TitleBankPicker } from "../components/pickers";
import {
  Badge,
  Button,
  Card,
  ColorPicker,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Loading,
  Modal,
  ProgressBar,
  Select,
  Textarea,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { Column, Extra, OffSet } from "../lib/upload-grid";
import {
  buildColumns,
  cellKey,
  columnsToSlots,
  daysInRange,
  gridToOverrides,
  phaseToGrid,
  remapOff,
} from "../lib/upload-grid";
import type {
  BulkContentItem,
  ContentStatus,
  ContentType,
  FreeSlot,
  Phase,
  PhaseInput,
} from "../lib/types";
import {
  ACCENTS,
  PHASE_STATUS_META,
  STATUS_META,
  STATUS_ORDER,
  cn,
  daysBetween,
  formatDate,
  formatTime,
  plural,
  todayISO,
} from "../lib/utils";
import { useViewMode } from "../lib/view-mode";

// -------------------------------------------------------- upload grid

/** A circle: filled when the upload runs, hollow when it has been cleared. */
function Circle({
  on,
  color,
  title,
  onClick,
}: {
  on: boolean;
  color: string;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "h-4 w-4 shrink-0 rounded-full border transition-all hover:scale-125",
        on ? "border-transparent" : "border-border-strong bg-transparent",
      )}
      style={on ? { background: color } : undefined}
    />
  );
}

/** Add or remove one-off uploads for a single day. */
function ExceptionModal({
  day,
  extras,
  note,
  onSave,
  onClose,
}: {
  day: string | null;
  extras: Extra[];
  note: string;
  onSave: (extras: Extra[], note: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Extra[]>([]);
  const [text, setText] = useState("");

  useEffect(() => {
    if (day) {
      setDraft(extras);
      setText(note);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  const update = (i: number, patch: Partial<Extra>) =>
    setDraft((d) => d.map((e, idx) => (idx === i ? { ...e, ...patch } : e)));

  return (
    <Modal
      open={day !== null}
      onClose={onClose}
      title={day ? formatDate(day, "long") : ""}
      subtitle="One-off uploads for this day, on top of the circles you left on."
      width="max-w-lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              onSave(
                draft.filter((e) => e.time.trim() !== ""),
                text,
              );
              onClose();
            }}
          >
            Save day
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {draft.length === 0 && (
          <p className="rounded border border-dashed border-border px-3 py-2 text-[12px] text-fg-muted">
            Nothing extra on this day.
          </p>
        )}
        {draft.map((extra, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              type="time"
              value={extra.time}
              onChange={(e) => update(i, { time: e.target.value })}
              className="w-32"
            />
            <Select
              value={extra.contentType}
              onChange={(e) => update(i, { contentType: e.target.value as ContentType })}
              className="w-28"
            >
              <option value="short">Short</option>
              <option value="video">Video</option>
            </Select>
            <div className="flex-1" />
            <Button
              size="icon"
              variant="ghost"
              title="Remove"
              onClick={() => setDraft((d) => d.filter((_, idx) => idx !== i))}
            >
              <X size={13} />
            </Button>
          </div>
        ))}

        <Button
          size="sm"
          className="self-start"
          onClick={() => setDraft((d) => [...d, { time: "10:00", contentType: "video" }])}
        >
          <Plus size={13} /> Add an upload
        </Button>

        <Field label="Note" hint="Why this day differs — shown on the phase">
          <Input value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/**
 * A row per day, a circle per upload. Everything starts on; clearing circles
 * is how a day gets fewer uploads, and the pencil adds one-offs.
 */
function UploadGrid({
  days,
  columns,
  off,
  extras,
  notes,
  color,
  onColumnTime,
  onToggle,
  onClearColumn,
  onClearRow,
  onEditDay,
}: {
  days: string[];
  columns: Column[];
  off: OffSet;
  extras: Record<string, Extra[]>;
  notes: Record<string, string>;
  color: string;
  onColumnTime: (index: number, time: string) => void;
  onToggle: (day: string, index: number) => void;
  onClearColumn: (index: number) => void;
  onClearRow: (day: string) => void;
  onEditDay: (day: string) => void;
}) {
  if (columns.length === 0) {
    return (
      <p className="rounded border border-dashed border-border px-3 py-6 text-center text-[12px] text-fg-muted">
        Set at least one Short or Video per day to build the grid.
      </p>
    );
  }
  if (days.length === 0) {
    return (
      <p className="rounded border border-dashed border-border px-3 py-6 text-center text-[12px] text-fg-muted">
        Pick a start and end date to build the grid.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-md border border-border">
      {/* Column headers: type, time, and a button to clear the whole column. */}
      <div className="flex items-end gap-3 border-b border-border bg-surface-2 px-3 py-2">
        <span className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
          Date
        </span>
        <div className="flex flex-1 items-end gap-3">
          {columns.map((col, i) => (
            <div key={i} className="flex w-16 shrink-0 flex-col items-center gap-1">
              <span className="text-[11px] font-semibold text-fg-muted">
                {col.contentType === "short" ? "S" : "V"}
              </span>
              <Input
                type="time"
                value={col.slotTime}
                onChange={(e) => onColumnTime(i, e.target.value)}
                className="h-7 w-16 px-1 text-center text-[11px]"
              />
              <button
                type="button"
                onClick={() => onClearColumn(i)}
                title="Clear this column on every day"
                className="text-[10px] text-fg-subtle hover:text-accent"
              >
                clear
              </button>
            </div>
          ))}
        </div>
        <span className="w-16 shrink-0" />
      </div>

      <div className="max-h-[42vh] overflow-y-auto">
        {days.map((day) => {
          const dayExtras = extras[day] ?? [];
          const hasNote = (notes[day] ?? "").trim() !== "";
          return (
            <div
              key={day}
              className="flex items-center gap-3 border-b border-border px-3 py-1.5 last:border-0 hover:bg-surface-2"
            >
              <span className="w-28 shrink-0 text-[12px] tabular-nums text-fg-muted">
                {formatDate(day)}
              </span>
              <div className="flex flex-1 items-center gap-3">
                {columns.map((col, i) => {
                  const on = !off.has(cellKey(day, i));
                  return (
                    <div key={i} className="flex w-16 shrink-0 justify-center">
                      <Circle
                        on={on}
                        color={color}
                        title={`${col.contentType === "short" ? "Short" : "Video"} at ${formatTime(col.slotTime)}`}
                        onClick={() => onToggle(day, i)}
                      />
                    </div>
                  );
                })}
              </div>

              {(dayExtras.length > 0 || hasNote) && (
                <span
                  className="shrink-0 text-[10px] text-accent"
                  title={
                    dayExtras
                      .map(
                        (e) =>
                          `${formatTime(e.time)} ${e.contentType === "short" ? "Short" : "Video"}`,
                      )
                      .join(", ") || notes[day]
                  }
                >
                  +{dayExtras.length || ""}
                  {hasNote && dayExtras.length === 0 ? "note" : ""}
                </span>
              )}

              <div className="flex w-16 shrink-0 items-center justify-end gap-0.5">
                <Button
                  size="icon"
                  variant="ghost"
                  title="Clear this whole day"
                  onClick={() => onClearRow(day)}
                >
                  <X size={13} />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  title="Add a one-off upload"
                  onClick={() => onEditDay(day)}
                >
                  <Pencil size={13} />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------- phase dialog

interface Details {
  name: string;
  description: string;
  notes: string;
  color: string;
  startDate: string;
  endDate: string;
  shortsPerDay: number;
  videosPerDay: number;
}

const EMPTY_DETAILS: Details = {
  name: "",
  description: "",
  notes: "",
  color: ACCENTS.indigo,
  startDate: todayISO(),
  endDate: todayISO(),
  shortsPerDay: 3,
  videosPerDay: 0,
};

function PhaseModal({
  open,
  phase,
  onClose,
}: {
  open: boolean;
  phase: Phase | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();

  const [step, setStep] = useState<1 | 2>(1);
  const [details, setDetails] = useState<Details>(EMPTY_DETAILS);
  const [columns, setColumns] = useState<Column[]>([]);
  const [off, setOff] = useState<OffSet>(new Set());
  const [extras, setExtras] = useState<Record<string, Extra[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [editingDay, setEditingDay] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setEditingDay(null);
    if (phase) {
      const grid = phaseToGrid(phase);
      setDetails({
        name: phase.name,
        description: phase.description,
        notes: phase.notes,
        color: phase.color,
        startDate: phase.startDate,
        endDate: phase.endDate,
        shortsPerDay:
          grid.columns.filter((c) => c.contentType === "short").length ||
          phase.shortsPerDay,
        videosPerDay:
          grid.columns.filter((c) => c.contentType === "video").length ||
          phase.videosPerDay,
      });
      setColumns(grid.columns);
      setOff(grid.off);
      setExtras(grid.extras);
      setNotes(grid.notes);
    } else {
      setDetails(EMPTY_DETAILS);
      setColumns([]);
      setOff(new Set());
      setExtras({});
      setNotes({});
    }
  }, [open, phase]);

  const days = useMemo(
    () => daysInRange(details.startDate, details.endDate),
    [details.startDate, details.endDate],
  );

  const save = useMutation({
    mutationFn: () => {
      const input: PhaseInput = {
        name: details.name,
        description: details.description,
        startDate: details.startDate,
        endDate: details.endDate,
        // The grid decides everything, so the per-day counts stay at zero and
        // never double up with the columns.
        shortsPerDay: 0,
        videosPerDay: 0,
        color: details.color,
        notes: details.notes,
        slots: columnsToSlots(columns),
        overrides: gridToOverrides(days, columns, off, extras, notes),
      };
      return phase ? api.updatePhase(phase.id, input) : api.createPhase(input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      notify(phase ? "Phase saved" : "Phase created", "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const set = <K extends keyof Details>(key: K, value: Details[K]) =>
    setDetails((d) => ({ ...d, [key]: value }));

  /** Entering the grid rebuilds the columns from the per-day counts. */
  function goToGrid() {
    if (!details.name.trim()) {
      notify("A phase needs a name", "error");
      return;
    }
    if (daysBetween(details.startDate, details.endDate) < 0) {
      notify("The end date must not be before the start date", "error");
      return;
    }
    const next = buildColumns(details.shortsPerDay, details.videosPerDay, columns);
    setOff(remapOff(columns, next, off));
    setColumns(next);
    setStep(2);
  }

  const planned = days.reduce((total, day) => {
    const on = columns.filter((_, i) => !off.has(cellKey(day, i))).length;
    return total + on + (extras[day]?.length ?? 0);
  }, 0);

  const perDay = details.shortsPerDay + details.videosPerDay;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        width={step === 1 ? "max-w-2xl" : "max-w-4xl"}
        title={phase ? `Edit ${phase.name}` : "New phase"}
        subtitle={
          step === 1
            ? "Step 1 of 2 — the range and how much goes out each day"
            : `Step 2 of 2 — ${days.length} day${days.length === 1 ? "" : "s"}, ${planned} upload${planned === 1 ? "" : "s"}`
        }
        footer={
          step === 1 ? (
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={goToGrid}>
                Next
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setStep(1)}>Back</Button>
              <Button
                variant="primary"
                onClick={() => save.mutate()}
                disabled={save.isPending}
              >
                Save phase
              </Button>
            </>
          )
        }
      >
        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label="Name">
                <Input
                  autoFocus
                  value={details.name}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder="Phase 01"
                />
              </Field>
              <Field label="Colour">
                <ColorPicker
                  className="h-9 items-center"
                  colors={ACCENTS}
                  value={details.color}
                  onChange={(_, hex) => set("color", hex)}
                />
              </Field>
            </div>

            <Field label="Description">
              <Textarea
                rows={3}
                value={details.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </Field>

            <Field label="Notes" hint="Just for you">
              <Textarea
                rows={2}
                value={details.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            </Field>

            {/* Dates and cadence, framed together — they are one decision. */}
            <div className="rounded-md border border-border p-3">
              <div className="grid grid-cols-4 gap-3">
                <Field label="Start date">
                  <Input
                    type="date"
                    value={details.startDate}
                    onChange={(e) => set("startDate", e.target.value)}
                  />
                </Field>
                <Field label="End date">
                  <Input
                    type="date"
                    value={details.endDate}
                    onChange={(e) => set("endDate", e.target.value)}
                  />
                </Field>
                <Field label="Shorts / day">
                  <Input
                    type="number"
                    min={0}
                    max={10}
                    value={details.shortsPerDay}
                    onChange={(e) => set("shortsPerDay", Number(e.target.value))}
                  />
                </Field>
                <Field label="Videos / day">
                  <Input
                    type="number"
                    min={0}
                    max={10}
                    value={details.videosPerDay}
                    onChange={(e) => set("videosPerDay", Number(e.target.value))}
                  />
                </Field>
              </div>

              <div className="mt-3 flex items-center gap-4 border-t border-border pt-3 text-[12px]">
                <span className="text-fg-muted">
                  <span className="font-semibold tabular-nums text-fg">{days.length}</span>{" "}
                  day{days.length === 1 ? "" : "s"}
                </span>
                <span className="text-fg-muted">
                  ×{" "}
                  <span className="font-semibold tabular-nums text-fg">{perDay}</span> per
                  day
                </span>
                <span className="text-fg-muted">
                  ={" "}
                  <span className="font-semibold tabular-nums text-fg">
                    {days.length * perDay}
                  </span>{" "}
                  uploads before exceptions
                </span>
                <div className="flex-1" />
                {/* Status is never typed in: the dates decide it. */}
                <span className="text-fg-subtle">
                  Status follows the dates — currently{" "}
                  <span className="text-fg">
                    {
                      PHASE_STATUS_META[
                        details.endDate < todayISO()
                          ? "completed"
                          : details.startDate > todayISO()
                            ? "upcoming"
                            : "active"
                      ].label
                    }
                  </span>
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <UploadGrid
              days={days}
              columns={columns}
              off={off}
              extras={extras}
              notes={notes}
              color={details.color}
              onColumnTime={(i, time) =>
                setColumns((cols) =>
                  cols.map((c, idx) => (idx === i ? { ...c, slotTime: time } : c)),
                )
              }
              onToggle={(day, i) =>
                setOff((prev) => {
                  const next = new Set(prev);
                  const key = cellKey(day, i);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                })
              }
              onClearColumn={(i) =>
                setOff((prev) => {
                  const next = new Set(prev);
                  const allOff = days.every((d) => next.has(cellKey(d, i)));
                  days.forEach((d) =>
                    allOff ? next.delete(cellKey(d, i)) : next.add(cellKey(d, i)),
                  );
                  return next;
                })
              }
              onClearRow={(day) =>
                setOff((prev) => {
                  const next = new Set(prev);
                  const allOff = columns.every((_, i) => next.has(cellKey(day, i)));
                  columns.forEach((_, i) =>
                    allOff ? next.delete(cellKey(day, i)) : next.add(cellKey(day, i)),
                  );
                  return next;
                })
              }
              onEditDay={setEditingDay}
            />
            <p className="text-[11px] text-fg-subtle">
              Every circle is on to begin with. Switch one off to skip that upload, use the
              header to clear a whole column, the cross to clear a day, and the pencil to
              add a one-off upload at any other time.
            </p>
          </div>
        )}
      </Modal>

      <ExceptionModal
        day={editingDay}
        extras={editingDay ? (extras[editingDay] ?? []) : []}
        note={editingDay ? (notes[editingDay] ?? "") : ""}
        onSave={(nextExtras, note) => {
          if (!editingDay) return;
          setExtras((prev) => {
            const next = { ...prev };
            if (nextExtras.length === 0) delete next[editingDay];
            else next[editingDay] = nextExtras;
            return next;
          });
          setNotes((prev) => {
            const next = { ...prev };
            if (note.trim() === "") delete next[editingDay];
            else next[editingDay] = note;
            return next;
          });
        }}
        onClose={() => setEditingDay(null)}
      />
    </>
  );
}

// ---------------------------------------------------------- generate

const slotKey = (s: FreeSlot) => `${s.date}|${s.time}|${s.contentType}`;

/** One item the batch will create — one row of the second step. */
interface GenRow {
  key: string;
  date: string;
  time: string;
  contentType: ContentType;
  title: string;
  titleIdeaId: number | null;
  seriesId: number | null;
  playlistId: number | null;
  status: ContentStatus;
}

/**
 * Two steps: pick which of the phase's slots to fill, then fill them all from
 * one form. Shared fields set every row at once; each row can then be pulled
 * off in its own direction, so one pass can create items across several series,
 * playlists and statuses.
 */
function GenerateModal({
  open,
  phase,
  onClose,
  onClearGenerated,
}: {
  open: boolean;
  phase: Phase | null;
  onClose: () => void;
  onClearGenerated: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();

  const [step, setStep] = useState<1 | 2>(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<GenRow[]>([]);

  // Shared values — changing one writes it into every row.
  const [status, setStatus] = useState<ContentStatus>("pending");
  const [seriesId, setSeriesId] = useState<string>("keep");
  const [playlistId, setPlaylistId] = useState<string>("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [descOpen, setDescOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [titleFor, setTitleFor] = useState<string | null>(null);

  const { data: slots, isLoading } = useQuery({
    queryKey: ["free-slots", phase?.id],
    queryFn: () => api.phaseFreeSlots(phase!.id),
    enabled: open && phase !== null,
  });
  const { data: seriesList } = useQuery({
    queryKey: ["series"],
    queryFn: () => api.listSeries(),
    enabled: open,
  });
  const { data: playlists } = useQuery({
    queryKey: ["playlists"],
    queryFn: () => api.listPlaylists(),
    enabled: open,
  });
  /** Every free title, so rows can be filled without touching the bank yet. */
  const { data: ideas } = useQuery({
    queryKey: ["title-ideas", "all-unused"],
    queryFn: () => api.listTitleIdeas(undefined, true),
    enabled: open,
  });

  const free = useMemo(() => (slots ?? []).filter((s) => !s.takenBy), [slots]);
  const taken = useMemo(() => (slots ?? []).filter((s) => s.takenBy), [slots]);

  const [primed, setPrimed] = useState(false);

  // A fresh dialog each time it opens.
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setRows([]);
    setStatus("pending");
    setSeriesId("keep");
    setPlaylistId("");
    setDescription("");
    setTags("");
    setSelected(new Set());
    setPrimed(false);
  }, [open, phase]);

  // Everything free starts checked, once — a background refetch of the slots
  // must not throw away a selection that has been edited since.
  useEffect(() => {
    if (!open || primed || !slots) return;
    setSelected(new Set(free.map(slotKey)));
    setPrimed(true);
  }, [open, primed, slots, free]);

  const byDate = useMemo(() => {
    const acc: Record<string, FreeSlot[]> = {};
    for (const slot of slots ?? []) (acc[slot.date] ??= []).push(slot);
    return acc;
  }, [slots]);

  const dates = useMemo(() => Object.keys(byDate).sort(), [byDate]);

  /**
   * One column per upload time, earliest first — so a one-off at 13:00 lands
   * left of the regular 18:00 and 22:00 rather than shuffling the grid about.
   */
  const times = useMemo(
    () => [...new Set((slots ?? []).map((s) => s.time.slice(0, 5)))].sort(),
    [slots],
  );

  const cellSlots = (date: string, time: string) =>
    (byDate[date] ?? []).filter((s) => s.time.slice(0, 5) === time);

  /** Add or remove a whole run of slots at once — a row, a column, the lot. */
  const setMany = (list: FreeSlot[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const slot of list) {
        if (slot.takenBy) continue;
        if (on) next.add(slotKey(slot));
        else next.delete(slotKey(slot));
      }
      return next;
    });

  const allOn = (list: FreeSlot[]) => {
    const open = list.filter((s) => !s.takenBy);
    return open.length > 0 && open.every((s) => selected.has(slotKey(s)));
  };

  const seriesName = (id: number | null) =>
    seriesList?.find((s) => s.id === id)?.name ?? "";

  /**
   * Hand out unused titles from each series' bank, in order, never giving the
   * same one to two rows. Rows already carrying a title are left alone.
   */
  function fillTitles(list: GenRow[]): GenRow[] {
    const pools = new Map<number, { id: number; body: string }[]>();
    for (const idea of ideas ?? []) {
      if (idea.seriesId === null) continue;
      const pool = pools.get(idea.seriesId) ?? [];
      pool.push({ id: idea.id, body: idea.body });
      pools.set(idea.seriesId, pool);
    }
    // Titles already claimed by other rows must not be handed out twice.
    const claimed = new Set(
      list.map((r) => r.titleIdeaId).filter((id): id is number => id !== null),
    );

    return list.map((row) => {
      if (row.title.trim() !== "" || row.seriesId === null) return row;
      const pool = pools.get(row.seriesId) ?? [];
      const next = pool.find((i) => !claimed.has(i.id));
      if (!next) return row;
      claimed.add(next.id);
      return { ...row, title: next.body, titleIdeaId: next.id };
    });
  }

  function goToForm() {
    const chosen = free.filter((s) => selected.has(slotKey(s)));
    if (chosen.length === 0) {
      notify("Pick at least one slot", "error");
      return;
    }
    const base: GenRow[] = chosen.map((s) => ({
      key: slotKey(s),
      date: s.date,
      time: s.time,
      contentType: s.contentType,
      title: "",
      titleIdeaId: null,
      // A slot that belongs to a series brings that series with it.
      seriesId: seriesId === "keep" ? s.seriesId : seriesId === "" ? null : Number(seriesId),
      playlistId: playlistId === "" ? null : Number(playlistId),
      status,
    }));
    setRows(fillTitles(base));
    setStep(2);
  }

  const patchRow = (key: string, patch: Partial<GenRow>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  /** A shared field is a bulk edit: it rewrites that column on every row. */
  function applySeries(value: string) {
    setSeriesId(value);
    setRows((list) => {
      const chosen = free.filter((s) => selected.has(slotKey(s)));
      const next = list.map((r) => {
        const slot = chosen.find((s) => slotKey(s) === r.key);
        const id =
          value === "keep" ? (slot?.seriesId ?? null) : value === "" ? null : Number(value);
        // A title taken from the old series' bank goes back when the series changes.
        return id === r.seriesId
          ? r
          : { ...r, seriesId: id, title: "", titleIdeaId: null };
      });
      return fillTitles(next);
    });
  }

  function applyStatus(value: ContentStatus) {
    setStatus(value);
    setRows((list) => list.map((r) => ({ ...r, status: value })));
  }

  function applyPlaylist(value: string) {
    setPlaylistId(value);
    const id = value === "" ? null : Number(value);
    setRows((list) => list.map((r) => ({ ...r, playlistId: id })));
  }

  const create = useMutation({
    mutationFn: () => {
      const items: BulkContentItem[] = rows.map((r) => ({
        contentType: r.contentType,
        phaseId: phase!.id,
        plannedDate: r.date,
        plannedTime: r.time,
        title: r.title,
        description,
        tags,
        status: r.status,
        seriesId: r.seriesId,
        playlistId: r.playlistId,
        titleIdeaId: r.titleIdeaId ?? undefined,
      }));
      return api.createContentBatch(items);
    },
    onSuccess: (n) => {
      queryClient.invalidateQueries();
      notify(`Created ${n} item(s)`, "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  if (!phase) return null;

  const titleRow = rows.find((r) => r.key === titleFor) ?? null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        width={step === 1 ? "max-w-3xl" : "max-w-6xl"}
        title={`Generate — ${phase.name}`}
        subtitle={
          step === 1
            ? `${free.length} free slot${free.length === 1 ? "" : "s"} · ${taken.length} already filled`
            : `Step 2 of 2 — filling ${rows.length} slot${rows.length === 1 ? "" : "s"}`
        }
        footer={
          step === 1 ? (
            <>
              <Button
                variant="ghost"
                className="mr-auto"
                title="Remove untouched generated items from this phase"
                onClick={onClearGenerated}
              >
                <Eraser size={14} /> Clear generated
              </Button>
              <Button onClick={onClose}>Cancel</Button>
              <Button variant="primary" onClick={goToForm} disabled={selected.size === 0}>
                Next — fill {selected.size} slot{selected.size === 1 ? "" : "s"}
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setStep(1)}>Back</Button>
              <Button onClick={onClose}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => create.mutate()}
                disabled={create.isPending || rows.length === 0}
              >
                Create {rows.length} item{rows.length === 1 ? "" : "s"}
              </Button>
            </>
          )
        }
      >
        {step === 1 ? (
          isLoading ? (
            <Loading />
          ) : (slots ?? []).length === 0 ? (
            <EmptyState
              title="This phase plans no uploads"
              message="Edit the phase and switch some circles on in its upload grid."
            />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => setSelected(new Set(free.map(slotKey)))}
                >
                  Select all free
                </Button>
                <Button size="sm" onClick={() => setSelected(new Set())}>
                  Select none
                </Button>
                <div className="flex-1" />
                <span className="text-[12px] tabular-nums text-fg-muted">
                  {selected.size} selected
                </span>
              </div>

              <div className="overflow-x-auto rounded-md border border-border">
                <div className="min-w-max">
                  {/* A column per time: click the header to take that whole time. */}
                  <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-2">
                    <span className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                      Date
                    </span>
                    {times.map((time) => {
                      const column = (slots ?? []).filter(
                        (s) => s.time.slice(0, 5) === time,
                      );
                      const on = allOn(column);
                      return (
                        <button
                          key={time}
                          type="button"
                          disabled={column.every((s) => s.takenBy)}
                          aria-pressed={on}
                          title={
                            on
                              ? `Clear every free ${formatTime(time)} slot`
                              : `Select every free ${formatTime(time)} slot`
                          }
                          onClick={() => setMany(column, !on)}
                          className={cn(
                            "w-16 shrink-0 rounded py-0.5 text-center text-[11px] font-semibold tabular-nums transition-colors",
                            on ? "text-accent" : "text-fg-muted",
                            "hover:bg-surface disabled:opacity-40 disabled:hover:bg-transparent",
                          )}
                        >
                          {formatTime(time)}
                        </button>
                      );
                    })}
                  </div>

                  <div className="max-h-[46vh] overflow-y-auto">
                    {dates.map((date) => {
                      const row = byDate[date] ?? [];
                      const rowOn = allOn(row);
                      return (
                        <div
                          key={date}
                          className="flex items-center gap-2 border-b border-border px-3 py-1 last:border-0 hover:bg-surface-2"
                        >
                          <button
                            type="button"
                            disabled={row.every((s) => s.takenBy)}
                            aria-pressed={rowOn}
                            title={rowOn ? "Clear this day" : "Select this day"}
                            onClick={() => setMany(row, !rowOn)}
                            className={cn(
                              "w-28 shrink-0 rounded py-0.5 text-left text-[12px] tabular-nums transition-colors",
                              rowOn ? "text-accent" : "text-fg-muted",
                              "hover:text-accent disabled:opacity-40 disabled:hover:text-fg-muted",
                            )}
                          >
                            {formatDate(date)}
                          </button>

                          {times.map((time) => {
                            const here = cellSlots(date, time);
                            return (
                              <div
                                key={time}
                                className="flex w-16 shrink-0 items-center justify-center gap-1"
                              >
                                {here.length === 0 ? (
                                  <span className="text-[12px] text-fg-subtle">·</span>
                                ) : (
                                  here.map((slot) => {
                                    const key = slotKey(slot);
                                    const letter =
                                      slot.contentType === "short" ? "S" : "V";
                                    if (slot.takenBy) {
                                      return (
                                        <span
                                          key={key}
                                          title={`Already filled by ${slot.takenBy}`}
                                          className="flex h-6 w-6 cursor-not-allowed items-center justify-center rounded-full border border-dashed border-border text-[10px] font-semibold text-fg-subtle"
                                        >
                                          {letter}
                                        </span>
                                      );
                                    }
                                    const on = selected.has(key);
                                    return (
                                      <button
                                        key={key}
                                        type="button"
                                        aria-pressed={on}
                                        title={
                                          slot.seriesId
                                            ? `${seriesName(slot.seriesId)} slot`
                                            : "Free slot"
                                        }
                                        onClick={() =>
                                          setSelected((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(key)) next.delete(key);
                                            else next.add(key);
                                            return next;
                                          })
                                        }
                                        className={cn(
                                          "flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold transition-all hover:scale-110",
                                          on
                                            ? "border-transparent bg-accent text-accent-fg"
                                            : "border-border-strong text-fg-muted hover:border-accent",
                                        )}
                                      >
                                        {letter}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-fg-subtle">
                Every free slot starts selected. Click a time to take that whole column,
                a date to take the whole day, or a circle on its own — S is a Short, V a
                video. Dashed circles already hold content and cannot be filled twice —
                clear the generated plan first if you want them back.
              </p>
            </div>
          )
        ) : (
          <div className="flex flex-col gap-4">
            {/* --------------------------------------- shared for all rows */}
            <Card className="p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                Applies to every slot
              </p>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Status">
                  <Select
                    value={status}
                    onChange={(e) => applyStatus(e.target.value as ContentStatus)}
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_META[s].label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Series" hint="Titles come from the series' bank">
                  <Select value={seriesId} onChange={(e) => applySeries(e.target.value)}>
                    <option value="keep">Keep each slot's series</option>
                    <option value="">No series</option>
                    {seriesList?.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Playlist">
                  <Select
                    value={playlistId}
                    onChange={(e) => applyPlaylist(e.target.value)}
                  >
                    <option value="">No playlist</option>
                    {playlists?.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Description">
                  <div className="flex gap-1.5">
                    <Textarea
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                    <Button
                      title="Take a template"
                      className="self-start"
                      onClick={() => setDescOpen(true)}
                    >
                      <ListPlus size={14} />
                    </Button>
                  </div>
                </Field>
                <Field label="Tags">
                  <div className="flex gap-1.5">
                    <Textarea
                      rows={4}
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                      placeholder="gaming, shorts, puzzle"
                    />
                    <Button
                      title="Take a template"
                      className="self-start"
                      onClick={() => setTagsOpen(true)}
                    >
                      <ListPlus size={14} />
                    </Button>
                  </div>
                </Field>
              </div>
            </Card>

            {/* ------------------------------------------- per-slot rows */}
            <div className="overflow-hidden rounded-md border border-border">
              <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                <span className="w-28 shrink-0">Slot</span>
                <span className="w-10 shrink-0">Type</span>
                <span className="min-w-0 flex-1">Title</span>
                <span className="w-40 shrink-0">Series</span>
                <span className="w-40 shrink-0">Playlist</span>
                <span className="w-28 shrink-0">Status</span>
                <span className="w-8 shrink-0" />
              </div>
              <div className="max-h-[40vh] overflow-y-auto">
                {rows.map((row) => (
                  <div
                    key={row.key}
                    className="flex items-center gap-2 border-b border-border px-3 py-1.5 last:border-0"
                  >
                    <span className="w-28 shrink-0 text-[11px] tabular-nums text-fg-muted">
                      {formatDate(row.date)}
                      <span className="block text-fg-subtle">{formatTime(row.time)}</span>
                    </span>
                    <span className="w-10 shrink-0 text-[11px] text-fg-subtle">
                      {row.contentType === "short" ? "Short" : "Video"}
                    </span>
                    <div className="flex min-w-0 flex-1 gap-1">
                      <Input
                        value={row.title}
                        onChange={(e) =>
                          patchRow(row.key, { title: e.target.value, titleIdeaId: null })
                        }
                        placeholder="Untitled"
                        className="h-8 text-[12px]"
                      />
                      <Button
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        title={
                          row.seriesId
                            ? "Pick from the title bank"
                            : "Give this row a series first"
                        }
                        disabled={!row.seriesId}
                        onClick={() => setTitleFor(row.key)}
                      >
                        <Lightbulb size={13} />
                      </Button>
                    </div>
                    <Select
                      value={row.seriesId ?? ""}
                      onChange={(e) =>
                        patchRow(row.key, {
                          seriesId: e.target.value === "" ? null : Number(e.target.value),
                          title: "",
                          titleIdeaId: null,
                        })
                      }
                      className="h-8 w-40 shrink-0 text-[12px]"
                    >
                      <option value="">No series</option>
                      {seriesList?.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={row.playlistId ?? ""}
                      onChange={(e) =>
                        patchRow(row.key, {
                          playlistId:
                            e.target.value === "" ? null : Number(e.target.value),
                        })
                      }
                      className="h-8 w-40 shrink-0 text-[12px]"
                    >
                      <option value="">No playlist</option>
                      {playlists?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={row.status}
                      onChange={(e) =>
                        patchRow(row.key, { status: e.target.value as ContentStatus })
                      }
                      className="h-8 w-28 shrink-0 text-[12px]"
                    >
                      {STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_META[s].label}
                        </option>
                      ))}
                    </Select>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Drop this slot from the batch"
                      className="h-8 w-8 shrink-0"
                      onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}
                    >
                      <X size={13} />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-fg-subtle">
              Titles are handed out from each series' bank and marked used on save. Change a
              row's series and it takes a fresh title from that bank instead.
            </p>
          </div>
        )}
      </Modal>

      <TemplatePicker
        kind="description"
        open={descOpen}
        onPick={setDescription}
        onClose={() => setDescOpen(false)}
      />
      <TemplatePicker
        kind="tags"
        open={tagsOpen}
        onPick={setTags}
        onClose={() => setTagsOpen(false)}
      />
      <TitleBankPicker
        open={titleFor !== null}
        seriesId={titleRow?.seriesId ?? null}
        seriesName={seriesName(titleRow?.seriesId ?? null)}
        onPick={(body, ideaId) =>
          titleFor && patchRow(titleFor, { title: body, titleIdeaId: ideaId })
        }
        onClose={() => setTitleFor(null)}
      />
    </>
  );
}

// -------------------------------------------------------------- page

interface PhaseProps {
  phase: Phase;
  onView: () => void;
  onContent: () => void;
  onGenerate: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

/** A framed group of rows under a small heading. */
function DetailGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
        {title}
      </p>
      <DetailCard>{children}</DetailCard>
    </div>
  );
}

/**
 * The phase's whole month at a glance: a row per day, a column per upload
 * time, and one circle per item coloured by its status. Empty slots stay
 * hollow, so the holes in a plan are as visible as the work in it.
 */
function ScheduleMap({ phase }: { phase: Phase }) {
  const { data } = useQuery({
    queryKey: ["content", "phase-map", phase.id],
    queryFn: () =>
      api.listContent({
        phaseId: phase.id,
        includeArchived: true,
        limit: 2000,
        sortBy: "planned",
        sortDir: "asc",
      }),
  });

  const items = data?.items ?? [];
  const days = daysInRange(phase.startDate, phase.endDate);

  const times = useMemo(() => {
    const set = new Set<string>();
    for (const slot of phase.slots) set.add(slot.slotTime.slice(0, 5));
    for (const item of items) {
      if (item.plannedTime) set.add(item.plannedTime.slice(0, 5));
    }
    return [...set].sort();
  }, [phase.slots, items]);

  const at = (day: string, time: string) =>
    items.filter(
      (i) => i.plannedDate === day && (i.plannedTime ?? "").slice(0, 5) === time,
    );

  if (times.length === 0 || days.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-[12px] text-fg-muted">
        Nothing scheduled in this phase yet.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">

      <div className="overflow-x-auto rounded-md border border-border">
        <div className="min-w-max">
          <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-2">
            <span className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
              Date
            </span>
            {times.map((t) => (
              <span
                key={t}
                className="w-16 shrink-0 text-center text-[11px] font-semibold tabular-nums text-fg-muted"
              >
                {formatTime(t)}
              </span>
            ))}
          </div>

          <div className="overflow-y-auto">
            {days.map((day) => (
              <div
                key={day}
                className={cn(
                  "flex items-center gap-2 border-b border-border px-3 py-1 last:border-0",
                  day === todayISO() && "bg-surface-2",
                )}
              >
                <span className="w-28 shrink-0 text-[12px] tabular-nums text-fg-muted">
                  {formatDate(day)}
                </span>
                {times.map((t) => (
                  <div
                    key={t}
                    className="flex w-16 shrink-0 items-center justify-center gap-1"
                  >
                    {at(day, t).length === 0 ? (
                      <span className="text-[12px] text-fg-subtle">·</span>
                    ) : (
                      at(day, t).map((item) => (
                        <span
                          key={item.id}
                          title={`${item.title || "Untitled"} — ${STATUS_META[item.status].label
                            }`}
                          className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white"
                          style={{ background: STATUS_META[item.status].color }}
                        >
                          {item.contentType === "short" ? "S" : "V"}
                        </span>
                      ))
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The three texts to copy, the facts to read, then the whole plan drawn out. */
function PhaseDetailBody({
  phase,
  onClose,
  onEdit,
}: {
  phase: Phase;
  onClose: () => void;
  onEdit: () => void;
}) {
  const shorts = phase.slots.filter((s) => s.contentType === "short").length;
  const videos = phase.slots.filter((s) => s.contentType === "video").length;
  const perDay = phase.slots.length
    ? `${plural(shorts, "short")} · ${plural(videos, "video")}`
    : `${plural(phase.shortsPerDay, "short")} · ${plural(phase.videosPerDay, "video")}`;

  return (
    <Modal
      open
      onClose={onClose}
      title={phase.name}
      subtitle={
        <Badge color={PHASE_STATUS_META[phase.status].color}>
          {PHASE_STATUS_META[phase.status].label}
        </Badge>
      }
      width="max-w-4xl"
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" onClick={onEdit}>
            Edit
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <DetailBlock label="Name" value={phase.name} />
        <DetailBlock
          label="Description"
          value={phase.description}
          placeholder="No description."
        />
        <DetailBlock label="Notes" value={phase.notes} placeholder="No notes." />

        <div className="grid grid-cols-2 gap-3">
          <DetailGroup title="Schedule">
            <DetailRow
              label="Start date"
              copyable={false}
              value={formatDate(phase.startDate)}
            />
            <DetailRow
              label="End date"
              copyable={false}
              value={formatDate(phase.endDate)}
            />
            <DetailRow
              label="Total days"
              copyable={false}
              value={`${plural(phase.durationDays, "day")} · ${phase.daysRemaining} left`}
            />
            <DetailRow label="Per day" copyable={false} value={perDay} />
            <DetailRow
              label="Slots"
              copyable={false}
              value={
                phase.slots.length
                  ? phase.slots
                    .map(
                      (s) =>
                        `${formatTime(s.slotTime)} ${s.contentType === "short" ? "S" : "V"
                        }`,
                    )
                    .join(", ")
                  : "Follows the per-day counts"
              }
            />
          </DetailGroup>

          <DetailGroup title="Content">
            <DetailRow label="Planned" copyable={false} value={phase.plannedTotal} />
            <DetailRow label="Created" copyable={false} value={phase.contentTotal} />
            <DetailRow
              label="Uploaded"
              copyable={false}
              value={
                <span className="text-[var(--ok)]">
                  {phase.contentDone} · {Math.round(phase.progressPercent)}%
                </span>
              }
            />
            <DetailRow
              label="Exceptions"
              copyable={false}
              value={
                phase.overrides.length
                  ? `${plural(phase.overrides.length, "day")}: ${phase.overrides
                    .map((o) => formatDate(o.day))
                    .join(", ")}`
                  : "None"
              }
            />
            <DetailRow
              label="Colour"
              copyable={false}
              value={
                <span
                  className="h-4 w-4 rounded-full ring-1 ring-inset ring-white/20"
                  style={{ background: phase.color }}
                />
              }
            />
          </DetailGroup>
        </div>

        <div className="mt-1 border-t border-border pt-3">
          {/* Heading on the left, the key it needs on the right. */}
          <div className="mb-2 flex items-center justify-between gap-4">
            <p className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
              Every upload in this phase
            </p>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {STATUS_ORDER.map((s) => (
                <span
                  key={s}
                  className="flex items-center gap-1.5 text-[11px] text-fg-muted"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: STATUS_META[s].color }}
                  />
                  {STATUS_META[s].label}
                </span>
              ))}
            </div>
          </div>
          <ScheduleMap phase={phase} />
        </div>
      </div>
    </Modal>
  );
}

function PhaseDetail({
  phase,
  onClose,
  onEdit,
}: {
  phase: Phase | null;
  onClose: () => void;
  onEdit: () => void;
}) {
  // Split so the body's hooks only ever run for a phase that exists.
  if (!phase) return null;
  return <PhaseDetailBody phase={phase} onClose={onClose} onEdit={onEdit} />;
}

/** The two things you *do* to a phase carry labels; the rest are icons. */
function PhaseActions({
  phase,
  onView,
  onContent,
  onGenerate,
  onEdit,
  onArchive,
  onDelete,
}: PhaseProps) {
  return (
    <>
      <Button size="sm" onClick={onContent}>
        <ListVideo size={12} /> Content
      </Button>
      <Button size="sm" onClick={onGenerate}>
        <Sparkles size={12} /> Generate
      </Button>
      <div className="flex-1" />
      <Button size="icon" variant="ghost" title="View details" onClick={onView}>
        <Eye size={13} />
      </Button>
      <Button size="icon" variant="ghost" title="Edit" onClick={onEdit}>
        <Pencil size={13} />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title={phase.archived ? "Restore" : "Archive"}
        onClick={onArchive}
      >
        {phase.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title="Delete"
        className="text-[var(--danger)]"
        onClick={onDelete}
      >
        <Trash2 size={13} />
      </Button>
    </>
  );
}

/** Planned / created / uploaded, the three numbers a phase lives by. */
function PhaseStats({ phase }: { phase: Phase }) {
  return (
    <>
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-fg-subtle">Planned</p>
          <p className="font-semibold tabular-nums">{phase.plannedTotal}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-fg-subtle">Created</p>
          <p className="font-semibold tabular-nums">{phase.contentTotal}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-fg-subtle">Uploaded</p>
          <p className="font-semibold tabular-nums text-[var(--ok)]">{phase.contentDone}</p>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <ProgressBar
          value={phase.progressPercent}
          color={phase.color}
          className="flex-1"
        />
        <span className="w-8 text-right text-[11px] tabular-nums text-fg-muted">
          {Math.round(phase.progressPercent)}%
        </span>
      </div>
    </>
  );
}

function PhaseCard({ phase, ...actions }: PhaseProps) {
  return (
    <Card className={cn("flex flex-col overflow-hidden", phase.archived && "opacity-60")}>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <span
            className="mt-1 h-3.5 w-1 shrink-0 rounded-full"
            style={{ background: phase.color }}
          />
          <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold">{phase.name}</h3>
          <Badge color={PHASE_STATUS_META[phase.status].color}>
            {PHASE_STATUS_META[phase.status].label}
          </Badge>
        </div>

        <p className="mt-2 line-clamp-3 min-h-[2.6rem] whitespace-pre-wrap text-[12px] leading-relaxed text-fg-muted">
          {phase.description || <span className="text-fg-subtle">No description yet.</span>}
        </p>
      </div>

      {/* The dates sit under the bar: the top of the card is title and pitch. */}
      <div className="border-t border-border px-4 py-3">
        <PhaseStats phase={phase} />
        <p className="mt-2.5 text-[12px] text-fg-muted">
          {formatDate(phase.startDate)} → {formatDate(phase.endDate)} ·{" "}
          {plural(phase.durationDays, "day")}
          {phase.overrides.length > 0 && (
            <>
              {" · "}
              <span
                className="text-fg-subtle"
                title={phase.overrides
                  .map((o) => `${o.day}: ${o.note || "exception"}`)
                  .join("\n")}
              >
                {plural(phase.overrides.length, "exception")}
              </span>
            </>
          )}
        </p>
      </div>

      <div className="flex items-center gap-1.5 border-t border-border px-4 py-2.5">
        <PhaseActions phase={phase} {...actions} />
      </div>
    </Card>
  );
}

function PhaseRow({ phase, ...actions }: PhaseProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b border-border px-3 py-2 last:border-0 hover:bg-surface-2",
        phase.archived && "opacity-55",
      )}
    >
      <span
        className="h-3.5 w-1 shrink-0 rounded-full"
        style={{ background: phase.color }}
      />
      <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{phase.name}</p>
      <span className="w-24 shrink-0">
        <Badge color={PHASE_STATUS_META[phase.status].color}>
          {PHASE_STATUS_META[phase.status].label}
        </Badge>
      </span>
      <div className="w-44 shrink-0 text-[12px] text-fg-muted">
        <p className="tabular-nums">
          {formatDate(phase.startDate)} → {formatDate(phase.endDate)}
        </p>
        {/* The exceptions belong with the dates they bend, not under the name. */}
        <p
          className="text-[11px] text-fg-subtle"
          title={
            phase.overrides.length
              ? phase.overrides.map((o) => `${o.day}: ${o.note || "exception"}`).join("\n")
              : undefined
          }
        >
          {plural(phase.durationDays, "day")} ·{" "}
          {plural(phase.overrides.length, "exception")}
        </p>
      </div>
      <div className="w-56 shrink-0">
        <p className="text-[11px] tabular-nums text-fg-muted">
          {phase.plannedTotal} planned · {phase.contentTotal} created ·{" "}
          <span className="text-[var(--ok)]">{phase.contentDone} uploaded</span>
        </p>
        <div className="mt-1 flex items-center gap-2">
          <ProgressBar
            value={phase.progressPercent}
            color={phase.color}
            className="flex-1"
          />
          <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-fg">
            {Math.round(phase.progressPercent)}%
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <PhaseActions phase={phase} {...actions} />
      </div>
    </div>
  );
}

export default function Phases({ embedded }: { embedded?: boolean } = {}) {
  const queryClient = useQueryClient();
  const [view, setView] = useViewMode("phases", "list");
  const { notify } = useApp();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState<Phase | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [generating, setGenerating] = useState<Phase | null>(null);
  const [viewing, setViewing] = useState<Phase | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Phase | null>(null);
  const [confirmClear, setConfirmClear] = useState<Phase | null>(null);
  const [showingContent, setShowingContent] = useState<Phase | null>(null);

  const { data: phases, isLoading } = useQuery({
    queryKey: ["phases", includeArchived],
    queryFn: () => api.listPhases(includeArchived),
  });

  const invalidate = () => queryClient.invalidateQueries();

  const toggleArchive = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) =>
      api.setPhaseArchived(id, archived),
    onSuccess: invalidate,
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deletePhase(id),
    onSuccess: () => {
      invalidate();
      setConfirmDelete(null);
      notify("Phase deleted — its content was kept", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const clearGenerated = useMutation({
    mutationFn: (id: number) => api.clearGenerated(id),
    onSuccess: (n) => {
      invalidate();
      setConfirmClear(null);
      notify(`Removed ${n} untouched item(s)`, "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const openEdit = (phase: Phase) => {
    setEditing(phase);
    setModalOpen(true);
  };

  const handlers = (phase: Phase) => ({
    onView: () => setViewing(phase),
    onContent: () => setShowingContent(phase),
    onGenerate: () => setGenerating(phase),
    onEdit: () => openEdit(phase),
    onArchive: () => toggleArchive.mutate({ id: phase.id, archived: !phase.archived }),
    onDelete: () => setConfirmDelete(phase),
  });

  const newButton = (
    <Button
      variant="primary"
      size="sm"
      onClick={() => {
        setEditing(null);
        setModalOpen(true);
      }}
    >
      <Plus size={13} /> New phase
    </Button>
  );

  return (
    <>
      {!embedded && <TopBar title="Phases" actions={newButton} />}

      <div className="flex min-h-0 flex-1 flex-col p-4">
        <SectionToolbar
          view={view}
          onViewChange={setView}
          description="A phase is a date range with an upload grid — it generates your schedule."
          includeArchived={includeArchived}
          onIncludeArchivedChange={setIncludeArchived}
          action={newButton}
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <Loading />
          ) : !phases?.length ? (
            <Card>
              <EmptyState
                title="No phases yet"
                message="A phase is a date range with a cadence — it generates your schedule."
                action={
                  <Button variant="primary" onClick={() => setModalOpen(true)}>
                    <Plus size={14} /> New phase
                  </Button>
                }
              />
            </Card>
          ) : view === "grid" ? (
            <div className="grid grid-cols-3 gap-3 pb-1">
              {phases.map((phase) => (
                <PhaseCard key={phase.id} phase={phase} {...handlers(phase)} />
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              {phases.map((phase) => (
                <PhaseRow key={phase.id} phase={phase} {...handlers(phase)} />
              ))}
            </Card>
          )}
        </div>
      </div>

      <PhaseModal
        open={modalOpen}
        phase={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
      />
      <PhaseDetail
        phase={viewing}
        onClose={() => setViewing(null)}
        onEdit={() => {
          const phase = viewing;
          setViewing(null);
          if (phase) openEdit(phase);
        }}
      />
      <ContentListModal
        open={showingContent !== null}
        title={showingContent?.name ?? ""}
        subtitle="Content in this phase"
        numberKind="phase"
        filter={{ phaseId: showingContent?.id, includeArchived: true }}
        onClose={() => setShowingContent(null)}
      />
      <GenerateModal
        open={generating !== null}
        phase={generating}
        onClose={() => setGenerating(null)}
        onClearGenerated={() => setConfirmClear(generating)}
      />
      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete phase"
        message={`Delete “${confirmDelete?.name}”? Its content is kept but will no longer belong to a phase.`}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
      <ConfirmDialog
        open={confirmClear !== null}
        title="Clear generated plan"
        message={`Remove the generated items in “${confirmClear?.name}” that you have not changed? Items you edited, added yourself or uploaded are kept.`}
        confirmLabel="Clear"
        onConfirm={() => confirmClear && clearGenerated.mutate(confirmClear.id)}
        onCancel={() => setConfirmClear(null)}
      />
    </>
  );
}
