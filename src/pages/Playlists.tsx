import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Eye,
  FileText,
  ListVideo,
  Pencil,
  Plus,
  Trash2,
  Type,
} from "lucide-react";
import { useEffect, useState } from "react";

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
  Textarea,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { Playlist, PlaylistInput } from "../lib/types";
import { ACCENTS, cn, pct, plural } from "../lib/utils";
import { useViewMode } from "../lib/view-mode";

const EMPTY: PlaylistInput = {
  title: "",
  description: "",
  notes: "",
  color: ACCENTS.cyan,
};

function PlaylistModal({
  open,
  playlist,
  onClose,
}: {
  open: boolean;
  playlist: Playlist | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [draft, setDraft] = useState<PlaylistInput>(EMPTY);

  useEffect(() => {
    if (!open) return;
    setDraft(
      playlist
        ? {
            title: playlist.title,
            description: playlist.description,
            notes: playlist.notes,
            color: playlist.color,
          }
        : EMPTY,
    );
  }, [open, playlist]);

  const save = useMutation({
    mutationFn: () =>
      playlist ? api.updatePlaylist(playlist.id, draft) : api.createPlaylist(draft),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["playlists"] });
      notify(playlist ? "Playlist saved" : "Playlist created", "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const set = <K extends keyof PlaylistInput>(key: K, value: PlaylistInput[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={playlist ? `Edit ${playlist.title}` : "New playlist"}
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
        <Field label="Title">
          <Input
            autoFocus
            value={draft.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="Playlist title as it appears on YouTube"
          />
        </Field>
        <Field label="Description">
          <Textarea
            rows={6}
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="The description you paste into YouTube."
          />
        </Field>
        <Field label="Notes" hint="Just for you — never pasted anywhere">
          <Textarea
            rows={2}
            value={draft.notes}
            onChange={(e) => set("notes", e.target.value)}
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

/** The three texts to copy, then the two facts to read. Nothing else. */
function PlaylistDetail({
  playlist,
  onClose,
  onEdit,
}: {
  playlist: Playlist | null;
  onClose: () => void;
  onEdit: () => void;
}) {
  if (!playlist) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={playlist.title}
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
        <DetailBlock label="Title" value={playlist.title} />
        <DetailBlock
          label="Description"
          value={playlist.description}
          placeholder="No description."
        />
        <DetailBlock label="Notes" value={playlist.notes} placeholder="No notes." />
        <DetailCard>
          <DetailRow
            label="Colour"
            copyable={false}
            value={
              <span
                className="h-4 w-4 rounded-full ring-1 ring-inset ring-white/20"
                style={{ background: playlist.color }}
              />
            }
          />
          <DetailRow
            label="Content"
            copyable={false}
            value={`${plural(playlist.contentCount, "item")} · ${
              playlist.uploadedCount
            } uploaded`}
          />
        </DetailCard>
      </div>
    </Modal>
  );
}

/**
 * One action row for both layouts: the only thing worth a label is Content,
 * everything else is an icon that names itself on hover.
 */
function PlaylistActions({
  playlist,
  onView,
  onContent,
  onEdit,
  onArchive,
  onDelete,
}: {
  playlist: Playlist;
  onView: () => void;
  onContent: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const { copy } = useApp();
  return (
    <>
      <Button size="sm" onClick={onContent}>
        <ListVideo size={12} /> Content
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title="Copy title"
        onClick={() => copy(playlist.title, "Title copied")}
      >
        <Type size={13} />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title="Copy description"
        onClick={() => copy(playlist.description, "Description copied")}
      >
        <FileText size={13} />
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
        title={playlist.archived ? "Restore" : "Archive"}
        onClick={onArchive}
      >
        {playlist.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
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

interface RowProps {
  playlist: Playlist;
  onView: () => void;
  onContent: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

/** Title and description, then stats, then actions, each fenced off. */
function PlaylistCard({ playlist, ...actions }: RowProps) {
  return (
    <Card className={cn("flex flex-col overflow-hidden", playlist.archived && "opacity-60")}>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2">
          <span
            className="mt-1 h-3 w-3 shrink-0 rounded-full"
            style={{ background: playlist.color }}
          />
          <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold">
            {playlist.title}
          </h3>
          {playlist.archived && <Badge color="#8b91a1">Archived</Badge>}
        </div>

        <p className="mt-2 line-clamp-4 min-h-[3.5rem] whitespace-pre-wrap text-[12px] leading-relaxed text-fg-muted">
          {playlist.description || (
            <span className="text-fg-subtle">No description yet.</span>
          )}
        </p>
      </div>

      <div className="border-t border-border px-4 py-3">
        <div className="flex items-baseline justify-between text-[12px]">
          <span className="text-fg-muted">
            {playlist.contentCount} item{playlist.contentCount === 1 ? "" : "s"}
          </span>
          <span className="tabular-nums text-fg-muted">
            {playlist.uploadedCount} uploaded
          </span>
        </div>
        <ProgressBar
          value={pct(playlist.uploadedCount, playlist.contentCount)}
          color={playlist.color}
          className="mt-2"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-4 py-2.5">
        <PlaylistActions playlist={playlist} {...actions} />
      </div>
    </Card>
  );
}

/** One row per playlist: colour, title, description, stats, actions. */
function PlaylistRow({ playlist, ...actions }: RowProps) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 border-b border-border px-3 py-2 last:border-0",
        playlist.archived && "opacity-60",
      )}
    >
      <span
        className="h-3 w-3 shrink-0 rounded-full"
        style={{ background: playlist.color }}
      />
      <p className="w-56 shrink-0 truncate text-[13px] font-medium">{playlist.title}</p>
      <p className="min-w-0 flex-1 truncate text-[12px] text-fg-muted">
        {playlist.description || <span className="text-fg-subtle">No description</span>}
      </p>
      {/* The count lives with the bar it describes, not under the title. */}
      <div className="w-48 shrink-0">
        <p className="text-right text-[11px] tabular-nums text-fg-muted">
          {plural(playlist.contentCount, "item")} · {playlist.uploadedCount} uploaded
        </p>
        <ProgressBar
          value={pct(playlist.uploadedCount, playlist.contentCount)}
          color={playlist.color}
          className="mt-1"
        />
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <PlaylistActions playlist={playlist} {...actions} />
      </div>
    </div>
  );
}

export default function Playlists({ embedded }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [view, setView] = useViewMode("playlists");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [editing, setEditing] = useState<Playlist | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Playlist | null>(null);
  const [showingContent, setShowingContent] = useState<Playlist | null>(null);
  const [viewing, setViewing] = useState<Playlist | null>(null);

  const { data: playlists, isLoading } = useQuery({
    queryKey: ["playlists", includeArchived],
    queryFn: () => api.listPlaylists(includeArchived),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["playlists"] });

  const toggleArchive = useMutation({
    mutationFn: ({ id, archived }: { id: number; archived: boolean }) =>
      api.setPlaylistArchived(id, archived),
    onSuccess: invalidate,
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deletePlaylist(id),
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["content"] });
      setConfirmDelete(null);
      notify("Playlist deleted", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (pl: Playlist) => {
    setEditing(pl);
    setModalOpen(true);
  };

  const handlers = (pl: Playlist) => ({
    onView: () => setViewing(pl),
    onContent: () => setShowingContent(pl),
    onEdit: () => openEdit(pl),
    onArchive: () => toggleArchive.mutate({ id: pl.id, archived: !pl.archived }),
    onDelete: () => setConfirmDelete(pl),
  });

  const newButton = (
    <Button variant="primary" size="sm" onClick={openNew}>
      <Plus size={13} /> New playlist
    </Button>
  );

  return (
    <>
      {!embedded && <TopBar title="Playlists" actions={newButton} />}

      <div className="flex min-h-0 flex-1 flex-col p-4">
        <SectionToolbar
          view={view}
          onViewChange={setView}
          description="Playlists group content and hold the description you paste into YouTube."
          includeArchived={includeArchived}
          onIncludeArchivedChange={setIncludeArchived}
          action={newButton}
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <Loading />
          ) : !playlists?.length ? (
            <Card>
              <EmptyState
                icon={<ListVideo size={22} />}
                title="No playlists yet"
                message="Create a playlist to group related Shorts and videos."
                action={
                  <Button variant="primary" onClick={openNew}>
                    <Plus size={14} /> New playlist
                  </Button>
                }
              />
            </Card>
          ) : view === "grid" ? (
            <div className="grid grid-cols-3 gap-3 pb-1">
              {playlists.map((pl) => (
                <PlaylistCard key={pl.id} playlist={pl} {...handlers(pl)} />
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              {playlists.map((pl) => (
                <PlaylistRow key={pl.id} playlist={pl} {...handlers(pl)} />
              ))}
            </Card>
          )}
        </div>
      </div>

      <PlaylistModal
        open={modalOpen}
        playlist={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
      />

      <PlaylistDetail
        playlist={viewing}
        onClose={() => setViewing(null)}
        onEdit={() => {
          const pl = viewing;
          setViewing(null);
          if (pl) openEdit(pl);
        }}
      />

      <ContentListModal
        open={showingContent !== null}
        title={showingContent?.title ?? ""}
        subtitle="Content in this playlist"
        numberKind="playlist"
        filter={{ playlistId: showingContent?.id, includeArchived: true }}
        onClose={() => setShowingContent(null)}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete playlist"
        message={`Delete “${confirmDelete?.title}”? Its content is kept but loses the playlist.`}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
