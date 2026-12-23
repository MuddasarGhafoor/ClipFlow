import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Calendar,
  Check,
  ChevronDown,
  TrendingUp,
} from "lucide-react";
import { useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { TopBar } from "../components/AppShell";
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Loading,
  ProgressBar,
  Segmented,
  StatTile,
} from "../components/ui";
import { api } from "../lib/api";
import type { GroupStat } from "../lib/types";
import {
  PHASE_STATUS_META,
  STATUS_META,
  STATUS_ORDER,
  addDays,
  cn,
  daysBetween,
  formatDate,
  pct,
  todayISO,
} from "../lib/utils";

const tooltipStyle = {
  background: "var(--elevated)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
  color: "var(--fg)",
};

// Recharts paints each tooltip row in its series colour, which on the dark
// theme leaves the reading unreadable against the panel. The swatch already
// carries the colour, so the text stays plain.
const tooltipItemStyle = { color: "var(--fg)" };
const tooltipLabelStyle = { color: "var(--fg-muted)", fontWeight: 600 };

/**
 * Axis ticks on a round step, dense enough to read a value off a long bar.
 * Recharts' own choice leaves four or five gaps on a wide axis.
 */
function niceTicks(max: number, target = 12): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / target;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag,
  );
  const out = [0];
  for (let t = step; t < max + step; t += step) out.push(Math.round(t));
  return out;
}

// ------------------------------------------------------------- the range

/** The dates any chart may cover: the first phase's start to the last's end. */
interface Bounds {
  min: string;
  max: string;
}

type RangeState =
  | { kind: "preset"; span: number }
  | { kind: "custom"; from: string; to: string };

const PRESETS: { span: number; label: string }[] = [
  { span: 7, label: "7 days" },
  { span: 15, label: "15 days" },
  { span: 30, label: "1 month" },
  { span: 60, label: "2 months" },
  { span: 90, label: "3 months" },
];

const DEFAULT_RANGE: RangeState = { kind: "preset", span: 30 };

function clampDate(value: string, bounds: Bounds | null): string {
  if (!bounds) return value;
  if (value < bounds.min) return bounds.min;
  if (value > bounds.max) return bounds.max;
  return value;
}

/**
 * A preset window is centred on today — half of it behind, half ahead — so the
 * chart always answers "what did I just do and what is coming". Phases fence
 * the window in: rather than collapse against an edge it slides inside, and
 * only shrinks when the phases themselves are shorter than the span.
 */
function resolveRange(state: RangeState, bounds: Bounds | null) {
  if (state.kind === "custom") {
    const from = clampDate(state.from, bounds);
    const to = clampDate(state.to, bounds);
    return { from, to: to < from ? from : to };
  }

  const half = Math.floor(state.span / 2);
  let from = addDays(todayISO(), -half);
  let to = addDays(todayISO(), half);
  if (!bounds) return { from, to };

  const width = daysBetween(from, to);
  if (from < bounds.min) {
    from = bounds.min;
    to = addDays(from, width);
  }
  if (to > bounds.max) {
    to = bounds.max;
    from = addDays(to, -width);
  }
  if (from < bounds.min) from = bounds.min;
  return { from, to };
}

/** "05 Mar" — short enough to sit two of them on one button. */
function shortDate(value: string) {
  return formatDate(value).replace(/,? \d{4}$/, "");
}

