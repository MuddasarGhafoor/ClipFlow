import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, CheckCheck, Copy, Pencil, SkipForward, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { TopBar } from "../components/AppShell";
import { ContentEditor } from "../components/ContentEditor";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Loading,
  ProgressBar,
  Segmented,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { Content, ContentStatus } from "../lib/types";
import {
  DONE_STATUSES,
  OPEN_STATUSES,
  STATUS_META,
  TYPE_META,
  addDays,
  cn,
  formatDate,
  formatTime,
  splitTags,
  todayISO,
} from "../lib/utils";

type Span = "today" | "week" | "all";
type Part = "title" | "description" | "tags";

const isDone = (item: Content) => DONE_STATUSES.includes(item.status);

/** One piece of text and the button that takes it to YouTube. */
function CopyBlock({
  label,
  shortcut,
  value,
  shown,
  copied,
  onCopy,
}: {
  label: string;
  shortcut: string;
  value: string;
  /** What is displayed, when that differs from what is copied. */
  shown?: React.ReactNode;
  copied: boolean;
  onCopy: () => void;
}) {
  const empty = value.trim() === "";
  return (
    <div
      className={cn(
        "rounded-md border transition-colors",
        copied ? "border-[var(--ok)]" : "border-border",
      )}
    >
      <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
          {label}
        </span>
        <span className="text-[11px] tabular-nums text-fg-subtle">{value.length}</span>
        <div className="flex-1" />
        <Button
          size="sm"
          disabled={empty}
          title={`Press ${shortcut}`}
          className={cn("w-24 justify-center", copied && "text-[var(--ok)]")}
          onClick={onCopy}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
          <span className="text-[10px] text-fg-subtle">{shortcut}</span>
        </Button>
      </div>
      <div className="max-h-56 overflow-y-auto whitespace-pre-wrap px-3 py-2 text-[13px] leading-relaxed">
        {empty ? <span className="text-fg-subtle">Nothing yet.</span> : (shown ?? value)}
      </div>
    </div>
  );
}

/**
 * Work through what is due, one item at a time: copy the texts into YouTube,
 * mark it, and the next one is there.
 */
