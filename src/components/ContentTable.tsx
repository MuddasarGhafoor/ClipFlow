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
  return n === null || n === undefined ? "-" : `#${String(n).padStart(3, "0")}`;
}

/** Column widths live here so the header and the rows can never drift apart. */
const COLS = {
  no: "w-12 shrink-0",
  type: "w-11 shrink-0",
  // The title takes the most room, the other names share what is left.
  title: "min-w-0 flex-[2.5]",
  phase: "min-w-0 flex-1",
  series: "min-w-0 flex-1",
  playlist: "min-w-0 flex-1",
  slot: "w-38 shrink-0",
  status: "w-24 shrink-0",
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
    <div className="flex items-center gap-3 border-b border-border bg-surface-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
      {onSelect && <Checkbox checked={selected ?? false} onChange={onSelect} />}
      <span className={COLS.no}>No.</span>
      <span className={COLS.type}>Type</span>
      <span className={COLS.title}>Title</span>
      <span className={COLS.phase}>Phase</span>
      <span className={COLS.series}>Series</span>
      <span className={COLS.playlist}>Playlist</span>
      <span className={COLS.slot}>Slot</span>
      <span className={COLS.status}>Status</span>
      {actions && <span className="w-[160px] shrink-0" />}
    </div>
  );
}

function Cell({ value, className }: { value: string | null; className?: string }) {
  return (
    <span
      className={cn("truncate text-[11px] text-fg-subtle", className)}
      title={value ?? undefined}
    >
      {value || "-"}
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
        "flex items-center gap-3 border-b border-border px-3 text-[13px] last:border-0 hover:bg-surface-2",
        item.archived && "opacity-55",
        rowClick && "cursor-pointer",
        selected && "bg-accent-soft hover:bg-accent-soft",
      )}
      style={style ?? { paddingTop: "var(--row-py)", paddingBottom: "var(--row-py)" }}
    >
      {onSelect && <Checkbox checked={selected ?? false} onChange={onSelect} />}
      <span className={cn(COLS.no, "tabular-nums text-fg-muted")}>
        {contentNumber(item, numberKind)}
      </span>
      <span className={cn(COLS.type, "text-[11px] text-fg-subtle")}>
        {TYPE_META[item.contentType].label}
      </span>

      {onOpen && clickTarget === "title" ? (
        <button
          type="button"
          onClick={onOpen}
          title="View everything"
          className={cn(COLS.title, "truncate text-left hover:text-accent hover:underline")}
        >
          {item.title || <em className="text-fg-subtle">Untitled</em>}
        </button>
      ) : (
        <span className={cn(COLS.title, "truncate")} title={title}>
          {item.title || <em className="text-fg-subtle">Untitled</em>}
        </span>
      )}

      <Cell value={item.phaseName} className={COLS.phase} />
      <Cell value={item.seriesName} className={COLS.series} />
      <Cell value={item.playlistTitle} className={COLS.playlist} />
      <span
        className={cn(COLS.slot, "text-[11px] tabular-nums text-fg-muted")}
      >
        {item.plannedDate
          ? `${formatDate(item.plannedDate)} · ${formatTime(item.plannedTime)}`
          : "-"}
      </span>
      <span className={COLS.status}>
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
