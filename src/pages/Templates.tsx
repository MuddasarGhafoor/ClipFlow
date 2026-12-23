import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { TopBar } from "../components/AppShell";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Loading,
  Modal,
  Segmented,
  Textarea,
} from "../components/ui";
import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { Template, TemplateInput, TemplateKind } from "../lib/types";
import { splitTags } from "../lib/utils";

const KINDS: {
  value: TemplateKind;
  label: string;
  hint: string;
  placeholder: string;
}[] = [
  {
    value: "description",
    label: "Description",
    hint: "Every item fills in its own {number}, {title}, {series}, {phase} and {type}.",
    placeholder:
      "Barricade Epic Moments — Episode {number}\n\nSubscribe for a new Short every day.\n\n#shorts #gaming",
  },
  {
    value: "tags",
    label: "Tags",
    hint: "Words separated by commas. {series} and the other markers work here too.",
    placeholder: "gaming, shorts, barricade, mobile gaming",
  },
];

const kindMeta = (kind: TemplateKind) => KINDS.find((k) => k.value === kind) ?? KINDS[0];

function bodyCount(template: Template): string {
  if (template.kind === "tags") {
    const n = splitTags(template.body).length;
    return `${n} tag${n === 1 ? "" : "s"}`;
  }
  const n = template.body.trim().length;
  return `${n} character${n === 1 ? "" : "s"}`;
}

const EMPTY: TemplateInput = { name: "", kind: "description", body: "" };

function TemplateModal({
  open,
  template,
  defaultKind,
  onClose,
}: {
  open: boolean;
  template: Template | null;
  defaultKind: TemplateKind;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [draft, setDraft] = useState<TemplateInput>(EMPTY);

  useEffect(() => {
    if (!open) return;
    setDraft(
      template
        ? { name: template.name, kind: template.kind, body: template.body }
        : { ...EMPTY, kind: defaultKind },
    );
  }, [open, template, defaultKind]);

  const save = useMutation({
    mutationFn: () =>
      template ? api.updateTemplate(template.id, draft) : api.createTemplate(draft),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      notify(template ? "Template saved" : "Template created", "success");
      onClose();
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const set = <K extends keyof TemplateInput>(key: K, value: TemplateInput[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const meta = kindMeta(draft.kind);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={template ? `Edit ${template.name}` : "New template"}
      width="max-w-2xl"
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
        <Field label="Type">
          <Segmented
            fullWidth
            value={draft.kind}
            onChange={(v) => set("kind", v)}
            options={KINDS.map((k) => ({ value: k.value, label: k.label }))}
          />
        </Field>

        <Field label="Name" hint="What this is for — a game, a series, a style">
          <Input
            autoFocus
            value={draft.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. Barricade Epic Moments"
          />
        </Field>

        {/* Same height for both types, so switching the type above never
            resizes the dialog. */}
        <Field label={meta.label} hint={meta.hint}>
          <Textarea
            rows={12}
            value={draft.body}
            onChange={(e) => set("body", e.target.value)}
            placeholder={meta.placeholder}
          />
        </Field>
      </div>
    </Modal>
  );
}

function TagList({ body }: { body: string }) {
  const tags = splitTags(body);
  if (tags.length === 0) {
    return <p className="px-4 py-3 text-[12px] text-fg-subtle">No tags yet.</p>;
  }
  return (
    <div className="flex flex-wrap gap-1.5 px-4 py-3">
      {tags.map((tag) => (
        <span
          key={tag}
          className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[12px] text-fg-muted"
        >
          {tag}
        </span>
      ))}
    </div>
  );
}

function TemplateCard({
  template,
  onEdit,
  onDelete,
}: {
  template: Template;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { copy } = useApp();
  const meta = kindMeta(template.kind);

  return (
    <Card className="flex flex-col overflow-hidden">
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="min-w-0">
          <h3 className="truncate text-[13px] font-semibold">{template.name}</h3>
          <p className="mt-0.5 text-[11px] text-fg-muted">
            {meta.label} · {bodyCount(template)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            size="icon"
            variant="ghost"
            title="Copy"
            onClick={() => copy(template.body, `${template.name} copied`)}
          >
            <Copy size={13} />
          </Button>
          <Button size="icon" variant="ghost" title="Edit" onClick={onEdit}>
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

      <div className="min-h-0 flex-1">
        {template.kind === "tags" ? (
          <TagList body={template.body} />
        ) : (
          <p className="whitespace-pre-wrap px-4 py-3 text-[13px] leading-relaxed text-fg-muted">
            {template.body.trim() || (
              <span className="text-fg-subtle">Nothing written yet.</span>
            )}
          </p>
        )}
      </div>
    </Card>
  );
}

/**
 * A bank of reusable descriptions and tag sets. Nothing here is applied
 * automatically — you copy what you need. Title banks live on a series.
 */
export default function Templates({ embedded }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const [kindFilter, setKindFilter] = useState<TemplateKind | "all">("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Template | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Template | null>(null);

  const { data: templates, isLoading } = useQuery({
    queryKey: ["templates"],
    queryFn: () => api.listTemplates(),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTemplate(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["templates"] });
      setConfirmDelete(null);
      notify("Template deleted", "success");
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (templates ?? []).filter(
      (t) =>
        (kindFilter === "all" || t.kind === kindFilter) &&
        (term === "" ||
          t.name.toLowerCase().includes(term) ||
          t.body.toLowerCase().includes(term)),
    );
  }, [templates, kindFilter, search]);

  const openNew = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const newButton = (
    <Button variant="primary" size="sm" onClick={openNew}>
      <Plus size={13} /> New template
    </Button>
  );

  return (
    <>
      {!embedded && <TopBar title="Templates" actions={newButton} />}

      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div className="mb-3 flex items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search templates"
            className="h-8 max-w-xs"
          />
          <Segmented
            value={kindFilter}
            onChange={setKindFilter}
            options={[
              { value: "all" as const, label: "All" },
              ...KINDS.map((k) => ({ value: k.value, label: k.label })),
            ]}
          />
          <div className="flex-1" />
          <span className="text-[12px] text-fg-muted">
            {visible.length} template{visible.length === 1 ? "" : "s"}
          </span>
          {embedded && newButton}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <Loading />
          ) : visible.length === 0 ? (
            <Card>
              <EmptyState
                icon={<FileText size={22} />}
                title={templates?.length ? "Nothing matches" : "No templates yet"}
                message={
                  templates?.length
                    ? "Try another search, or a different type."
                    : "Build a bank of the descriptions and tag sets you reuse."
                }
                action={
                  templates?.length ? undefined : (
                    <Button variant="primary" onClick={openNew}>
                      <Plus size={14} /> New template
                    </Button>
                  )
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-3 gap-3 pb-1">
              {visible.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  onEdit={() => {
                    setEditing(template);
                    setModalOpen(true);
                  }}
                  onDelete={() => setConfirmDelete(template)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <TemplateModal
        open={modalOpen}
        template={editing}
        defaultKind={kindFilter === "all" ? "description" : kindFilter}
        onClose={() => {
          setModalOpen(false);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete template"
        message={`Delete “${confirmDelete?.name}”? This cannot be undone.`}
        onConfirm={() => confirmDelete && remove.mutate(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
