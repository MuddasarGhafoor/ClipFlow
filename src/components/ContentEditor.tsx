import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lightbulb, ListPlus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type {
  Content,
  ContentInput,
  ContentStatus,
  ContentType,
} from "../lib/types";
import {
  LIMITS,
  STATUS_META,
  STATUS_ORDER,
  TYPE_META,
  formatDate,
  formatTime,
  splitTags,
} from "../lib/utils";
import { DetailBlock, DetailCard, DetailRow, DetailTags } from "./Detail";
import { SlotPicker, TemplatePicker, TitleBankPicker } from "./pickers";
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Modal,
  Segmented,
  Select,
  Textarea,
} from "./ui";

interface Draft {
  contentType: ContentType;
  phaseId: number | null;
  playlistId: number | null;
  seriesId: number | null;
  title: string;
  description: string;
  tags: string;
  status: ContentStatus;
  plannedDate: string;
  plannedTime: string;
}

const EMPTY: Draft = {
  contentType: "short",
  phaseId: null,
  playlistId: null,
  seriesId: null,
  title: "",
  description: "",
  tags: "",
  status: "pending",
  plannedDate: "",
  plannedTime: "",
};

// ------------------------------------------------------------------ editor

export function ContentEditor({
  open,
  item,
  onClose,
}: {
  open: boolean;
  item: Content | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify, settings } = useApp();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [claimedIdea, setClaimedIdea] = useState<number | null>(null);
  const [titleOpen, setTitleOpen] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [slotOpen, setSlotOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data: phases } = useQuery({
    queryKey: ["phases"],
    queryFn: () => api.listPhases(),
  });
  const { data: playlists } = useQuery({
    queryKey: ["playlists"],
    queryFn: () => api.listPlaylists(),
  });
  const { data: seriesList } = useQuery({
    queryKey: ["series"],
    queryFn: () => api.listSeries(),
  });

  useEffect(() => {
    if (!open) return;
    setClaimedIdea(null);
    setDraft(
      item
        ? {
            contentType: item.contentType,
            phaseId: item.phaseId,
            playlistId: item.playlistId,
            seriesId: item.seriesId,
            title: item.title,
            description: item.description,
            tags: item.tags,
            status: item.status,
            plannedDate: item.plannedDate ?? "",
            plannedTime: item.plannedTime ?? "",
          }
        : {
            ...EMPTY,
            // New items open on the defaults chosen in Settings.
            contentType:
              settings.default_content_type === "video" ? "video" : "short",
            status: (STATUS_ORDER.includes(
              settings.default_status as ContentStatus,
            )
              ? settings.default_status
              : "pending") as ContentStatus,
          },
    );
  }, [open, item, settings.default_content_type, settings.default_status]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const payload = (): ContentInput => ({
    contentType: draft.contentType,
    phaseId: draft.phaseId,
    playlistId: draft.playlistId,
    seriesId: draft.seriesId,
    title: draft.title,
    description: draft.description,
    tags: draft.tags,
    status: draft.status,
    plannedDate: draft.plannedDate || null,
    plannedTime: draft.plannedTime || null,
    titleIdeaId: claimedIdea ?? undefined,
  });

  const save = useMutation({
    mutationFn: async () => {
      const saved = item
        ? await api.updateContent(item.id, payload())
        : await api.createContent(payload());
      // A title typed by hand joins the series bank, already spent.
      if (draft.seriesId && draft.title.trim() && claimedIdea === null) {
        await api
          .addUsedTitleIdea(draft.seriesId, draft.title.trim(), saved.id)
          .catch(() => undefined);
      }
      return saved;
    },
    onSuccess: () => {
      queryClient.invalidateQueries();
      notify(item ? "Saved" : "Content created", "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const remove = useMutation({
    mutationFn: () => api.deleteContent([item!.id]),
    onSuccess: () => {
      queryClient.invalidateQueries();
      setConfirmDelete(false);
      onClose();
      notify("Deleted", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const tags = splitTags(draft.tags);
  const series = seriesList?.find((s) => s.id === draft.seriesId);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        width="max-w-3xl"
        title={
          item
            ? `${TYPE_META[item.contentType].label} #${item.contentNumber}`
            : "New content"
        }
        subtitle={
          item
            ? [item.seriesName, item.phaseName, item.playlistTitle]
                .filter(Boolean)
                .join("  ·  ") || undefined
            : "Pick where it belongs, then fill it in."
        }
        footer={
          <>
            {item && (
              <Button
                variant="ghost"
                className="mr-auto text-[var(--danger)]"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={14} /> Delete
              </Button>
            )}
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => save.mutate()}
              disabled={save.isPending}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {/* ------------------------------------------------ belonging */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <Segmented
                fullWidth
                value={draft.contentType}
                onChange={(v) => set("contentType", v)}
                options={[
                  { value: "short" as const, label: "Short" },
                  { value: "video" as const, label: "Video" },
                ]}
              />
            </Field>
            <Field label="Status">
              <Select
                value={draft.status}
                onChange={(e) => set("status", e.target.value as ContentStatus)}
              >
                {STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Phase">
              <Select
                value={draft.phaseId ?? ""}
                onChange={(e) =>
                  set("phaseId", e.target.value === "" ? null : Number(e.target.value))
                }
              >
                <option value="">No phase</option>
                {phases?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Series">
              <Select
                value={draft.seriesId ?? ""}
                onChange={(e) => {
                  set("seriesId", e.target.value === "" ? null : Number(e.target.value));
                  // A title picked from one series' bank is just text in another.
                  setClaimedIdea(null);
                }}
              >
                <option value="">No series</option>
                {seriesList?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Playlist">
              <Select
                value={draft.playlistId ?? ""}
                onChange={(e) =>
                  set(
                    "playlistId",
                    e.target.value === "" ? null : Number(e.target.value),
                  )
                }
              >
                <option value="">No playlist</option>
                {playlists?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {/* ---------------------------------------------------- title */}
          <Field
            label="Title"
            hint={
              draft.seriesId
                ? `${draft.title.length}/${LIMITS.title} · a new title joins ${
                    series?.name ?? "the series"
                  }'s bank as used`
                : `${draft.title.length}/${LIMITS.title}`
            }
          >
            <div className="flex gap-1.5">
              <Input
                value={draft.title}
                onChange={(e) => {
                  set("title", e.target.value);
                  setClaimedIdea(null);
                }}
                placeholder="Write one, or take it from the bank"
                maxLength={LIMITS.title}
              />
              <Button
                title={
                  draft.seriesId ? "Pick from the title bank" : "Pick a series first"
                }
                onClick={() => setTitleOpen(true)}
                disabled={!draft.seriesId}
              >
                <Lightbulb size={14} />
              </Button>
            </div>
          </Field>

          {/* ---------------------------------------------- description */}
          <Field label="Description" hint={`${draft.description.length}/${LIMITS.description}`}>
            <div className="flex gap-1.5">
              <Textarea
                rows={6}
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                maxLength={LIMITS.description}
              />
              <Button
                title="Take a template"
                className="self-start"
                onClick={() => setDescOpen(true)}
              >
                <ListPlus size={14} />
              </Button>
            </div>
          </Field>

          {/* ----------------------------------------------------- tags */}
          <Field
            label="Tags"
            hint={`${tags.length} tags · ${draft.tags.length}/${LIMITS.tags}`}
          >
            <div className="flex gap-1.5">
              <Textarea
                rows={2}
                value={draft.tags}
                onChange={(e) => set("tags", e.target.value)}
                placeholder="gaming, shorts, barricade"
                maxLength={LIMITS.tags}
              />
              <Button
                title="Take a template"
                className="self-start"
                onClick={() => setTagsOpen(true)}
              >
                <ListPlus size={14} />
              </Button>
            </div>
          </Field>

          {/* ------------------------------------------------------ when */}
          <Field
            label="Slot"
            hint="Taken from the phase's upload grid — pick one, or clear it to leave unscheduled."
          >
            <div className="flex items-center gap-2">
              <Button onClick={() => setSlotOpen(true)} disabled={!draft.phaseId}>
                {draft.plannedDate
                  ? `${formatDate(draft.plannedDate)} · ${formatTime(draft.plannedTime)}`
                  : draft.phaseId
                    ? "Choose a slot"
                    : "Pick a phase first"}
              </Button>
              {draft.plannedDate && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    set("plannedDate", "");
                    set("plannedTime", "");
                  }}
                >
                  Clear
                </Button>
              )}
              <div className="flex-1" />
              <Badge color={STATUS_META[draft.status].color}>
                {STATUS_META[draft.status].label}
              </Badge>
            </div>
          </Field>
        </div>
      </Modal>

      <TitleBankPicker
        open={titleOpen}
        seriesId={draft.seriesId}
        seriesName={series?.name}
        onPick={(body, ideaId) => {
          set("title", body);
          setClaimedIdea(ideaId);
        }}
        onClose={() => setTitleOpen(false)}
      />
      <TemplatePicker
        kind="description"
        open={descOpen}
        onPick={(body) => set("description", body)}
        onClose={() => setDescOpen(false)}
      />
      <TemplatePicker
        kind="tags"
        open={tagsOpen}
        onPick={(body) => set("tags", body)}
        onClose={() => setTagsOpen(false)}
      />
      <SlotPicker
        open={slotOpen}
        phaseId={draft.phaseId}
        contentType={draft.contentType}
        currentDate={draft.plannedDate}
        currentTime={draft.plannedTime}
        onPick={(slot) => {
          set("plannedDate", slot.date);
          set("plannedTime", slot.time);
          if (slot.seriesId && !draft.seriesId) set("seriesId", slot.seriesId);
        }}
        onClose={() => setSlotOpen(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete content"
        message={`Delete ${item?.contentType} #${item?.contentNumber}? This cannot be undone.`}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

// ------------------------------------------------------------------ viewer

/**
 * Everything one item carries, copyable piece by piece. Every eye button in
 * the app — Content, Calendar, Home — opens this same dialog, so an item
 * always reads the same way wherever you meet it.
 */
export function ContentViewer({
  item,
  onClose,
  onEdit,
}: {
  item: Content | null;
  onClose: () => void;
  /** Omitted where editing does not belong; the button then disappears. */
  onEdit?: () => void;
}) {
  if (!item) return null;
  const tags = splitTags(item.tags);

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-3xl"
      title={item.title || "Untitled"}
      subtitle={`${TYPE_META[item.contentType].short}${item.contentNumber} · ${formatDate(
        item.plannedDate,
      )} · ${formatTime(item.plannedTime)}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {onEdit && (
            <Button variant="primary" onClick={onEdit}>
              Edit
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {/* What gets pasted into YouTube, in the order it is pasted. */}
        <DetailBlock label="Title" value={item.title} placeholder="Untitled." />
        <DetailBlock label="Description" value={item.description} />
        <DetailTags tags={tags} />

        {/* Where it sits: its own numbers on the left, what it belongs to on
            the right. */}
        {/* Facts, not text to paste — so none of these carry a copy button. */}
        <div className="grid grid-cols-2 gap-3">
          <DetailCard>
            <DetailRow
              label="Number"
              copyable={false}
              value={`${TYPE_META[item.contentType].short}${item.contentNumber}`}
            />
            <DetailRow
              label="Type"
              copyable={false}
              value={TYPE_META[item.contentType].label}
            />
            <DetailRow
              label="Date"
              copyable={false}
              value={formatDate(item.plannedDate)}
            />
            <DetailRow
              label="Time"
              copyable={false}
              value={formatTime(item.plannedTime)}
            />
          </DetailCard>

          <DetailCard>
            <DetailRow label="Phase" copyable={false} value={item.phaseName ?? ""} />
            <DetailRow label="Series" copyable={false} value={item.seriesName ?? ""} />
            <DetailRow
              label="Playlist"
              copyable={false}
              value={item.playlistTitle ?? ""}
            />
            <DetailRow
              label="Status"
              copyable={false}
              value={
                <Badge color={STATUS_META[item.status].color}>
                  {STATUS_META[item.status].label}
                </Badge>
              }
            />
          </DetailCard>
        </div>
      </div>
    </Modal>
  );
}
