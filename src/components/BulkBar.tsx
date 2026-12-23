import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Copy, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";

import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { BulkPatch, Content, ContentStatus } from "../lib/types";
import { Dropdown } from "./Dropdown";
import { STATUS_OPTIONS } from "./StatusSelect";
import { Button, ConfirmDialog, Field, Input, Modal } from "./ui";

const count = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/** What can be done to every ticked item at once. */
export function BulkBar({ items, onClear }: { items: Content[]; onClear: () => void }) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ids = items.map((i) => i.id);
  const allArchived = items.every((i) => i.archived);

  const finish = (message: string) => {
    queryClient.invalidateQueries();
    setEditing(false);
    setConfirmDelete(false);
    onClear();
    notify(message, "success");
  };
  const onError = (err: unknown) => notify(errorMessage(err), "error");

  const update = useMutation({
    mutationFn: (patch: BulkPatch) => api.bulkUpdateContent(ids, patch),
    onSuccess: (n) => finish(`${count(n)} changed`),
    onError,
  });
  const duplicate = useMutation({
    mutationFn: () => api.duplicateContent(ids),
    onSuccess: (made) => finish(`${count(made.length)} duplicated, without a slot`),
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteContent(ids),
    onSuccess: (n) => finish(`${count(n)} deleted`),
    onError,
  });
  const busy = update.isPending || duplicate.isPending || remove.isPending;

  return (
    <div className="mb-2 flex h-11 shrink-0 items-center gap-2 rounded-md border border-accent bg-accent-soft px-3">
      <span className="text-[13px] font-medium tabular-nums">{count(items.length)} selected</span>
      <div className="flex-1" />
      <Dropdown<ContentStatus>
        size="sm"
        className="w-40"
        value={undefined}
        placeholder="Set status"
        disabled={busy}
        options={STATUS_OPTIONS}
        onChange={(status) => update.mutate({ status })}
      />
      <Button size="sm" disabled={busy} onClick={() => setEditing(true)}>
        <Pencil size={13} /> Edit
      </Button>
      <Button size="sm" disabled={busy} onClick={() => duplicate.mutate()}>
        <Copy size={13} /> Duplicate
      </Button>
      <Button
        size="sm"
        disabled={busy}
        onClick={() => update.mutate({ archived: !allArchived })}
      >
        {allArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
        {allArchived ? "Restore" : "Archive"}
      </Button>
      <Button
        size="sm"
        disabled={busy}
        className="text-[var(--danger)]"
        onClick={() => setConfirmDelete(true)}
      >
        <Trash2 size={13} /> Delete
      </Button>
      <Button size="icon" variant="ghost" title="Clear selection" onClick={onClear}>
        <X size={14} />
      </Button>

      {editing && (
        <BulkEditDialog
          total={items.length}
          busy={busy}
          onClose={() => setEditing(false)}
          onSave={(patch) => update.mutate(patch)}
        />
      )}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete content"
        message={`Delete ${count(items.length)}? This cannot be undone.`}
        confirmDisabled={busy}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

const KEEP = "keep";
/** "keep" leaves the field alone, "" empties it, anything else is an id. */
type Choice = string;

function BulkEditDialog({
  total,
  busy,
  onClose,
  onSave,
}: {
  total: number;
  busy: boolean;
  onClose: () => void;
  onSave: (patch: BulkPatch) => void;
}) {
  const [status, setStatus] = useState<ContentStatus | typeof KEEP>(KEEP);
  const [phase, setPhase] = useState<Choice>(KEEP);
  const [series, setSeries] = useState<Choice>(KEEP);
  const [playlist, setPlaylist] = useState<Choice>(KEEP);
  const [direction, setDirection] = useState<"later" | "earlier">("later");
  const [days, setDays] = useState("");

  const { data: phases } = useQuery({ queryKey: ["phases"], queryFn: () => api.listPhases() });
  const { data: seriesList } = useQuery({ queryKey: ["series"], queryFn: () => api.listSeries() });
  const { data: playlists } = useQuery({
    queryKey: ["playlists"],
    queryFn: () => api.listPlaylists(),
  });

  const choices = (none: string, rows: { id: number; label: string }[]) => [
    { value: KEEP, label: "Keep as is" },
    { value: "", label: none },
    ...rows.map((r) => ({ value: String(r.id), label: r.label })),
  ];

  const patch: BulkPatch = {};
  if (status !== KEEP) patch.status = status;
  if (phase !== KEEP) patch.phaseId = phase ? Number(phase) : null;
  if (series !== KEEP) patch.seriesId = series ? Number(series) : null;
  if (playlist !== KEEP) patch.playlistId = playlist ? Number(playlist) : null;
  const shift = Number.parseInt(days, 10) || 0;
  if (shift > 0) patch.shiftDays = direction === "later" ? shift : -shift;

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-lg"
      title={`Edit ${count(total)}`}
      subtitle="Only what you change here is changed."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={busy || Object.keys(patch).length === 0}
            onClick={() => onSave(patch)}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Status">
          <Dropdown<ContentStatus | typeof KEEP>
            value={status}
            onChange={setStatus}
            options={[{ value: KEEP, label: "Keep as is" }, ...STATUS_OPTIONS]}
          />
        </Field>
        <Field label="Phase">
          <Dropdown
            value={phase}
            onChange={setPhase}
            options={choices(
              "No phase",
              (phases ?? []).map((p) => ({ id: p.id, label: p.name })),
            )}
          />
        </Field>
        <Field label="Series">
          <Dropdown
            value={series}
            onChange={setSeries}
            options={choices(
              "No series",
              (seriesList ?? []).map((s) => ({ id: s.id, label: s.name })),
            )}
          />
        </Field>
        <Field label="Playlist">
          <Dropdown
            value={playlist}
            onChange={setPlaylist}
            options={choices(
              "No playlist",
              (playlists ?? []).map((p) => ({ id: p.id, label: p.title })),
            )}
          />
        </Field>
        <Field label="Move by days" className="col-span-2" hint="Items without a date stay without one.">
          <div className="flex gap-2">
            <Input
              inputMode="numeric"
              value={days}
              placeholder="0"
              onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 4))}
            />
            <Dropdown<"later" | "earlier">
              className="w-32 shrink-0"
              value={direction}
              onChange={setDirection}
              options={[
                { value: "later", label: "Later" },
                { value: "earlier", label: "Earlier" },
              ]}
            />
          </div>
        </Field>
      </div>
    </Modal>
  );
}
