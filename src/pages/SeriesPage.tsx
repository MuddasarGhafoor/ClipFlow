import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Check,
  Copy,
  Eye,
  Gamepad2,
  Lightbulb,
  ListVideo,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { TopBar } from "../components/AppShell";
import { ContentListModal } from "../components/ContentListModal";
import { DetailBlock, DetailCard, DetailRow } from "../components/Detail";
import { SectionToolbar } from "../components/SectionToolbar";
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
import type { Series, SeriesInput, TitleIdea } from "../lib/types";
import { ACCENTS, cn, pct, plural } from "../lib/utils";
import { useViewMode } from "../lib/view-mode";

const EMPTY: SeriesInput = {
  name: "",
  description: "",
  color: ACCENTS.violet,
};

function SeriesModal({
  open,
  series,
  onClose,
}: {
  open: boolean;
  series: Series | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [draft, setDraft] = useState<SeriesInput>(EMPTY);

  useEffect(() => {
    if (!open) return;
    setDraft(
      series
        ? {
            name: series.name,
            description: series.description,
            color: series.color,
          }
        : EMPTY,
    );
  }, [open, series]);

  const save = useMutation({
    mutationFn: () =>
      series ? api.updateSeries(series.id, draft) : api.createSeries(draft),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["series"] });
      queryClient.invalidateQueries({ queryKey: ["content"] });
      notify(series ? "Series saved" : "Series created", "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const set = <K extends keyof SeriesInput>(key: K, value: SeriesInput[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={series ? `Edit ${series.name}` : "New series"}
      subtitle="A series groups content and gives it its own numbering."
      width="max-w-xl"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => save.mutate()} disabled={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          label="Name"
          hint={`Items read “${draft.name.trim() || "Series"} #001”`}
        >
          <Input
            autoFocus
            value={draft.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. Barricade Epic Moments"
          />
        </Field>

        <Field label="Description">
          <Textarea
            rows={4}
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>

        <Field label="Colour">
          <ColorPicker
            className="pt-1"
            colors={ACCENTS}
            value={draft.color}
            onChange={(_, hex) => set("color", hex)}
          />
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------ title bank

type BankSort = "order" | "az" | "za" | "unused" | "used";

const SORTS: { value: BankSort; label: string }[] = [
  { value: "order", label: "Added order" },
  { value: "az", label: "A → Z" },
  { value: "za", label: "Z → A" },
  { value: "unused", label: "Unused first" },
  { value: "used", label: "Used first" },
];

function IdeaRow({
  idea,
  onSave,
  onDelete,
}: {
  idea: TitleIdea;
  onSave: (body: string) => void;
  onDelete: () => void;
}) {
  const { copy } = useApp();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(idea.body);

  useEffect(() => setText(idea.body), [idea.body]);

  const used = idea.usedAt !== null;

  if (editing) {
    return (
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 last:border-0">
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              onSave(text);
              setEditing(false);
            }
            if (e.key === "Escape") {
              setText(idea.body);
              setEditing(false);
            }
          }}
          className="h-8 flex-1"
        />
        <Button
          size="icon"
          variant="primary"
          title="Save"
          onClick={() => {
            onSave(text);
            setEditing(false);
          }}
        >
          <Check size={13} />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title="Cancel"
          onClick={() => {
            setText(idea.body);
            setEditing(false);
          }}
        >
          <X size={13} />
        </Button>
      </div>
    );
  }

  return (
    <div className="group flex items-center gap-2 border-b border-border px-3 py-1.5 last:border-0">
      {/* Used or free is decided by the content that took it, never here. */}
      <span
        title={used ? "Used by a content item" : "Free to use"}
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ background: used ? "var(--danger)" : "var(--ok)" }}
      />
      <span className={cn("min-w-0 flex-1 truncate text-[13px]", used && "text-fg-muted")}>
        {idea.body}
      </span>
      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <Button
          size="icon"
          variant="ghost"
          title="Copy"
          onClick={() => copy(idea.body, "Title copied")}
        >
          <Copy size={13} />
        </Button>
        <Button size="icon" variant="ghost" title="Edit" onClick={() => setEditing(true)}>
          <Pencil size={13} />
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
      </div>
    </div>
  );
}

