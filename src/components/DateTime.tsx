import { Calendar, ChevronLeft, ChevronRight, Clock, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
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
import { Popover } from "./Dropdown";
import { Button, Input } from "./ui";

const boxStyles =
  "flex w-full items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px] " +
  "transition-colors hover:border-border-strong focus:outline-none focus-visible:border-accent " +
  "disabled:pointer-events-none disabled:opacity-50";

// --------------------------------------------------------------- date

export function DatePicker({
  value,
  onChange,
  min,
  max,
  clearable,
  disabled,
  placeholder = "Pick a date",
  className,
}: {
  /** ISO date, "" when nothing is picked. */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  clearable?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const today = todayISO();

  const allowed = (day: string) => (!min || day >= min) && (!max || day <= max);
  const show = () => {
    const start = value || (allowed(today) ? today : (max && today > max ? max : min) || today);
    setMonth(`${start.slice(0, 7)}-01`);
    setOpen(true);
  };
  const shift = (by: number) => {
    const d = fromISODate(month);
    setMonth(toISODate(new Date(d.getFullYear(), d.getMonth() + by, 1)));
  };
  const pick = (day: string) => {
    onChange(day);
    setOpen(false);
  };
  const first = month && addDays(month, -weekdayIndex(month));

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
        className={cn(boxStyles, "h-9", open && "border-accent", className)}
      >
        <Calendar size={13} className="shrink-0 text-fg-subtle" />
        <span
          className={cn(
            "min-w-0 flex-1 truncate text-left tabular-nums",
            value ? "text-fg" : "text-fg-subtle",
          )}
        >
          {value ? formatDate(value) : placeholder}
        </span>
      </button>

      <Popover anchor={button} open={open} onClose={() => setOpen(false)} className="p-2">
        <div className="mb-1 flex items-center gap-1">
          <Button size="icon" variant="ghost" title="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft size={14} />
          </Button>
          <span className="flex-1 text-center text-[13px] font-semibold">
            {month &&
              fromISODate(month).toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
              })}
          </span>
          <Button size="icon" variant="ghost" title="Next month" onClick={() => shift(1)}>
            <ChevronRight size={14} />
          </Button>
        </div>
        <div className="grid grid-cols-7">
          {WEEKDAYS.map((d) => (
            <span
              key={d}
              className="flex h-6 w-8 items-center justify-center text-[10px] font-semibold uppercase text-fg-subtle"
            >
              {d.slice(0, 2)}
            </span>
          ))}
          {first &&
            Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((day) => (
              <button
                key={day}
                type="button"
                disabled={!allowed(day)}
                onClick={() => pick(day)}
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-md text-[12px] tabular-nums",
                  "disabled:pointer-events-none disabled:opacity-30",
                  day === value
                    ? "bg-accent font-semibold text-accent-fg"
                    : cn(
                        "hover:bg-surface-2",
                        day.slice(0, 7) === month.slice(0, 7) ? "text-fg" : "text-fg-subtle",
                        day === today && "font-semibold text-accent",
                      ),
                )}
              >
                {Number(day.slice(8))}
              </button>
            ))}
        </div>
        <div className="mt-1 flex justify-between border-t border-border pt-1.5">
          <Button size="sm" variant="ghost" disabled={!allowed(today)} onClick={() => pick(today)}>
            Today
          </Button>
          {clearable && value && (
            <Button size="sm" variant="ghost" onClick={() => pick("")}>
              Clear
            </Button>
          )}
        </div>
      </Popover>
    </>
  );
}

// --------------------------------------------------------------- time

const two = (n: number) => String(n).padStart(2, "0");

/** "9", "9:30", "21:30", "9:30 pm", "930pm" - whatever a person types. */
export function readTime(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})(?:[:. ]?(\d{2}))?\s*([ap])?\.?(?:m\.?)?$/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : `${two(hour)}:${two(minute)}`;
}

