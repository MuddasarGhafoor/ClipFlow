import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { TopBar } from "../components/AppShell";
import { ContentEditor, ContentViewer } from "../components/ContentEditor";
import { Button, Card, EmptyState, Loading } from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { CalendarDay, Content } from "../lib/types";
import {
  DONE_STATUSES,
  STATUS_META,
  TYPE_META,
  WEEKDAYS,
  addDays,
  cn,
  formatDate,
  formatTime,
  fromISODate,
  toISODate,
  todayISO,
  weekdayIndex,
} from "../lib/utils";

/** First visible cell: the Monday on or before the 1st of the month. */
function monthGridStart(anchor: string): string {
  const d = fromISODate(anchor);
  const first = toISODate(new Date(d.getFullYear(), d.getMonth(), 1));
  return addDays(first, -weekdayIndex(first));
}

function isDone(item: Content) {
  return DONE_STATUSES.includes(item.status);
}

/** What went out already keeps the day it went out on. */
function canMove(item: Content) {
  return item.status !== "published";
}

/** One dot per item, so a day reads as "how many, how far along" at a glance. */
function DayDots({ items }: { items: Content[] }) {
  const shown = items.slice(0, 6);
  return (
    <div className="flex min-w-0 items-center gap-[3px] overflow-hidden">
      {shown.map((item) => (
        <span
          key={item.id}
          className={cn(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            !isDone(item) && "opacity-40",
          )}
          style={{ background: STATUS_META[item.status].color }}
        />
      ))}
      {items.length > shown.length && (
        <span className="text-[9px] text-fg-subtle">+{items.length - shown.length}</span>
      )}
    </div>
  );
}

interface Drag {
  item: Content;
  x: number;
  y: number;
  /** The day under the pointer. */
  over: string | null;
}

/**
 * Dragging with the pointer rather than the browser's own drag and drop, which
 * the desktop window keeps for files. A press that barely moves stays a click.
 */
function useDayDrag(onDrop: (item: Content, date: string) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const stop = useRef<() => void>(() => undefined);
  const dragged = useRef(false);
  useEffect(() => () => stop.current(), []);

  const start = (item: Content) => (e: React.PointerEvent) => {
    dragged.current = false;
    if (e.button !== 0) return;
    const from = { x: e.clientX, y: e.clientY };
    let over: string | null = null;

    const move = (ev: PointerEvent) => {
      if (!dragged.current && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 5) return;
      dragged.current = true;
      over =
        document
          .elementFromPoint(ev.clientX, ev.clientY)
          ?.closest<HTMLElement>("[data-day]")?.dataset.day ?? null;
      setDrag({ item, x: ev.clientX, y: ev.clientY, over });
    };
    const up = () => {
      stop.current();
      if (dragged.current && over && over !== item.plannedDate) drop.current(item, over);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") stop.current();
    };
    stop.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop.current);
      window.removeEventListener("keydown", key);
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop.current);
    window.addEventListener("keydown", key);
  };

  /** The click that ends a drag is not a click on the item. */
  const wasDragged = () => dragged.current;
  return { drag, start, wasDragged };
}