export default function UploadPage() {
  const queryClient = useQueryClient();
  const { copy, notify } = useApp();
  const [span, setSpan] = useState<Span>("today");
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Content | null>(null);

  const dateTo =
    span === "today" ? todayISO() : span === "week" ? addDays(todayISO(), 6) : undefined;

  // The list is taken once and kept: an item that has just been marked stays
  // where it is, so going back a step still finds it.
  const [queue, setQueue] = useState<number[] | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["content", "upload", span, dateTo],
    queryFn: () =>
      api.listContent({
        statuses: [...OPEN_STATUSES, ...DONE_STATUSES],
        dateFrom: "0001-01-01",
        dateTo,
        sortBy: "planned",
        sortDir: "asc",
        limit: 5000,
      }),
  });
  useEffect(() => {
    if (!data) return;
    setQueue((old) => old ?? data.items.filter((i) => !isDone(i)).map((i) => i.id));
  }, [data]);

  const change = (next: Span) => {
    if (next === span) return;
    setSpan(next);
    setQueue(null);
    setAt(0);
  };

  const byId = new Map(data?.items.map((i) => [i.id, i]));
  const items = (queue ?? []).flatMap((id) => byId.get(id) ?? []);
  const done = items.filter(isDone).length;
  const item: Content | undefined = items[at];

  const mark = useMutation({
    mutationFn: ({ id, status }: { id: number; status: ContentStatus }) =>
      api.updateContent(id, { status }),
    onSuccess: async (_, { status }) => {
      await queryClient.invalidateQueries();
      if (status === "scheduled") setAt((i) => Math.min(i + 1, items.length));
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const texts: Record<Part, string> = {
    title: item?.title ?? "",
    description: item?.description ?? "",
    tags: splitTags(item?.tags ?? "").join(", "),
  };
  const take = (part: Part) => {
    if (!item || !texts[part].trim()) return;
    const id = item.id;
    void copy(texts[part], `${part[0].toUpperCase()}${part.slice(1)} copied`);
    setCopied((old) => new Set(old).add(`${id}-${part}`));
  };
  const markDone = () => {
    if (item && !mark.isPending) mark.mutate({ id: item.id, status: "scheduled" });
  };
  const go = (by: number) => setAt((i) => Math.max(0, Math.min(items.length, i + by)));

  // The keys act on what is on screen now, not on the first render.
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    const target = e.target as HTMLElement;
    if (editing || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (target.closest("input, textarea, [role=listbox]")) return;
    if (e.key === "1") take("title");
    else if (e.key === "2") take("description");
    else if (e.key === "3") take("tags");
    else if (e.key === "ArrowRight") go(1);
    else if (e.key === "ArrowLeft") go(-1);
    else if (e.key === "Enter" && !target.closest("button, a") && item && !isDone(item)) markDone();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const late = item?.plannedDate && item.plannedDate < todayISO() && !isDone(item);

  return (
    <>
      <TopBar title="Upload" />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          <div className="flex items-center gap-3">
            <Segmented
              value={span}
              onChange={change}
              options={[
                { value: "today" as const, label: "Up to today" },
                { value: "week" as const, label: "Next 7 days" },
                { value: "all" as const, label: "Everything" },
              ]}
            />
            <div className="flex-1">
              {items.length > 0 && (
                <ProgressBar value={(done / items.length) * 100} color="var(--ok)" />
              )}
            </div>
            <span className="text-[12px] tabular-nums text-fg-muted">
              {done} of {items.length} done
            </span>
          </div>

          {isLoading || queue === null ? (
            <Loading />
          ) : items.length === 0 ? (
            <Card>
              <EmptyState
                icon={<CheckCheck size={22} />}
                title="Nothing to upload"
                message={
                  span === "all"
                    ? "Every item with a slot is scheduled or published."
                    : "Nothing open in this time. Look further ahead to get a head start."
                }
              />
            </Card>
          ) : !item ? (
            <Card>
              <EmptyState
                icon={<CheckCheck size={22} />}
                title={done === items.length ? "All done" : "That was the last one"}
                message={
                  done === items.length
                    ? `${done} item${done === 1 ? "" : "s"} scheduled.`
                    : `${items.length - done} skipped and still open.`
                }
                action={
                  done < items.length ? (
                    <Button
                      variant="primary"
                      onClick={() => setAt(items.findIndex((i) => !isDone(i)))}
                    >
                      Go to the skipped ones
                    </Button>
                  ) : undefined
                }
              />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                <span className="text-[13px] font-semibold tabular-nums">
                  {at + 1} / {items.length}
                </span>
                <span className="text-[12px] text-fg-muted">
                  {TYPE_META[item.contentType].label} {item.contentNumber}
                  {item.seriesLabel && ` · ${item.seriesLabel}`}
                  {item.playlistTitle && ` · ${item.playlistTitle}`}
                </span>
                <div className="flex-1" />
                <span
                  className={cn(
                    "text-[13px] font-medium tabular-nums",
                    late && "text-[var(--danger)]",
                  )}
                >
                  {formatDate(item.plannedDate)} · {formatTime(item.plannedTime)}
                </span>
                <Badge color={STATUS_META[item.status].color}>
                  {STATUS_META[item.status].label}
                </Badge>
                <Button size="icon" variant="ghost" title="Edit" onClick={() => setEditing(item)}>
                  <Pencil size={13} />
                </Button>
              </div>

              <div className="flex flex-col gap-3 p-4">
                {(["title", "description", "tags"] as const).map((part, i) => (
                  <CopyBlock
                    key={part}
                    label={part}
                    shortcut={String(i + 1)}
                    value={texts[part]}
                    copied={copied.has(`${item.id}-${part}`)}
                    onCopy={() => take(part)}
                  />
                ))}
                {item.notes.trim() && (
                  <p className="whitespace-pre-wrap text-[12px] text-fg-muted">
                    Notes: {item.notes}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 border-t border-border px-4 py-3">
                <Button disabled={at === 0} onClick={() => go(-1)}>
                  <ArrowLeft size={14} /> Back
                </Button>
                <div className="flex-1" />
                {isDone(item) ? (
                  <>
                    <Button
                      disabled={mark.isPending}
                      onClick={() => mark.mutate({ id: item.id, status: "ready" })}
                    >
                      <Undo2 size={14} /> Not scheduled
                    </Button>
                    <Button variant="primary" onClick={() => go(1)}>
                      Next
                    </Button>
                  </>
                ) : (
                  <>
                    <Button onClick={() => go(1)}>
                      <SkipForward size={14} /> Skip
                    </Button>
                    <Button variant="primary" disabled={mark.isPending} onClick={markDone}>
                      <Check size={14} /> Mark scheduled, next
                    </Button>
                  </>
                )}
              </div>
            </Card>
          )}

          {item && (
            <p className="text-center text-[11px] text-fg-subtle">
              Keys: 1, 2, 3 copy · Enter marks it scheduled · arrows move
            </p>
          )}
        </div>
      </div>

      <ContentEditor open={editing !== null} item={editing} onClose={() => setEditing(null)} />
    </>
  );
}
