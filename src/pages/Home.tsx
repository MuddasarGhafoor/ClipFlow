import { useQuery } from "@tanstack/react-query";
import { CloudUpload, Eye } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { TopBar } from "../components/AppShell";
import { ContentEditor, ContentViewer } from "../components/ContentEditor";
import { StatusMenu } from "../components/StatusSelect";
import { Badge, Button, Card, EmptyState, Loading } from "../components/ui";
import { api } from "../lib/api";
import type { Content, DashboardStats } from "../lib/types";
import {
  PHASE_STATUS_META,
  STATUS_META,
  STATUS_ORDER,
  TYPE_META,
  cn,
  formatDate,
  formatTime,
  pct,
  plural,
  relativeDay,
  todayISO,
} from "../lib/utils";

/** A number with a label. Used in strips, where the dividers do the framing. */
function Stat({
  label,
  value,
  tone,
  small,
}: {
  label: string;
  value: number | string;
  tone?: string;
  /** Dates and cadences are words, not counts — they read better set smaller. */
  small?: boolean;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[11px] uppercase tracking-wide text-fg-muted">{label}</p>
      <p
        className={cn(
          "mt-1 truncate font-semibold leading-none tabular-nums",
          small ? "mt-1.5 text-[15px]" : "text-[22px]",
        )}
        style={tone ? { color: tone } : undefined}
      >
        {value}
      </p>
    </div>
  );
}

/** Evenly spaced stats with hairlines between them. */
function StatStrip({ children }: { children: React.ReactNode[] }) {
  return (
    <div className="flex items-stretch">
      {children.map((child, i) => (
        <div
          key={i}
          className={cn(
            "flex-1 px-4 first:pl-0 last:pr-0",
            i > 0 && "border-l border-border",
          )}
        >
          {child}
        </div>
      ))}
    </div>
  );
}