export default function CalendarPage() {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [anchor, setAnchor] = useState(todayISO());
  const [selected, setSelected] = useState(todayISO());
  const [viewing, setViewing] = useState<Content | null>(null);
  const [editing, setEditing] = useState<Content | null>(null);

  const start = useMemo(() => monthGridStart(anchor), [anchor]);
  const end = addDays(start, 41);

  const { data, isLoading } = useQuery({
    queryKey: ["calendar", start, end],
    queryFn: () => api.calendarRange(start, end),
  });

  const move = useMutation({
    mutationFn: ({ item, date }: { item: Content; date: string }) =>
      api.updateContent(item.id, { plannedDate: date }),
    onSuccess: (_, { item, date }) => {
      const clash = data
        ?.find((d) => d.date === date)
        ?.items.some(
          (i) =>
            i.contentType === item.contentType &&
            i.plannedTime === item.plannedTime &&
            i.status !== "cancelled",
        );
      queryClient.invalidateQueries();
      notify(
        clash
          ? `Moved to ${formatDate(date)}, where ${formatTime(item.plannedTime)} was already taken`
          : `Moved to ${formatDate(date)}`,
        clash ? "info" : "success",
      );
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });
  const { drag, start: startDrag, wasDragged } = useDayDrag((item, date) =>
    move.mutate({ item, date }),
  );

  const anchorDate = fromISODate(anchor);
  const monthLabel = anchorDate.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  const shiftMonth = (dir: number) => {
    const d = fromISODate(anchor);
    const next = toISODate(new Date(d.getFullYear(), d.getMonth() + dir, 1));
    setAnchor(next);
    setSelected(next);
  };

  const days: CalendarDay[] = data ?? [];
  const selectedDay = days.find((d) => d.date === selected);
  // The grid also shows the ends of the neighbouring months.
  const monthItems = days
    .filter((d) => d.date.slice(0, 7) === anchor.slice(0, 7))
    .flatMap((d) => d.items);
  const total = monthItems.length;
  const done = monthItems.filter(isDone).length;

  return (
    <>
      <TopBar title="Calendar" />

      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div className="mb-3 flex items-center gap-2">
          <Button size="icon" onClick={() => shiftMonth(-1)} title="Previous month">
            <ChevronLeft size={15} />
          </Button>
          <Button size="icon" onClick={() => shiftMonth(1)} title="Next month">
            <ChevronRight size={15} />
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setAnchor(todayISO());
              setSelected(todayISO());
            }}
          >
            Today
          </Button>
          <h2 className="ml-2 text-[14px] font-semibold">{monthLabel}</h2>
          <div className="flex-1" />
          <span className="text-[12px] text-fg-muted">
            {done} of {total} uploaded this month
          </span>
        </div>

        <div className="flex min-h-0 flex-1 gap-4">
          {/* ------------------------------------------------- the grid */}
          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="grid shrink-0 grid-cols-7 border-b border-border bg-surface-2">
              {WEEKDAYS.map((d) => (
                <div
                  key={d}
                  className="px-2 py-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-fg-muted"
                >
                  {d}
                </div>
              ))}
            </div>

            {isLoading ? (
              <Loading />
            ) : (
              <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
                {days.map((day) => {
                  const isToday = day.date === todayISO();
                  const isSelected = day.date === selected;
                  const inMonth =
                    fromISODate(day.date).getMonth() === anchorDate.getMonth();
                  const dayDone = day.items.filter(isDone).length;

                  return (
                    <button
                      key={day.date}
                      data-day={day.date}
                      onClick={() => setSelected(day.date)}
                      className={cn(
                        "flex flex-col border-b border-r border-border p-2 text-left transition-colors",
                        !inMonth && "bg-surface-2/40",
                        isSelected ? "bg-accent-soft" : "hover:bg-surface-2",
                        drag?.over === day.date && "outline-2 -outline-offset-2 outline-accent",
                      )}
                    >
                      {/* Date at the top, the day's work along the bottom edge -
                          so every cell reads the same way down a column. */}
                      <span
                        className={cn(
                          "flex h-5 min-w-5 shrink-0 items-center justify-center self-start rounded-full px-1 text-[11px] tabular-nums",
                          isToday
                            ? "bg-accent font-semibold text-accent-fg"
                            : inMonth
                              ? "text-fg"
                              : "text-fg-subtle",
                        )}
                      >
                        {fromISODate(day.date).getDate()}
                      </span>

                      <div className="flex-1" />

                      {day.items.length > 0 && (
                        <div className="flex w-full items-end justify-between gap-1.5">
                          <DayDots items={day.items} />
                          <span className="shrink-0 text-[11px] leading-none tabular-nums text-fg-muted">
                            {dayDone}/{day.items.length}
                          </span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {/* ------------------------------------------- selected day */}
          <Card className="flex w-80 shrink-0 flex-col overflow-hidden">
            <div className="shrink-0 border-b border-border px-4 py-2.5">
              <h3 className="text-[13px] font-semibold">
                {formatDate(selected, "long")}
              </h3>
              <p className="text-[12px] text-fg-muted">
                {selectedDay?.items.length
                  ? `${selectedDay.items.filter(isDone).length} of ${
                      selectedDay.items.length
                    } uploaded`
                  : "Nothing planned"}
              </p>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {!selectedDay?.items.length ? (
                <EmptyState
                  title="Nothing on this day"
                  message="Pick another day, or generate a schedule from a phase."
                />
              ) : (
                selectedDay.items.map((item) => (
                  <button
                    key={item.id}
                    title={canMove(item) ? "Drag to another day to move it" : undefined}
                    onPointerDown={canMove(item) ? startDrag(item) : undefined}
                    onClick={() => {
                      if (!canMove(item) || !wasDragged()) setViewing(item);
                    }}
                    className={cn(
                      "flex w-full select-none flex-col items-start gap-1 border-b border-border px-4 py-2.5 text-left last:border-0 hover:bg-surface-2",
                      drag?.item.id === item.id && "opacity-40",
                    )}
                  >
                    <div className="flex w-full items-center gap-2">
                      <span className="text-[12px] font-medium tabular-nums">
                        {formatTime(item.plannedTime)}
                      </span>
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: STATUS_META[item.status].color }}
                      />
                      <span className="text-[11px] text-fg-muted">
                        {STATUS_META[item.status].label}
                      </span>
                      <div className="flex-1" />
                      <span className="text-[11px] text-fg-subtle">
                        {TYPE_META[item.contentType].short}
                        {item.contentNumber}
                      </span>
                    </div>
                    <span className="w-full truncate text-[13px]">
                      {item.title || <em className="text-fg-subtle">Untitled</em>}
                    </span>
                    {item.seriesLabel && (
                      <span className="text-[11px] text-fg-subtle">{item.seriesLabel}</span>
                    )}
                  </button>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {drag && (
        <div
          className="pointer-events-none fixed z-50 flex max-w-60 cursor-grabbing items-center gap-2 rounded-md border border-accent bg-elevated px-3 py-1.5 text-[12px] shadow-lg"
          style={{ left: drag.x + 12, top: drag.y + 8 }}
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ background: STATUS_META[drag.item.status].color }}
          />
          <span className="truncate">{drag.item.title || "Untitled"}</span>
          {drag.over && (
            <span className="shrink-0 text-fg-muted">{formatDate(drag.over)}</span>
          )}
        </div>
      )}

      <ContentViewer
        item={viewing}
        onClose={() => setViewing(null)}
        onEdit={() => {
          setEditing(viewing);
          setViewing(null);
        }}
      />
      <ContentEditor open={editing !== null} item={editing} onClose={() => setEditing(null)} />
    </>
  );
}