function TimeColumn({
  values,
  current,
  onPick,
}: {
  values: { value: number; label: string }[];
  current: number;
  onPick: (value: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = box.current;
    const active = list?.querySelector<HTMLElement>("[data-active=true]");
    if (list && active) {
      list.scrollTop = active.offsetTop - list.clientHeight / 2 + active.clientHeight / 2;
    }
    // Only when the panel opens: scrolling on every click would move the list
    // out from under the pointer.
  }, []);

  return (
    <div ref={box} className="relative h-44 flex-1 overflow-y-auto p-1">
      {values.map((v) => (
        <button
          key={v.value}
          type="button"
          data-active={v.value === current}
          onClick={() => onPick(v.value)}
          className={cn(
            "flex h-7 w-full items-center justify-center rounded-md text-[12px] tabular-nums",
            v.value === current
              ? "bg-accent font-semibold text-accent-fg"
              : "text-fg hover:bg-surface-2",
          )}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

export function TimePicker({
  value,
  onChange,
  compact,
  className,
}: {
  /** "HH:MM", "" when empty. */
  value: string;
  onChange: (value: string) => void;
  /** No icon and small type, for a column heading. */
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [hour, minute] = (value || "12:00").split(":").map(Number);
  const set = (h: number, m: number) => {
    setTyped(null);
    onChange(`${two(h)}:${two(m)}`);
  };
  const close = () => {
    setOpen(false);
    setTyped(null);
  };

  const minutes = Array.from({ length: 12 }, (_, i) => i * 5);
  if (!minutes.includes(minute)) minutes.push(minute);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={cn(
          boxStyles,
          compact ? "h-7 justify-center px-0.5 text-[11px]" : "h-9",
          open && "border-accent",
          className,
        )}
      >
        {!compact && <Clock size={13} className="shrink-0 text-fg-subtle" />}
        <span className={cn("truncate tabular-nums", value ? "text-fg" : "text-fg-subtle")}>
          {value ? formatTime(value) : "Time"}
        </span>
      </button>

      <Popover anchor={button} open={open} onClose={close} minWidth={190}>
        <div className="border-b border-border p-1.5">
          <Input
            autoFocus
            className="h-8 text-center tabular-nums"
            value={typed ?? (value ? formatTime(value) : "")}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setTyped(e.target.value);
              const read = readTime(e.target.value);
              if (read) onChange(read);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") close();
            }}
          />
        </div>
        <div className="flex divide-x divide-border">
          <TimeColumn
            values={Array.from({ length: 12 }, (_, i) => ({ value: i, label: String(i || 12) }))}
            current={hour % 12}
            onPick={(h) => set(h + (hour >= 12 ? 12 : 0), minute)}
          />
          <TimeColumn
            values={minutes.sort((a, b) => a - b).map((m) => ({ value: m, label: two(m) }))}
            current={minute}
            onPick={(m) => set(hour, m)}
          />
          <TimeColumn
            values={[
              { value: 0, label: "AM" },
              { value: 12, label: "PM" },
            ]}
            current={hour >= 12 ? 12 : 0}
            onPick={(half) => set((hour % 12) + half, minute)}
          />
        </div>
      </Popover>
    </>
  );
}

// ------------------------------------------------------------- number

/** A whole number with its own minus and plus. */
export function NumberField({
  value,
  onChange,
  min,
  max,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  className?: string;
}) {
  // Half-typed text stays in the box and is only settled on leaving it.
  const [typed, setTyped] = useState<string | null>(null);
  const set = (n: number) => {
    setTyped(null);
    const next = Math.max(min, Math.min(max, n));
    if (next !== value) onChange(next);
  };
  const step =
    "flex h-full w-8 shrink-0 items-center justify-center text-fg-muted hover:bg-surface-2 " +
    "hover:text-fg disabled:pointer-events-none disabled:opacity-35";

  return (
    <div
      className={cn(
        "flex h-9 items-center overflow-hidden rounded-md border border-border bg-surface",
        "transition-colors focus-within:border-accent hover:border-border-strong",
        className,
      )}
    >
      <button type="button" title="Less" disabled={value <= min} onClick={() => set(value - 1)} className={step}>
        <Minus size={12} />
      </button>
      <input
        inputMode="numeric"
        value={typed ?? String(value)}
        onChange={(e) => {
          const text = e.target.value.replace(/\D/g, "");
          setTyped(text);
          const n = Number(text);
          if (text && n >= min && n <= max && n !== value) onChange(n);
        }}
        onBlur={() => set(typed ? Number(typed) : value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            set(value + (e.key === "ArrowUp" ? 1 : -1));
          }
        }}
        className="h-full w-full min-w-0 bg-transparent text-center text-[13px] tabular-nums text-fg outline-none"
      />
      <button type="button" title="More" disabled={value >= max} onClick={() => set(value + 1)} className={step}>
        <Plus size={12} />
      </button>
    </div>
  );
}