function TitleBankModal({
  series,
  onClose,
}: {
  series: Series | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [sort, setSort] = useState<BankSort>("order");
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState("");

  const { data: ideas, isLoading } = useQuery({
    queryKey: ["title-ideas", series?.id],
    queryFn: () => api.listTitleIdeas(series!.id, false),
    enabled: series !== null,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["title-ideas"] });
    queryClient.invalidateQueries({ queryKey: ["series"] });
  };

  const add = useMutation({
    mutationFn: () => api.addTitleIdeas(series!.id, bulk.split("\n")),
    onSuccess: (n) => {
      refresh();
      setBulk("");
      setAdding(false);
      notify(
        n === 0 ? "No new titles — all were duplicates" : `Added ${n} title(s)`,
        n === 0 ? "error" : "success",
      );
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const rename = useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) =>
      api.updateTitleIdea(id, body),
    onSuccess: refresh,
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTitleIdea(id),
    onSuccess: refresh,
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const sorted = useMemo(() => {
    const list = [...(ideas ?? [])];
    const byBody = (a: TitleIdea, b: TitleIdea) =>
      a.body.localeCompare(b.body, undefined, { sensitivity: "base" });
    switch (sort) {
      case "az":
        return list.sort(byBody);
      case "za":
        return list.sort((a, b) => byBody(b, a));
      case "unused":
        return list.sort(
          (a, b) => Number(a.usedAt !== null) - Number(b.usedAt !== null) || byBody(a, b),
        );
      case "used":
        return list.sort(
          (a, b) => Number(b.usedAt !== null) - Number(a.usedAt !== null) || byBody(a, b),
        );
      default:
        return list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    }
  }, [ideas, sort]);

  const pending = bulk.split("\n").filter((l) => l.trim()).length;

  return (
    <Modal
      open={series !== null}
      onClose={onClose}
      title={`Title bank — ${series?.name ?? ""}`}
      subtitle={`${series?.ideasUnused ?? 0} unused of ${series?.ideasTotal ?? 0}`}
      width="max-w-2xl"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => setAdding((v) => !v)}>
            <Plus size={13} /> Add titles
          </Button>
          <div className="flex-1" />
          <span className="text-[11px] text-fg-muted">Sort</span>
          <Select
            value={sort}
            onChange={(e) => setSort(e.target.value as BankSort)}
            className="h-8 w-36"
          >
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>

        {adding && (
          <Card className="p-3">
            <Field label="One title per line" hint="Duplicates in this bank are skipped">
              <Textarea
                autoFocus
                rows={5}
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
                placeholder={"Can You Solve This?\nWait For The Last Move\nOne Wrong Move Ends It"}
              />
            </Field>
            <div className="mt-2 flex items-center justify-between">
              <p className="text-[11px] text-fg-subtle">
                {pending} title{pending === 1 ? "" : "s"} ready — added as unused
              </p>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  onClick={() => {
                    setBulk("");
                    setAdding(false);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => add.mutate()}
                  disabled={pending === 0 || add.isPending}
                >
                  Add
                </Button>
              </div>
            </div>
          </Card>
        )}

        {isLoading ? (
          <Loading />
        ) : sorted.length === 0 ? (
          <EmptyState
            icon={<Lightbulb size={22} />}
            title="No titles yet"
            message="Paste a batch of ideas and pick from them as you go."
          />
        ) : (
          <Card className="overflow-hidden">
            {sorted.map((idea) => (
              <IdeaRow
                key={idea.id}
                idea={idea}
                onSave={(body) => {
                  if (body.trim() && body !== idea.body) {
                    rename.mutate({ id: idea.id, body });
                  }
                }}
                onDelete={() => remove.mutate(idea.id)}
              />
            ))}
          </Card>
        )}

        <p className="text-[11px] text-fg-subtle">
          The dot shows whether a title has been used — green is free, red is taken.
          It follows the content that claimed it, so nothing needs setting here.
        </p>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- page

interface SeriesProps {
  series: Series;
  onView: () => void;
  onBank: () => void;
  onContent: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

/** The two texts to copy, then the four facts to read. Nothing else. */
function SeriesDetail({
  series,
  onClose,
  onEdit,
}: {
  series: Series | null;
  onClose: () => void;
  onEdit: () => void;
}) {
  if (!series) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={series.name}
      width="max-w-xl"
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
        <DetailBlock label="Name" value={series.name} />
        <DetailBlock
          label="Description"
          value={series.description}
          placeholder="No description."
        />
        <DetailCard>
          <DetailRow
            label="Colour"
            copyable={false}
            value={
              <span
                className="h-4 w-4 rounded-full ring-1 ring-inset ring-white/20"
                style={{ background: series.color }}
              />
            }
          />
          <DetailRow
            label="Next up"
            copyable={false}
            value={`${series.name} #${String(series.nextNumber).padStart(3, "0")}`}
          />
          <DetailRow
            label="Content"
            copyable={false}
            value={`${plural(series.contentCount, "item")} · ${
              series.uploadedCount
            } uploaded`}
          />
          <DetailRow
            label="Title bank"
            copyable={false}
            value={`${series.ideasUnused} free of ${series.ideasTotal}`}
          />
        </DetailCard>
      </div>
    </Modal>
  );
}

function SeriesActions({
  series,
  onView,
  onBank,
  onContent,
  onEdit,
  onArchive,
  onDelete,
}: SeriesProps) {
  return (
    <>
      <Button size="sm" onClick={onContent}>
        <ListVideo size={12} /> Content
      </Button>
      <Button size="sm" onClick={onBank}>
        <Lightbulb size={12} /> Title bank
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
        title={series.archived ? "Restore" : "Archive"}
        onClick={onArchive}
      >
        {series.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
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

function SeriesCard({ series, ...actions }: SeriesProps) {
  return (
    <Card className={cn("flex flex-col overflow-hidden", series.archived && "opacity-60")}>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <span
            className="mt-1 h-3 w-3 shrink-0 rounded-full"
            style={{ background: series.color }}
          />
          <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold">
            {series.name}
          </h3>
          {series.archived && <Badge color="#8b91a1">Archived</Badge>}
        </div>

        <p className="mt-2 line-clamp-3 min-h-[2.6rem] whitespace-pre-wrap text-[12px] leading-relaxed text-fg-muted">
          {series.description || (
            <span className="text-fg-subtle">No description yet.</span>
          )}
        </p>
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="flex items-baseline justify-between text-[12px]">
          <span className="text-fg-muted">
            {series.contentCount} item{series.contentCount === 1 ? "" : "s"}
          </span>
          <span className="tabular-nums text-fg-muted">
            {series.uploadedCount} uploaded · {series.ideasUnused}/{series.ideasTotal} titles
            free
          </span>
        </div>
        <ProgressBar
          value={pct(series.uploadedCount, series.contentCount)}
          color={series.color}
          className="mt-2"
        />
        {/* What the next item will be called, right under the numbers it follows. */}
        <p className="mt-2 text-[12px] text-fg-muted">
          Next up{" "}
          <span className="font-medium text-fg">
            {series.name} #{String(series.nextNumber).padStart(3, "0")}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2.5">
        <SeriesActions series={series} {...actions} />
      </div>
    </Card>
  );
}

function SeriesRow({ series, ...actions }: SeriesProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b border-border px-3 py-2 last:border-0",
        series.archived && "opacity-60",
      )}
    >
      <span
        className="h-3 w-3 shrink-0 rounded-full"
        style={{ background: series.color }}
      />
      <p className="w-56 shrink-0 truncate text-[13px] font-medium">{series.name}</p>
      <p className="min-w-0 flex-1 truncate text-[12px] text-fg-muted">
        {series.description || <span className="text-fg-subtle">No description</span>}
      </p>
      {/* The counts live with the bar they describe, not under the name. */}
      <div className="w-48 shrink-0">
        <p className="text-right text-[11px] tabular-nums text-fg-muted">
          {plural(series.contentCount, "item")} · {series.uploadedCount} uploaded
        </p>
        <ProgressBar
          value={pct(series.uploadedCount, series.contentCount)}
          color={series.color}
          className="mt-1"
        />
      </div>
      <div className="w-24 shrink-0 text-right text-[11px] tabular-nums text-fg-subtle">
        <p>next #{String(series.nextNumber).padStart(3, "0")}</p>
        <p>
          {series.ideasUnused}/{series.ideasTotal} titles
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <SeriesActions series={series} {...actions} />
      </div>
    </div>
  );
}

export default function SeriesPage({ embedded }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [view, setView] = useViewMode("series");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState<Series | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [bankFor, setBankFor] = useState<Series | null>(null);
  const [showingContent, setShowingContent] = useState<Series | null>(null);
  const [viewing, setViewing] = useState<Series | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Series | null>(null);

  const { data: seriesList, isLoading } = useQuery({
    queryKey: ["series", includeArchived],
    queryFn: () => api.listSeries(includeArchived),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["series"] });

  const toggleArchive = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) =>
      api.setSeriesArchived(id, archived),
    onSuccess: invalidate,
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteSeries(id),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["content"] });
      setConfirmDelete(null);
      notify("Series deleted — its content was kept", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  // Keep the open title-bank modal in step with refreshed counts.
  const liveBank = bankFor
    ? (seriesList?.find((s) => s.id === bankFor.id) ?? bankFor)
    : null;

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (s: Series) => {
    setEditing(s);
    setModalOpen(true);
  };

  const handlers = (s: Series) => ({
    onView: () => setViewing(s),
    onBank: () => setBankFor(s),
    onContent: () => setShowingContent(s),
    onEdit: () => openEdit(s),
    onArchive: () => toggleArchive.mutate({ id: s.id, archived: !s.archived }),
    onDelete: () => setConfirmDelete(s),
  });

  const newButton = (
    <Button variant="primary" size="sm" onClick={openNew}>
      <Plus size={13} /> New series
    </Button>
  );

  return (
    <>
      {!embedded && <TopBar title="Series" actions={newButton} />}

      <div className="flex min-h-0 flex-1 flex-col p-4">
        <SectionToolbar
          view={view}
          onViewChange={setView}
          description="One series per game or topic, each with its own numbering and title bank."
          includeArchived={includeArchived}
          onIncludeArchivedChange={setIncludeArchived}
          action={newButton}
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <Loading />
          ) : !seriesList?.length ? (
            <Card>
              <EmptyState
                icon={<Gamepad2 size={22} />}
                title="No series yet"
                message="Create one per game so numbering and titles stay separate."
                action={
                  <Button variant="primary" onClick={openNew}>
                    <Plus size={14} /> New series
                  </Button>
                }
              />
            </Card>
          ) : view === "grid" ? (
            <div className="grid grid-cols-3 gap-3 pb-1">
              {seriesList.map((s) => (
                <SeriesCard key={s.id} series={s} {...handlers(s)} />
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              {seriesList.map((s) => (
                <SeriesRow key={s.id} series={s} {...handlers(s)} />
              ))}
            </Card>
          )}
        </div>
      </div>

      <SeriesModal
        open={modalOpen}
        series={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
      />

      <TitleBankModal series={liveBank} onClose={() => setBankFor(null)} />

      <SeriesDetail
        series={viewing}
        onClose={() => setViewing(null)}
        onEdit={() => {
          const s = viewing;
          setViewing(null);
          if (s) openEdit(s);
        }}
      />

      <ContentListModal
        open={showingContent !== null}
        title={showingContent?.name ?? ""}
        subtitle="Content in this series"
        numberKind="series"
        filter={{ seriesId: showingContent?.id, includeArchived: true }}
        onClose={() => setShowingContent(null)}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete series"
        message={`Delete “${confirmDelete?.name}”? Its content is kept but loses the series and its numbering.`}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