function SectionCard({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col overflow-hidden", className)}>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-2.5">
        <div className="min-w-0">
          <h3 className="truncate text-[13px] font-semibold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[12px] text-fg-muted">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** One of today's uploads: what it is, where it goes, and when. */
function TodayRow({ item, onView }: { item: Content; onView: () => void }) {
  return (
    <div className="flex items-center gap-3 border-b border-border px-4 py-2 text-[13px] last:border-0 hover:bg-surface-2">
      <button
        onClick={onView}
        className="min-w-0 flex-1 truncate text-left hover:text-accent"
        title={item.title}
      >
        {item.title || <em className="text-fg-subtle">Untitled</em>}
      </button>
      <span className="w-12 shrink-0 text-[11px] text-fg-subtle">
        {TYPE_META[item.contentType].label}
      </span>
      <span className="w-32 shrink-0 truncate text-[11px] text-fg-subtle">
        {item.playlistTitle ?? "—"}
      </span>
      <span className="w-24 shrink-0">
        <StatusMenu item={item} />
      </span>
      <span className="w-20 shrink-0 text-right text-[11px] tabular-nums text-fg-muted">
        {formatTime(item.plannedTime)}
      </span>
      <Button size="icon" variant="ghost" title="View everything" onClick={onView}>
        <Eye size={13} />
      </Button>
    </div>
  );
}

/** Where everything sits in the pipeline — every status, even the empty ones. */
function Pipeline({ counts }: { counts: DashboardStats["statusCounts"] }) {
  const rows = STATUS_ORDER.map((status) => ({
    status,
    count: counts.find((c) => c.status === status)?.count ?? 0,
  }));
  const max = Math.max(1, ...rows.map((r) => r.count));

  return (
    <div className="flex flex-col gap-2 px-4 py-3">
      {rows.map(({ status, count }) => (
        <div key={status} className="flex items-center gap-2">
          <span className="w-20 shrink-0 truncate text-[12px] text-fg-muted">
            {STATUS_META[status].label}
          </span>
          <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(count / max) * 100}%`,
                background: STATUS_META[status].color,
              }}
            />
          </div>
          <span className="w-7 shrink-0 text-right text-[12px] tabular-nums">{count}</span>
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const [viewing, setViewing] = useState<Content | null>(null);
  const [editing, setEditing] = useState<Content | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: api.dashboardStats,
  });

  const phase = data?.activePhase;
  // Today plus a fortnight: the same month of data the report draws, cut to
  // the part that is close enough to act on.
  const chart =
    data?.next30Days.slice(0, 16).map((d) => ({
      label: d.date.slice(8),
      done: d.done,
      left: Math.max(0, d.total - d.done),
    })) ?? [];

  // The upload grid is the real cadence; the per-day numbers are the fallback.
  const perDay = phase
    ? {
        shorts:
          phase.slots.filter((s) => s.contentType === "short").length ||
          phase.shortsPerDay,
        videos:
          phase.slots.filter((s) => s.contentType === "video").length ||
          phase.videosPerDay,
      }
    : { shorts: 0, videos: 0 };

  return (
    <>
      <TopBar title="Home" />
      <div className="flex-1 overflow-y-auto p-4">
        {isLoading || !data ? (
          <Loading />
        ) : (
          <div className="flex flex-col gap-3">
            {/* ------------------------------------------ whole channel */}
            <Card className="px-4 py-3">
              <StatStrip>
                <Stat label="All content" value={data.totalContent} />
                <Stat label="Uploaded" value={data.totalDone} tone="var(--ok)" />
                <Stat label="Still open" value={data.totalPending} />
                <Stat
                  label="Overdue"
                  value={data.overdue}
                  tone={data.overdue > 0 ? "var(--danger)" : undefined}
                />
              </StatStrip>
            </Card>

            {/* ------------------------------------------- active phase */}
            <Card className="p-4">
              {phase ? (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3.5 w-1 shrink-0 rounded-full"
                        style={{ background: phase.color }}
                      />
                      <h2 className="truncate text-[14px] font-semibold">{phase.name}</h2>
                      <Badge color={PHASE_STATUS_META[phase.status].color}>
                        {PHASE_STATUS_META[phase.status].label}
                      </Badge>
                    </div>
                    <p className="shrink-0 text-[22px] font-semibold leading-none tabular-nums">
                      {Math.round(phase.progressPercent)}%
                    </p>
                  </div>

                  {/* Two segments: what is uploaded, and what merely exists. */}
                  <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-border">
                    <div
                      className="transition-[width] duration-500"
                      style={{
                        width: `${pct(phase.contentDone, phase.plannedTotal)}%`,
                        background: phase.color,
                      }}
                    />
                    <div
                      className="opacity-35 transition-[width] duration-500"
                      style={{
                        width: `${pct(
                          Math.max(0, phase.contentTotal - phase.contentDone),
                          phase.plannedTotal,
                        )}%`,
                        background: phase.color,
                      }}
                    />
                  </div>

                  <div className="mt-3 border-t border-border pt-3">
                    <StatStrip>
                      <Stat label="Planned" value={phase.plannedTotal} />
                      <Stat label="Created" value={phase.contentTotal} />
                      <Stat label="Uploaded" value={phase.contentDone} tone="var(--ok)" />
                      <Stat
                        label="Left to make"
                        value={Math.max(0, phase.plannedTotal - phase.contentTotal)}
                      />
                      <Stat
                        label="Left to upload"
                        value={Math.max(0, phase.plannedTotal - phase.contentDone)}
                      />
                    </StatStrip>
                  </div>

                  {/* The same five boxes again, for the dates behind them. */}
                  <div className="mt-3 border-t border-border pt-3">
                    <StatStrip>
                      <Stat small label="Start date" value={formatDate(phase.startDate)} />
                      <Stat small label="End date" value={formatDate(phase.endDate)} />
                      <Stat
                        small
                        label="Day"
                        value={`${phase.daysElapsed} / ${phase.durationDays}`}
                      />
                      <Stat small label="Days left" value={phase.daysRemaining} />
                      <Stat
                        small
                        label="Per day"
                        value={`${plural(perDay.shorts, "short")} · ${plural(
                          perDay.videos,
                          "video",
                        )}`}
                      />
                    </StatStrip>
                  </div>
                </>
              ) : (
                <EmptyState
                  title="No active phase"
                  message="A phase whose dates contain today shows its progress here."
                  action={
                    <Link to="/library/phases">
                      <Button variant="primary" size="sm">
                        Go to phases
                      </Button>
                    </Link>
                  }
                />
              )}
            </Card>

            {/* ---------------------------------- today, and what's next */}
            <div className="grid grid-cols-3 gap-3">
              <SectionCard
                className="col-span-2"
                title={`Today · ${formatDate(todayISO(), "long")}`}
                subtitle={
                  data.todayTotal === 0
                    ? "Nothing scheduled"
                    : `${data.todayDone} of ${data.todayTotal} uploaded · ${pct(
                        data.todayDone,
                        data.todayTotal,
                      )}%`
                }
                action={
                  <div className="flex shrink-0 items-center gap-3">
                    <Link
                      to="/library/content"
                      className="text-[12px] font-medium text-accent"
                    >
                      All content →
                    </Link>
                    {data.overdue + data.todayTotal - data.todayDone > 0 && (
                      <Link to="/upload">
                        <Button variant="primary" size="sm">
                          <CloudUpload size={13} /> Start uploading
                        </Button>
                      </Link>
                    )}
                  </div>
                }
              >
                {data.today.length === 0 ? (
                  <EmptyState
                    title="Nothing planned today"
                    message="Generate a schedule from your active phase to fill the calendar."
                  />
                ) : (
                  data.today.map((item) => (
                    <TodayRow key={item.id} item={item} onView={() => setViewing(item)} />
                  ))
                )}
              </SectionCard>

              <SectionCard
                title="Coming up"
                subtitle="Next on the schedule"
                action={
                  <Link to="/calendar" className="shrink-0 text-[12px] font-medium text-accent">
                    Calendar →
                  </Link>
                }
              >
                {data.upcoming.length === 0 ? (
                  <EmptyState title="Nothing scheduled ahead" />
                ) : (
                  data.upcoming.slice(0, 7).map((item) => (
                    <button
                      key={item.id}
                      onClick={() => setViewing(item)}
                      className="flex w-full items-center gap-2 border-b border-border px-4 py-2 text-left last:border-0 hover:bg-surface-2"
                    >
                      <span className="w-16 shrink-0 text-[11px] text-fg-muted">
                        {relativeDay(item.plannedDate)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px]">
                        {item.title || <em className="text-fg-subtle">Untitled</em>}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">
                        {TYPE_META[item.contentType].short}
                        {item.contentNumber}
                      </span>
                    </button>
                  ))
                )}
              </SectionCard>
            </div>

            {/* ---------------------------------- the month, and status */}
            <div className="grid grid-cols-3 gap-3">
              <SectionCard
                className="col-span-2"
                title="The next 15 days"
                subtitle="Uploaded against everything scheduled"
                action={
                  <Link to="/reports" className="shrink-0 text-[12px] font-medium text-accent">
                    Full report →
                  </Link>
                }
              >
                <div className="h-44 px-2 py-3">
                  {chart.every((d) => d.done + d.left === 0) ? (
                    <EmptyState title="Nothing planned in the next 15 days" />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chart} barCategoryGap={2}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--border)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          interval={0}
                          tick={{ fontSize: 10, fill: "var(--fg-subtle)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          allowDecimals={false}
                          width={20}
                          tick={{ fontSize: 10, fill: "var(--fg-subtle)" }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: "var(--surface-2)" }}
                          contentStyle={{
                            background: "var(--elevated)",
                            border: "1px solid var(--border)",
                            borderRadius: 6,
                            fontSize: 12,
                            color: "var(--fg)",
                          }}
                        />
                        <Bar dataKey="done" name="Uploaded" stackId="a" fill="var(--ok)" />
                        <Bar
                          dataKey="left"
                          name="To do"
                          stackId="a"
                          fill="var(--accent)"
                          radius={[2, 2, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </SectionCard>

              <SectionCard title="Where everything sits" subtitle="Across all content">
                <Pipeline counts={data.statusCounts} />
              </SectionCard>
            </div>
          </div>
        )}
      </div>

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