function RangePicker({
  value,
  onChange,
  bounds,
}: {
  value: RangeState;
  onChange: (next: RangeState) => void;
  bounds: Bounds | null;
}) {
  const [open, setOpen] = useState(false);
  // The custom dates are edited as a draft and only applied on demand. A date
  // input reports "" while a segment is half typed, so reading it straight
  // into the range made every keystroke snap the window somewhere else.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const resolved = resolveRange(value, bounds);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    setDraft(next && value.kind === "custom" ? { ...resolved } : null);
  };

  const applyDraft = () => {
    if (!draft?.from || !draft?.to) return;
    let from = clampDate(draft.from, bounds);
    let to = clampDate(draft.to, bounds);
    if (to < from) [from, to] = [to, from];
    onChange({ kind: "custom", from, to });
    setDraft(null);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setDraft(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        setDraft(null);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const label =
    value.kind === "custom"
      ? `${shortDate(resolved.from)} → ${shortDate(resolved.to)}`
      : (PRESETS.find((p) => p.span === value.span)?.label ?? "1 month");

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
        className={cn(
          "flex h-9 w-[186px] items-center gap-2 rounded-md border border-border bg-surface px-2.5",
          "text-[13px] text-fg transition-colors hover:border-border-strong",
          open && "border-accent",
        )}
      >
        <Calendar size={14} className="shrink-0 text-fg-subtle" />
        <span className="min-w-0 flex-1 truncate text-left">{label}</span>
        <ChevronDown size={14} className="shrink-0 text-fg-subtle" />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 top-10 z-40 w-[300px] overflow-hidden rounded-md border border-border bg-elevated py-1 shadow-lg"
        >
          {PRESETS.map((preset) => {
            const active = value.kind === "preset" && value.span === preset.span;
            const win = resolveRange({ kind: "preset", span: preset.span }, bounds);
            return (
              <button
                key={preset.span}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange({ kind: "preset", span: preset.span });
                  setDraft(null);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                  active ? "bg-surface-2 text-fg" : "text-fg-muted hover:bg-surface-2",
                )}
              >
                <span className="w-20 shrink-0">{preset.label}</span>
                <span className="min-w-0 flex-1 truncate text-[11px] tabular-nums text-fg-subtle">
                  {shortDate(win.from)} → {shortDate(win.to)}
                </span>
                {active && <Check size={13} className="shrink-0 text-accent" />}
              </button>
            );
          })}

          <div className="my-1 border-t border-border" />

          <button
            type="button"
            role="option"
            aria-selected={draft !== null}
            onClick={() => setDraft({ ...resolved })}
            className={cn(
              "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
              draft !== null || value.kind === "custom"
                ? "bg-surface-2 text-fg"
                : "text-fg-muted hover:bg-surface-2",
            )}
          >
            <span className="flex-1">Custom range</span>
            {value.kind === "custom" && <Check size={13} className="text-accent" />}
          </button>

          {draft && (
            <div className="px-2.5 pb-1 pt-2">
              <div className="flex items-end gap-2">
                <label className="flex-1">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-fg-muted">
                    From
                  </span>
                  <Input
                    type="date"
                    className="h-8 px-1.5"
                    value={draft.from}
                    min={bounds?.min}
                    max={bounds?.max}
                    onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                  />
                </label>
                <label className="flex-1">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-fg-muted">
                    To
                  </span>
                  <Input
                    type="date"
                    className="h-8 px-1.5"
                    value={draft.to}
                    min={bounds?.min}
                    max={bounds?.max}
                    onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                  />
                </label>
              </div>
              <Button
                variant="primary"
                size="sm"
                className="mt-2 w-full justify-center"
                disabled={!draft.from || !draft.to}
                onClick={applyDraft}
              >
                Apply range
              </Button>
            </div>
          )}

          {bounds && (
            <p className="px-2.5 pb-1 pt-2 text-[11px] leading-snug text-fg-subtle">
              Phases run {formatDate(bounds.min)} → {formatDate(bounds.max)}. Nothing
              outside that can be picked.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------- sections

/** A progress list that folds away — some phases carry a hundred rows. */
function CollapsibleCard({
  title,
  subtitle,
  count,
  children,
}: {
  title: string;
  subtitle: string;
  count: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Card>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "group flex w-full items-center justify-between gap-3 px-4 py-3 text-left",
          open && "border-b border-border",
        )}
      >
        <div className="min-w-0">
          <h3 className="truncate text-[13px] font-semibold text-fg">{title}</h3>
          <p className="mt-0.5 truncate text-[12px] text-fg-muted">{subtitle}</p>
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] tabular-nums text-fg-muted">
            {count}
          </span>
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-md border border-border",
              "bg-surface-2 text-fg-muted transition-colors",
              "group-hover:border-border-strong group-hover:text-fg",
            )}
            title={open ? "Collapse" : "Expand"}
          >
            <ChevronDown
              size={18}
              className={cn("transition-transform", !open && "-rotate-90")}
            />
          </span>
        </span>
      </button>
      {open && children}
    </Card>
  );
}

