import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Copy,
  Eye,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { TopBar } from "../components/AppShell";
import { BulkBar } from "../components/BulkBar";
import { ContentEditor, ContentViewer } from "../components/ContentEditor";
import { ContentTableHeader, ContentTableRow } from "../components/ContentTable";
import { SectionToolbar } from "../components/SectionToolbar";
import { StatusMenu, StatusSelect } from "../components/StatusSelect";
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Loading,
  Segmented,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type {
  Content,
  ContentFilter,
  ContentStatus,
  ContentType,
} from "../lib/types";
import {
  LIVE_STATUSES,
  TYPE_META,
  cn,
  formatDate,
  formatTime,
} from "../lib/utils";
import { useViewMode } from "../lib/view-mode";

function useDebounced<T>(value: T, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function RowActions({
  item,
  onView,
  onEdit,
  onDuplicate,
  onArchive,
  onDelete,
}: {
  item: Content;
  onView: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  return (
    <>
      <Button size="icon" variant="ghost" title="View everything" onClick={onView}>
        <Eye size={13} />
      </Button>
      <Button size="icon" variant="ghost" title="Edit" onClick={onEdit}>
        <Pencil size={13} />
      </Button>
      <Button size="icon" variant="ghost" title="Duplicate" onClick={onDuplicate}>
        <Copy size={13} />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title={item.archived ? "Restore" : "Archive"}
        onClick={onArchive}
      >
        {item.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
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

/** One label/value line inside a card. */
function CardLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2 text-[12px]">
      <span className="w-14 shrink-0 text-[11px] uppercase tracking-wide text-fg-subtle">
        {label}
      </span>
      <span className="min-w-0 flex-1 truncate" title={value || undefined}>
        {value || <span className="text-fg-subtle">-</span>}
      </span>
    </div>
  );
}

function ContentCard({
  item,
  selected,
  onSelect,
  ...actions
}: {
  item: Content;
  selected: boolean;
  onSelect: (value: boolean) => void;
  onView: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  return (
    <Card
      className={cn(
        "flex flex-col overflow-hidden",
        item.archived && "opacity-60",
        selected && "border-accent",
      )}
    >
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center gap-2">
          <Checkbox checked={selected} onChange={onSelect} />
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-fg-muted">
            {TYPE_META[item.contentType].short}
            {item.contentNumber}
          </span>
          <div className="flex-1" />
          <span className="shrink-0 text-[11px] text-fg-subtle">
            {TYPE_META[item.contentType].label}
          </span>
        </div>

        <button
          type="button"
          onClick={actions.onView}
          title="View everything"
          className="line-clamp-2 min-h-[2.8rem] text-left text-[15px] font-semibold leading-snug hover:text-accent"
        >
          {item.title || <span className="text-fg-subtle">Untitled</span>}
        </button>
      </div>

      <div className="flex flex-col gap-1 border-t border-border px-4 py-3">
        <CardLine label="Playlist" value={item.playlistTitle ?? ""} />
        <CardLine label="Phase" value={item.phaseName ?? ""} />
        <CardLine label="Series" value={item.seriesName ?? ""} />
        <CardLine
          label="Slot"
          value={
            item.plannedDate
              ? `${formatDate(item.plannedDate)} · ${formatTime(item.plannedTime)}`
              : ""
          }
        />
      </div>

      {/* Status sits with the actions - the last thing read before acting. */}
      <div className="flex items-center justify-between gap-1 border-t border-border px-2.5 py-2">
        <div className="shrink-0">
          <StatusMenu item={item} badge />
        </div>
        <RowActions item={item} {...actions} />
      </div>
    </Card>
  );
}

export default function ContentPage({ embedded }: { embedded?: boolean } = {}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [view, setView] = useViewMode("content", "list");

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search);
  const [contentType, setContentType] = useState<ContentType | "all">("all");
  const [status, setStatus] = useState<ContentStatus | "">("");
  const [phaseId, setPhaseId] = useState("");
  const [playlistId, setPlaylistId] = useState("");
  const [seriesId, setSeriesId] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const [editing, setEditing] = useState<Content | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [viewing, setViewing] = useState<Content | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Content | null>(null);

  /**
   * Published and cancelled items archive themselves: they drop out of the
   * list unless "Show archived" is on, or that status is asked for by name.
   * Anything archived by hand hides the same way.
   */
  const filter: ContentFilter = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      contentType: contentType === "all" ? undefined : contentType,
      statuses: status ? [status] : showArchived ? undefined : LIVE_STATUSES,
      phaseId: phaseId === "" ? undefined : Number(phaseId),
      playlistId: playlistId === "" ? undefined : Number(playlistId),
      seriesId: seriesId === "" ? undefined : Number(seriesId),
      includeArchived: showArchived,
      sortBy: "planned",
      sortDir: "asc",
      limit: 1000,
    }),
    [debouncedSearch, contentType, status, phaseId, playlistId, seriesId, showArchived],
  );

  const { data, isLoading } = useQuery({
    queryKey: ["content", filter],
    queryFn: () => api.listContent(filter),
  });

  const items = data?.items ?? [];

  // Only what is on screen counts as ticked, so a filter can never hide items
  // from the person about to change them.
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const selected = items.filter((i) => ticked.has(i.id));
  const tick = (id: number) => (on: boolean) =>
    setTicked((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  useEffect(() => setTicked(new Set()), [filter]);

  // Deep links from search and the other Library tabs.
  useEffect(() => {
    const q = searchParams.get("q");
    const playlist = searchParams.get("playlist");
    const phase = searchParams.get("phase");
    const series = searchParams.get("series");
    if (!q && !playlist && !phase && !series) return;
    if (q) setSearch(q);
    if (playlist) setPlaylistId(playlist);
    if (phase) setPhaseId(phase);
    if (series) setSeriesId(series);
    ["q", "playlist", "phase", "series"].forEach((k) => searchParams.delete(k));
    setSearchParams(searchParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    const openId = searchParams.get("open");
    if (!openId) return;
    api
      .getContent(Number(openId))
      .then((item) => {
        setEditing(item);
        setEditorOpen(true);
      })
      .catch(() => undefined)
      .finally(() => {
        searchParams.delete("open");
        setSearchParams(searchParams, { replace: true });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) =>
      api.updateContent(id, { archived }),
    onSuccess: () => queryClient.invalidateQueries(),
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteContent([id]),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setConfirmDelete(null);
      notify("Deleted", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const duplicate = useMutation({
    mutationFn: (id: number) => api.duplicateContent([id]),
    onSuccess: ([copy]) => {
      queryClient.invalidateQueries();
      notify("Duplicated, pick a slot for it", "success");
      setEditing(copy);
      setEditorOpen(true);
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const openNew = () => {
    setEditing(null);
    setEditorOpen(true);
  };

  const handlers = (item: Content) => ({
    onView: () => setViewing(item),
    onEdit: () => {
      setEditing(item);
      setEditorOpen(true);
    },
    onDuplicate: () => duplicate.mutate(item.id),
    onArchive: () => archive.mutate({ id: item.id, archived: !item.archived }),
    onDelete: () => setConfirmDelete(item),
  });

  const newButton = (
    <Button variant="primary" size="sm" onClick={openNew}>
      <Plus size={13} /> New content
    </Button>
  );

  return (
    <>
      {!embedded && <TopBar title="Content" actions={newButton} />}

      <div className="flex min-h-0 flex-1 flex-col p-4">
        {/* One row, like every other tab: view switch, filters, then actions. */}
        <SectionToolbar
          view={view}
          onViewChange={setView}
          includeArchived={showArchived}
          onIncludeArchivedChange={setShowArchived}
          action={
            <>
              <span className="text-[12px] tabular-nums text-fg-muted">
                {data?.total ?? 0} item{(data?.total ?? 0) === 1 ? "" : "s"}
              </span>
              {newButton}
            </>
          }
        >
          <div className="flex h-8 min-w-0 max-w-sm flex-1 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5">
            <Search size={14} className="shrink-0 text-fg-subtle" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search titles, tags, numbers, series…"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-subtle"
            />
            {search && (
              <button
                type="button"
                title="Clear"
                onClick={() => setSearch("")}
                className="shrink-0 text-fg-subtle hover:text-fg"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <Segmented
            value={contentType}
            onChange={setContentType}
            options={[
              { value: "all" as const, label: "All" },
              { value: "short" as const, label: "Shorts" },
              { value: "video" as const, label: "Videos" },
            ]}
          />

          <StatusSelect value={status} onChange={setStatus} className="w-36" />
        </SectionToolbar>

        {/* Filters carried in from another tab stay visible and removable. */}
        {(phaseId || playlistId || seriesId) && (
          <div className="mb-2 flex items-center gap-1.5 text-[12px]">
            <span className="text-fg-muted">Filtered to</span>
            {[
              phaseId && { label: "phase", clear: () => setPhaseId("") },
              playlistId && { label: "playlist", clear: () => setPlaylistId("") },
              seriesId && { label: "series", clear: () => setSeriesId("") },
            ]
              .filter(Boolean)
              .map((f) => {
                const chip = f as { label: string; clear: () => void };
                return (
                  <button
                    key={chip.label}
                    onClick={chip.clear}
                    className="flex items-center gap-1 rounded-full border border-accent px-2 py-0.5 text-accent hover:bg-accent-soft"
                  >
                    one {chip.label} <X size={11} />
                  </button>
                );
              })}
          </div>
        )}

        {selected.length > 0 && (
          <BulkBar items={selected} onClear={() => setTicked(new Set())} />
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <Loading />
          ) : items.length === 0 ? (
            <Card>
              <EmptyState
                title="No content matches"
                message={
                  showArchived
                    ? "Adjust the search and filters, or create something."
                    : "Published and cancelled items are archived - tick “Show archived” to see them."
                }
                action={
                  <Button variant="primary" onClick={openNew}>
                    <Plus size={14} /> New content
                  </Button>
                }
              />
            </Card>
          ) : view === "grid" ? (
            <div className="grid grid-cols-4 gap-3 pb-1">
              {items.map((item) => (
                <ContentCard
                  key={item.id}
                  item={item}
                  selected={ticked.has(item.id)}
                  onSelect={tick(item.id)}
                  {...handlers(item)}
                />
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <ContentTableHeader
                actions
                selected={selected.length === items.length}
                onSelect={(on) => setTicked(new Set(on ? items.map((i) => i.id) : []))}
              />
              {items.map((item) => {
                const actions = handlers(item);
                return (
                  <ContentTableRow
                    key={item.id}
                    item={item}
                    numberKind="content"
                    selected={ticked.has(item.id)}
                    onSelect={tick(item.id)}
                    onOpen={actions.onView}
                    actions={<RowActions item={item} {...actions} />}
                  />
                );
              })}
            </Card>
          )}
        </div>
      </div>

      <ContentEditor
        open={editorOpen}
        item={editing}
        onClose={() => {
          setEditorOpen(false);
          setEditing(null);
        }}
      />

      <ContentViewer
        item={viewing}
        onClose={() => setViewing(null)}
        onEdit={() => {
          setEditing(viewing);
          setViewing(null);
          setEditorOpen(true);
        }}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete content"
        message={`Delete “${confirmDelete?.title || "Untitled"}”? Consider archiving instead.`}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
