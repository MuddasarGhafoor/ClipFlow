import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Pencil, Plus, Trash2, Tv } from "lucide-react";
import { useEffect, useState } from "react";

import logo from "../assets/logo.svg";
import {
  Button,
  Card,
  ColorPicker,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Loading,
  Modal,
  Textarea,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { Channel, ChannelCard } from "../lib/types";
import { ACCENTS, cn, formatDate, plural } from "../lib/utils";

function ChannelModal({
  open,
  channel,
  onClose,
}: {
  open: boolean;
  channel: Channel | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(ACCENTS.indigo);

  useEffect(() => {
    if (!open) return;
    setName(channel?.name ?? "");
    setDescription(channel?.description ?? "");
    setColor(channel?.color ?? ACCENTS.indigo);
  }, [open, channel]);

  const save = useMutation({
    mutationFn: () =>
      channel
        ? api.updateChannel(channel.id, name, description, color)
        : api.createChannel(name, description, color),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      notify(channel ? "Channel saved" : "Channel created", "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={channel ? `Edit ${channel.name}` : "New channel"}
      subtitle="A channel keeps its own phases, series, playlists and content."
      width="max-w-lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!name.trim() || save.isPending}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Puzzle Channel"
          />
        </Field>
        <Field label="Description">
          <Textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What this channel is for."
          />
        </Field>
        <Field label="Colour">
          <ColorPicker
            className="pt-1"
            colors={ACCENTS}
            value={color}
            onChange={(_, hex) => setColor(hex)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The front door. One card per channel - open it, rename it, or delete it and
 * everything inside. Nothing else in the app knows channels exist: opening one
 * simply points the database at that channel's file.
 */
export default function Channels({ onOpened }: { onOpened: () => void }) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [editing, setEditing] = useState<Channel | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ChannelCard | null>(null);
  const [password, setPassword] = useState("");
  const closeDelete = () => {
    setConfirmDelete(null);
    setPassword("");
  };

  const { data: channels, isPending } = useQuery({
    queryKey: ["channels"],
    queryFn: api.listChannels,
  });

  const open = useMutation({
    mutationFn: (id: string) => api.openChannel(id),
    onSuccess: (channel) => {
      // Everything cached belongs to the channel we just left. Seed the new
      // one straight after, so the app switches over on this render instead of
      // showing a blank frame while it asks the backend what it just told it.
      // The channel entry itself stays: the settings and the lock hang on it.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "channel" });
      queryClient.setQueryData(["channel", "current"], channel);
      onOpened();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteChannel(id, password || undefined),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels"] });
      closeDelete();
      notify("Channel deleted", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-bg">
      <header className="flex shrink-0 items-center gap-3 px-8 pb-4 pt-8">
        <img src={logo} alt="" className="h-10 w-10 rounded-lg" />
        <div className="flex-1">
          <h1 className="text-[20px] font-semibold leading-tight">ClipFlow</h1>
          <p className="text-[13px] text-fg-muted">
            Pick a channel to manage, or start a new one.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          <Plus size={14} /> New channel
        </Button>
      </header>

      <div className="px-8 pb-8">
        {isPending ? (
          <Loading />
        ) : !channels?.length ? (
          <Card>
            <EmptyState
              icon={<Tv size={22} />}
              title="No channels yet"
              message="Create one per YouTube channel. Each keeps its own database, so nothing is ever mixed together."
              action={
                <Button
                  variant="primary"
                  onClick={() => {
                    setEditing(null);
                    setModalOpen(true);
                  }}
                >
                  <Plus size={14} /> New channel
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="grid grid-cols-3 gap-4">
            {channels.map((c) => (
              <Card key={c.id} className="flex flex-col overflow-hidden">
                <div className="h-1 w-full shrink-0" style={{ background: c.color }} />
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start gap-2">
                    <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                      {c.name}
                    </h2>
                    {c.locked && (
                      <Lock size={13} className="mt-1 shrink-0 text-fg-subtle" />
                    )}
                    {c.lastOpened && (
                      <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                        Last used
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 line-clamp-2 min-h-[2.4rem] text-[12px] leading-relaxed text-fg-muted">
                    {c.description || (
                      <span className="text-fg-subtle">No description yet.</span>
                    )}
                  </p>
                  <p className="mt-3 text-[11px] tabular-nums text-fg-subtle">
                    {plural(c.contentCount, "item")} · {plural(c.phaseCount, "phase")} ·{" "}
                    {sizeLabel(c.sizeBytes)}
                  </p>
                  <p className="mt-1 text-[11px] text-fg-subtle">
                    Created {formatDate(c.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 border-t border-border px-3 py-2.5">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={open.isPending}
                    onClick={() => open.mutate(c.id)}
                  >
                    Open channel
                  </Button>
                  <div className="flex-1" />
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Edit"
                    onClick={() => {
                      setEditing(c);
                      setModalOpen(true);
                    }}
                  >
                    <Pencil size={13} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Delete"
                    className={cn("text-[var(--danger)]")}
                    onClick={() => setConfirmDelete(c)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <ChannelModal
        open={modalOpen}
        channel={editing}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete channel"
        message={`Delete “${confirmDelete?.name}” and everything in it - ${plural(
          confirmDelete?.contentCount ?? 0,
          "item",
        )}, its phases, series, playlists and backups? This cannot be undone.`}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
        onCancel={closeDelete}
        confirmDisabled={confirmDelete?.locked && !password}
      >
        {confirmDelete?.locked && (
          <Input
            autoFocus
            type="password"
            className="mt-3"
            placeholder="Channel password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}
      </ConfirmDialog>
    </div>
  );
}