/** Playlists and series read the same way, so one section draws either. */
function GroupProgress({
  title,
  subtitle,
  rows,
  empty,
}: {
  title: string;
  subtitle: string;
  rows: GroupStat[];
  empty: string;
}) {
  return (
    <CollapsibleCard title={title} subtitle={subtitle} count={rows.length}>
      <div className="divide-y divide-border">
        {rows.length === 0 ? (
          <EmptyState title={empty} />
        ) : (
          rows.map((row) => (
            <div key={row.id} className="flex items-center gap-4 px-4 py-3">
              <span
                className="h-8 w-1 shrink-0 rounded-full"
                style={{ background: row.color }}
              />
              <div className="w-56 min-w-0">
                <p className="truncate text-[13px] font-medium">{row.title}</p>
                <p className="text-[11px] text-fg-muted">
                  {row.total} item{row.total === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex-1">
                <ProgressBar value={pct(row.done, row.total)} color={row.color} />
              </div>
              <span className="w-32 text-right text-[12px] tabular-nums text-fg-muted">
                {row.done} / {row.total} uploaded
              </span>
              <span className="w-12 text-right text-[13px] font-semibold tabular-nums">
                {pct(row.done, row.total)}%
              </span>
            </div>
          ))
        )}
      </div>
    </CollapsibleCard>
  );
}

// ----------------------------------------------------------------- page

export default function Reports() {
  const [range, setRange] = useState<RangeState>(DEFAULT_RANGE);
  const [mode, setMode] = useState<"bars" | "lines">("bars");

  // Phases fence the pickable dates, so they are fetched on their own rather
  // than read out of a report the picker itself decides the shape of.
  const { data: phases, isPending: phasesPending } = useQuery({
    queryKey: ["phases", true],
    queryFn: () => api.listPhases(true),
  });

  const bounds = useMemo<Bounds | null>(() => {
    if (!phases || phases.length === 0) return null;
    return {
      min: phases.reduce((a, p) => (p.startDate < a ? p.startDate : a), phases[0].startDate),
      max: phases.reduce((a, p) => (p.endDate > a ? p.endDate : a), phases[0].endDate),
    };
  }, [phases]);

  const chartRange = resolveRange(range, bounds);

  const { data, isPending } = useQuery({
    queryKey: ["report", chartRange.from, chartRange.to],
    queryFn: () => api.reportBundle(chartRange.from, chartRange.to),
    enabled: !phasesPending,
  });

  const daily = data?.daily.map((d) => ({ ...d, label: d.date.slice(5) })) ?? [];
  // Enough labels to read, never so many that they overlap.
  const tickStep = Math.max(0, Math.ceil(daily.length / 14) - 1);

  const statusBars =
    data?.statusCounts.map((s) => ({
      name: STATUS_META[s.status].label,
      count: s.count,
      color: STATUS_META[s.status].color,
    })) ?? [];

  const statusTicks = niceTicks(Math.max(0, ...statusBars.map((s) => s.count)));

  const shorts = data?.typeProgress.find((t) => t.contentType === "short");
  const videos = data?.typeProgress.find((t) => t.contentType === "video");

  return (
    <>
      <TopBar title="Reports" />

      <div className="flex-1 overflow-y-auto p-4">
        <div className="flex flex-col gap-4">
          {isPending || !data ? (
            <Loading />
          ) : (
            <>
              <div className="grid grid-cols-4 gap-4">
                <StatTile label="Total content" value={data.totalContent} />
                <StatTile
                  label="Completed"
                  value={data.totalDone}
                  sub={`${pct(data.totalDone, data.totalContent)}% of everything`}
                  accent="var(--ok)"
                />
                <StatTile
                  label="Remaining"
                  value={data.totalRemaining}
                  accent="var(--accent)"
                />
                <StatTile
                  label="Overdue"
                  value={data.overdue}
                  sub="Past its slot, still open"
                  accent={data.overdue > 0 ? "var(--danger)" : undefined}
                />
              </div>

              <div className="grid grid-cols-4 gap-4">
                <StatTile
                  label="Phases"
                  value={data.phases.length}
                  sub={`${data.phases.filter((p) => p.status === "active").length} active · ${
                    data.phases.filter((p) => p.status === "upcoming").length
                  } upcoming`}
                />
                <StatTile
                  label="Series"
                  value={data.series.length}
                  sub={`${data.series.reduce((n, s) => n + s.total, 0)} items numbered`}
                />
                <StatTile
                  label="Playlists"
                  value={data.playlists.length}
                  sub={`${data.playlists.reduce((n, p) => n + p.total, 0)} items grouped`}
                />
                <StatTile
                  label="Archived"
                  value={data.archived}
                  sub="Hidden from the Content list"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                {[shorts, videos].map(
                  (tp) =>
                    tp && (
                      <Card key={tp.contentType} className="p-4">
                        <div className="flex items-baseline justify-between">
                          <h3 className="text-[13px] font-semibold capitalize">
                            {tp.contentType}s
                          </h3>
                          <span className="text-[13px] tabular-nums text-fg-muted">
                            {tp.done} / {tp.planned}
                          </span>
                        </div>
                        <ProgressBar value={pct(tp.done, tp.planned)} className="mt-3" />
                        <p className="mt-2 text-[12px] text-fg-muted">
                          {tp.remaining} remaining · {pct(tp.done, tp.planned)}% uploaded
                        </p>
                      </Card>
                    ),
                )}
              </div>

              <Card>
                <CardHeader
                  className="items-center"
                  title={<span className="text-[16px]">Daily activity</span>}
                  action={
                    <div className="flex shrink-0 items-center gap-2">
                      <RangePicker value={range} onChange={setRange} bounds={bounds} />
                      <Segmented
                        value={mode}
                        onChange={setMode}
                        options={[
                          {
                            value: "bars" as const,
                            title: "One stacked bar per day",
                            label: <BarChart3 size={14} />,
                          },
                          {
                            value: "lines" as const,
                            title: "A line per status",
                            label: <TrendingUp size={14} />,
                          },
                        ]}
                      />
                    </div>
                  }
                />
                <div className="h-72 px-2 py-3">
                  {daily.length === 0 ? (
                    <EmptyState title="No content in this range" />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      {mode === "bars" ? (
                        <BarChart data={daily}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="var(--border)"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            interval={tickStep}
                            tick={{ fontSize: 11, fill: "var(--fg-subtle)" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 11, fill: "var(--fg-subtle)" }}
                            axisLine={false}
                            tickLine={false}
                            width={26}
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            itemStyle={tooltipItemStyle}
                            labelStyle={tooltipLabelStyle}
                            cursor={{ fill: "var(--surface-2)" }}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          {STATUS_ORDER.map((status) => (
                            <Bar
                              key={status}
                              dataKey={status}
                              name={STATUS_META[status].label}
                              stackId="a"
                              fill={STATUS_META[status].color}
                            />
                          ))}
                        </BarChart>
                      ) : (
                        <LineChart data={daily}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="var(--border)"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            interval={tickStep}
                            tick={{ fontSize: 11, fill: "var(--fg-subtle)" }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            allowDecimals={false}
                            tick={{ fontSize: 11, fill: "var(--fg-subtle)" }}
                            axisLine={false}
                            tickLine={false}
                            width={26}
                          />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            itemStyle={tooltipItemStyle}
                            labelStyle={tooltipLabelStyle}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          {STATUS_ORDER.map((status) => (
                            <Line
                              key={status}
                              type="monotone"
                              dataKey={status}
                              name={STATUS_META[status].label}
                              stroke={STATUS_META[status].color}
                              strokeWidth={2}
                              dot={false}
                              activeDot={{ r: 3 }}
                            />
                          ))}
                        </LineChart>
                      )}
                    </ResponsiveContainer>
                  )}
                </div>
              </Card>

              <Card>
                <CardHeader title="Content by status" subtitle="Across all phases" />
                <div className="h-64 px-2 py-3">
                  {data.totalContent === 0 ? (
                    <EmptyState title="No content yet" />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={statusBars} layout="vertical" margin={{ left: 18 }}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--border)"
                          horizontal={false}
                        />
                        <XAxis
                          type="number"
                          allowDecimals={false}
                          domain={[0, statusTicks[statusTicks.length - 1]]}
                          ticks={statusTicks}
                          interval={0}
                          tick={{ fontSize: 11, fill: "var(--fg-subtle)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={80}
                          tick={{ fontSize: 11, fill: "var(--fg-subtle)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          itemStyle={tooltipItemStyle}
                          labelStyle={tooltipLabelStyle}
                          cursor={{ fill: "var(--surface-2)" }}
                        />
                        <Bar dataKey="count" name="Items" radius={[0, 4, 4, 0]}>
                          {statusBars.map((s) => (
                            <Cell key={s.name} fill={s.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Card>

              <CollapsibleCard
                title="Phase progress"
                subtitle="Planned versus uploaded"
                count={data.phases.length}
              >
                <div className="divide-y divide-border">
                  {data.phases.length === 0 ? (
                    <EmptyState title="No phases yet" />
                  ) : (
                    data.phases.map((p) => (
                      <div key={p.id} className="flex items-center gap-4 px-4 py-3">
                        <span
                          className="h-8 w-1 shrink-0 rounded-full"
                          style={{ background: p.color }}
                        />
                        <div className="w-56 min-w-0">
                          <p className="truncate text-[13px] font-medium">{p.name}</p>
                          <p className="text-[11px] text-fg-muted">
                            {formatDate(p.startDate)} → {formatDate(p.endDate)} ·{" "}
                            {PHASE_STATUS_META[p.status].label}
                          </p>
                        </div>
                        <div className="flex-1">
                          <ProgressBar value={p.progressPercent} color={p.color} />
                        </div>
                        <span className="w-32 text-right text-[12px] tabular-nums text-fg-muted">
                          {p.contentDone} / {p.plannedTotal} planned
                        </span>
                        <span className="w-12 text-right text-[13px] font-semibold tabular-nums">
                          {Math.round(p.progressPercent)}%
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </CollapsibleCard>

              <GroupProgress
                title="Series progress"
                subtitle="Uploaded out of everything numbered in each series"
                rows={data.series}
                empty="No series yet"
              />

              <GroupProgress
                title="Playlist progress"
                subtitle="Uploaded out of everything in each playlist"
                rows={data.playlists}
                empty="No playlists yet"
              />

              <p className="pb-2 text-center text-[11px] text-fg-subtle">
                Generated {data.generatedAt.replace("T", " ")}
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}
