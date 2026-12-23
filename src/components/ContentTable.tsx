import type { ReactNode } from "react";

import type { Content } from "../lib/types";
import { TYPE_META, cn, formatDate, formatTime } from "../lib/utils";
import { StatusMenu } from "./StatusSelect";
import { Checkbox } from "./ui";

/**
 * One list layout for content, wherever it is shown: the Content tab and the
 * dialogs hanging off a phase, series or playlist all read
 * `No | Type | Title | Phase | Series | Playlist | Slot | Status`.
 *
 * Only the leading number changes. On the Content tab it is the item's own
 * running number; inside a container it is the item's position in that
 * container, counted in slot order.
 */
export type NumberKind = "content" | "phase" | "series" | "playlist";

export function contentNumber(item: Content, kind: NumberKind): string {
  if (kind === "content") {
    return `${TYPE_META[item.contentType].short}${item.contentNumber}`;
  }
  const n =
    kind === "phase"
      ? item.phaseNumber
      : kind === "playlist"
        ? item.playlistNumber
        : item.seriesNumber;
  return n === null || n === undefined ? "—" : `#${String(n).padStart(3, "0")}`;
}

/** Column widths live here so the header and the rows can never drift apart. */
const COLS = {
  no: "w-14",
  type: "w-16",
  phase: "w-32",
  series: "w-36",
  playlist: "w-32",
  slot: "w-40",
  status: "w-24",
};

export function ContentTableHeader({
  actions,
  selected,
  onSelect,
}: {
  actions?: boolean;
  /** Everything ticked. */
  selected?: boolean;
  onSelect?: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-4 border-b border-border bg-surface-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
      {onSelect && <Checkbox checked={selected ?? false} onChange={onSelect} />}
      <span className={cn(COLS.no, "shrink-0")}>No.</span>
      <span className={cn(COLS.type, "shrink-0")}>Type</span>
      <span className="min-w-0 flex-1">Title</span>
      <span className={cn(COLS.phase, "shrink-0")}>Phase</span>
      <span className={cn(COLS.series, "shrink-0")}>Series</span>
      <span className={cn(COLS.playlist, "shrink-0")}>Playlist</span>
      <span className={cn(COLS.slot, "shrink-0")}>Slot</span>
      <span className={cn(COLS.status, "shrink-0")}>Status</span>
      {actions && <span className="w-[160px] shrink-0" />}
    </div>
  );
}

function Cell({ value, className }: { value: string | null; className?: string }) {
  return (
    <span
      className={cn("shrink-0 truncate text-[11px] text-fg-subtle", className)}
      title={value ?? undefined}
    >
      {value || "—"}
    </span>
  );
}

export function ContentTableRow({
  item,
  numberKind,
  onOpen,
  /** "row" makes the whole line clickable; "title" only the title itself. */
  clickTarget = "title",
  actions,
  selected,
  onSelect,
  style,
}: {
  item: Content;
  numberKind: NumberKind;
  onOpen?: () => void;
  clickTarget?: "row" | "title";
  actions?: ReactNode;
  selected?: boolean;
  onSelect?: (value: boolean) => void;
  style?: React.CSSProperties;
}) {
  const rowClick = onOpen && clickTarget === "row";
  const title = item.title || "Untitled";

  return (
    <div
      onClick={rowClick ? onOpen : undefined}
      className={cn(
        "flex items-center gap-4 border-b border-border px-3 text-[13px] last:border-0 hover:bg-surface-2",
        item.archived && "opacity-55",
        rowClick && "cursor-pointer",
        selected && "bg-accent-soft hover:bg-accent-soft",
      )}
      style={style ?? { paddingTop: "var(--row-py)", paddingBottom: "var(--row-py)" }}
    >
      {onSelect && <Checkbox checked={selected ?? false} onChange={onSelect} />}
      <span className={cn(COLS.no, "shrink-0 tabular-nums text-fg-muted")}>
        {contentNumber(item, numberKind)}
      </span>
      <span className={cn(COLS.type, "shrink-0 text-[11px] text-fg-subtle")}>
        {TYPE_META[item.contentType].label}
      </span>

      {onOpen && clickTarget === "title" ? (
        <button
          type="button"
          onClick={onOpen}
          title="View everything"
          className="min-w-0 flex-1 truncate text-left hover:text-accent hover:underline"
        >
          {item.title || <em className="text-fg-subtle">Untitled</em>}
        </button>
      ) : (
        <span className="min-w-0 flex-1 truncate" title={title}>
          {item.title || <em className="text-fg-subtle">Untitled</em>}
        </span>
      )}

      <Cell value={item.phaseName} className={COLS.phase} />
      <Cell value={item.seriesName} className={COLS.series} />
      <Cell value={item.playlistTitle} className={COLS.playlist} />
      <span
        className={cn(COLS.slot, "shrink-0 text-[11px] tabular-nums text-fg-muted")}
      >
        {item.plannedDate
          ? `${formatDate(item.plannedDate)} · ${formatTime(item.plannedTime)}`
          : "—"}
      </span>
      <span className={cn(COLS.status, "shrink-0")}>
        <StatusMenu item={item} />
      </span>

      {actions && (
        <div
          className="flex w-[160px] shrink-0 items-center justify-end gap-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          {actions}
        </div>
      )}
    </div>
  );
}
