import { useQuery } from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import { Check, Download, FileDown } from "lucide-react";
import { useMemo, useState } from "react";

import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import { buildPdf } from "../lib/pdf";
import type { ContentFilter, ContentStatus, ContentType, ExportDataset } from "../lib/types";
import {
  STATUS_META,
  STATUS_ORDER,
  cn,
  downloadFileName,
  formatDate,
  plural,
  todayISO,
} from "../lib/utils";
import { Button, Checkbox, Field, Input, Modal, Select } from "./ui";

const FORMATS = [
  {
    format: "pdf",
    label: "PDF (.pdf)",
    ext: "pdf",
    hint: "Laid out in colour — tables, progress bars and status pills. For reading and sharing.",
  },
  {
    format: "csv",
    label: "CSV (.csv)",
    ext: "csv",
    hint: "One row per record, UTF-8 with a BOM so Excel opens it correctly.",
  },
  {
    format: "tsv",
    label: "Tab separated (.tsv)",
    ext: "tsv",
    hint: "The safest paste into a spreadsheet — nothing is confused by a comma.",
  },
  {
    format: "md",
    label: "Markdown tables (.md)",
    ext: "md",
    hint: "Ready to drop into a README, a doc or an issue.",
  },
  {
    format: "txt",
    label: "Readable text (.txt)",
    ext: "txt",
    hint: "Every field on its own line — best when the point is reading descriptions.",
  },
  {
    format: "json",
    label: "JSON (.json)",
    ext: "json",
    hint: "Exact shapes, nothing flattened. For scripts, or a second copy of everything.",
  },
];

/** What each dataset actually puts in the file, said plainly. */
const DATASETS: { value: ExportDataset; label: string; blurb: string }[] = [
  {
    value: "content",
    label: "Content",
    blurb: "Title, description, tags, notes, status, slot, and its phase, series and playlist",
  },
  {
    value: "phases",
    label: "Phases",
    blurb: "Dates, cadence, upload times, exception days, progress, description and notes",
  },
  {
    value: "series",
    label: "Series",
    blurb: "Description, numbering, progress and how much of the title bank is left",
  },
  {
    value: "playlists",
    label: "Playlists",
    blurb: "Description, notes and how many of its items are uploaded",
  },
  {
    value: "templates",
    label: "Templates",
    blurb: "Every saved description and tag block, in full",
  },
  {
    value: "titles",
    label: "Title banks",
    blurb: "Every title idea, its series, and whether it has been used",
  },
  {
    value: "report",
    label: "Report",
    blurb: "Totals, the split by status, and the daily figures for the window below",
  },
];

type Scope = "all" | "phase" | "series" | "playlist";

const SCOPE_LABEL: Record<Scope, string> = {
  all: "the whole channel",
  phase: "phase",
  series: "series",
  playlist: "playlist",
};

/**
 * One export for the whole app. The left half is the choosing; the right half
 * says, in words and numbers, exactly what is about to be written and to which
 * file — so nobody has to press Export to find out what they picked.
 */
export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { notify } = useApp();

  const [datasets, setDatasets] = useState<ExportDataset[]>(["content"]);
  const [scope, setScope] = useState<Scope>("all");
  const [targetId, setTargetId] = useState("");
  const [status, setStatus] = useState<ContentStatus | "">("");
  const [contentType, setContentType] = useState<ContentType | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [format, setFormat] = useState("pdf");
  const [includeArchived, setIncludeArchived] = useState(true);
  const [detailed, setDetailed] = useState(true);
  const [busy, setBusy] = useState(false);

  const { data: phases } = useQuery({
    queryKey: ["phases", true],
    queryFn: () => api.listPhases(true),
    enabled: open,
  });
  const { data: seriesList } = useQuery({
    queryKey: ["series", true],
    queryFn: () => api.listSeries(true),
    enabled: open,
  });
  const { data: playlists } = useQuery({
    queryKey: ["playlists", true],
    queryFn: () => api.listPlaylists(true),
    enabled: open,
  });
  const { data: templates } = useQuery({
    queryKey: ["templates"],
    queryFn: () => api.listTemplates(),
    enabled: open,
  });
  const { data: titleIdeas } = useQuery({
    queryKey: ["title-ideas", "all"],
    queryFn: () => api.listTitleIdeas(),
    enabled: open,
  });
  const { data: channel } = useQuery({
    queryKey: ["channel", "current"],
    queryFn: api.currentChannel,
    enabled: open,
  });

  const targets = useMemo(() => {
    if (scope === "phase") return (phases ?? []).map((p) => ({ id: p.id, label: p.name }));
    if (scope === "series")
      return (seriesList ?? []).map((s) => ({ id: s.id, label: s.name }));
    if (scope === "playlist")
      return (playlists ?? []).map((p) => ({ id: p.id, label: p.title }));
    return [];
  }, [scope, phases, seriesList, playlists]);

  const filter: ContentFilter = useMemo(
    () => ({
      phaseId: scope === "phase" && targetId ? Number(targetId) : undefined,
      seriesId: scope === "series" && targetId ? Number(targetId) : undefined,
      playlistId: scope === "playlist" && targetId ? Number(targetId) : undefined,
      statuses: status ? [status] : undefined,
      contentType: contentType || undefined,
      dateFrom: from || undefined,
      dateTo: to || undefined,
      includeArchived,
      sortBy: "planned",
      sortDir: "asc",
      limit: 20000,
    }),
    [scope, targetId, status, contentType, from, to, includeArchived],
  );

  const wantsContent = datasets.includes("content");

  const { data: preview } = useQuery({
    queryKey: ["content", "export-preview", filter],
    queryFn: () => api.listContent({ ...filter, limit: 1 }),
    enabled: open && wantsContent,
  });

  /** How many records each ticked dataset will contribute. */
  const counts: Record<ExportDataset, number | null> = {
    content: preview?.total ?? null,
    phases: phases?.length ?? null,
    series: seriesList?.length ?? null,
    playlists: playlists?.length ?? null,
    templates: templates?.length ?? null,
    titles: titleIdeas?.length ?? null,
    report: 1,
  };

  const toggle = (value: ExportDataset) =>
    setDatasets((list) =>
      list.includes(value) ? list.filter((d) => d !== value) : [...list, value],
    );

  const needsTarget = scope !== "all" && targetId === "";
  const nothingPicked = datasets.length === 0;
  const chosenFormat = FORMATS.find((f) => f.format === format)!;
  const targetLabel = targets.find((t) => String(t.id) === targetId)?.label ?? "";

  const fileName = downloadFileName(
    `clipflow-${channel?.name?.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "export"}`,
    chosenFormat.ext,
  );

  /** The content filter, as a sentence rather than a form to re-read. */
  const filterWords = [
    scope === "all" ? "everything in the channel" : `${SCOPE_LABEL[scope]} “${targetLabel || "…"}”`,
    status ? STATUS_META[status].label.toLowerCase() : null,
    contentType ? (contentType === "short" ? "Shorts only" : "videos only") : null,
    from || to
      ? `slots ${from ? formatDate(from) : "any"} to ${to ? formatDate(to) : "any"}`
      : null,
    includeArchived ? "archived included" : "live items only",
  ].filter(Boolean) as string[];

  async function run() {
    setBusy(true);
    try {
      const path = await save({
        defaultPath: fileName,
        filters: [{ name: chosenFormat.ext.toUpperCase(), extensions: [chosenFormat.ext] }],
      });
      if (!path) return;

      if (format === "pdf") {
        // The PDF is drawn from the live data rather than a text rendering,
        // so it can carry colour, bars and a card per item.
        const [content, phaseList, series, playlistList, templateList, titles, report] =
          await Promise.all([
            wantsContent ? api.listContent(filter).then((p) => p.items) : undefined,
            datasets.includes("phases") ? api.listPhases(true) : undefined,
            datasets.includes("series") ? api.listSeries(true) : undefined,
            datasets.includes("playlists") ? api.listPlaylists(true) : undefined,
            datasets.includes("templates") ? api.listTemplates() : undefined,
            datasets.includes("titles") ? api.listTitleIdeas() : undefined,
            datasets.includes("report")
              ? api.reportBundle(from || undefined, to || undefined)
              : undefined,
          ]);
        const bytes = buildPdf({
          channel,
          content,
          phases: phaseList,
          series,
          playlists: playlistList,
          templates: templateList,
          titles,
          report,
          detailed,
        });
        await api.writeBinaryFile(path, bytes);
      } else {
        const contents = await api.exportData({
          format,
          datasets,
          filter,
          from: from || null,
          to: to || null,
        });
        await api.writeTextFile(path, contents);
      }

      notify("Exported", "success");
      onClose();
    } catch (err) {
      notify(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export"
      subtitle="Everything ClipFlow knows, in whatever shape you need it"
      width="max-w-4xl"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={run}
            disabled={busy || needsTarget || nothingPicked}
          >
            <Download size={14} /> {busy ? "Exporting…" : "Export"}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[1fr_260px] gap-4">
        {/* ------------------------------------------------ the choosing */}
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <div className="mb-1.5 flex items-baseline gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                1 · What to include
              </p>
              <div className="flex-1" />
              <button
                type="button"
                className="text-[12px] font-medium text-accent hover:underline"
                onClick={() =>
                  setDatasets(
                    datasets.length === DATASETS.length ? [] : DATASETS.map((d) => d.value),
                  )
                }
              >
                {datasets.length === DATASETS.length ? "Clear all" : "Select everything"}
              </button>
            </div>

            <div className="overflow-hidden rounded-md border border-border">
              {DATASETS.map((d) => {
                const on = datasets.includes(d.value);
                const n = counts[d.value];
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => toggle(d.value)}
                    className={cn(
                      "flex w-full items-start gap-2.5 border-b border-border px-3 py-2 text-left last:border-0",
                      on ? "bg-accent-soft/40" : "hover:bg-surface-2",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                        on
                          ? "border-accent bg-accent text-accent-fg"
                          : "border-border-strong",
                      )}
                    >
                      {on && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="text-[13px] font-medium">{d.label}</span>
                        <span className="text-[11px] tabular-nums text-fg-subtle">
                          {n === null ? "…" : d.value === "report" ? "" : n}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-fg-muted">
                        {d.blurb}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className={cn("flex flex-col gap-3", !wantsContent && "opacity-45")}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
              2 · Narrow the content
            </p>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Belongs to">
                <Select
                  disabled={!wantsContent}
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as Scope);
                    setTargetId("");
                  }}
                >
                  <option value="all">Everything</option>
                  <option value="phase">One phase</option>
                  <option value="series">One series</option>
                  <option value="playlist">One playlist</option>
                </Select>
              </Field>
              <Field label={scope === "all" ? "Everything" : "Which one"}>
                <Select
                  value={targetId}
                  disabled={!wantsContent || scope === "all"}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  <option value="">
                    {scope === "all" ? "The whole channel" : "Choose…"}
                  </option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Status">
                <Select
                  disabled={!wantsContent}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ContentStatus | "")}
                >
                  <option value="">Every status</option>
                  {STATUS_ORDER.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Type">
                <Select
                  disabled={!wantsContent}
                  value={contentType}
                  onChange={(e) => setContentType(e.target.value as ContentType | "")}
                >
                  <option value="">Shorts and videos</option>
                  <option value="short">Shorts only</option>
                  <option value="video">Videos only</option>
                </Select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Slots from" hint="Empty means no limit">
                <Input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </Field>
              <Field label="Slots to" hint="Also the report's window">
                <Input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setTo(e.target.value)}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Checkbox
                checked={includeArchived}
                onChange={setIncludeArchived}
                label="Include archived items"
              />
              <button
                type="button"
                className="text-[12px] text-accent hover:underline"
                onClick={() => {
                  setFrom(todayISO());
                  setTo("");
                }}
              >
                From today
              </button>
              <button
                type="button"
                className="text-[12px] text-accent hover:underline"
                onClick={() => {
                  setFrom("");
                  setTo("");
                  setStatus("");
                  setContentType("");
                  setScope("all");
                  setTargetId("");
                  setIncludeArchived(true);
                }}
              >
                Clear filters
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
              3 · How to save it
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Format" hint={chosenFormat.hint}>
                <Select value={format} onChange={(e) => setFormat(e.target.value)}>
                  {FORMATS.map((f) => (
                    <option key={f.format} value={f.format}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="PDF layout"
                hint={
                  format !== "pdf"
                    ? "PDF only"
                    : detailed
                      ? "Every field, one card per item"
                      : "A compact grid — one row per item"
                }
                className={cn(format !== "pdf" && "opacity-45")}
              >
                <div className="pt-2">
                  <Checkbox
                    checked={detailed}
                    onChange={setDetailed}
                    label="Full detail"
                  />
                </div>
              </Field>
            </div>
          </div>
        </div>

        {/* --------------------------------------- what you are exporting */}
        <div className="flex flex-col gap-2 self-start rounded-md border border-border bg-surface-2 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
            You are exporting
          </p>

          {nothingPicked ? (
            <p className="text-[12px] text-[var(--danger)]">
              Nothing ticked yet — pick at least one thing above.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {DATASETS.filter((d) => datasets.includes(d.value)).map((d) => (
                <li key={d.value} className="flex items-baseline gap-2 text-[12px]">
                  <Check size={12} className="shrink-0 translate-y-0.5 text-accent" />
                  <span className="min-w-0 flex-1">{d.label}</span>
                  <span className="shrink-0 tabular-nums text-fg-muted">
                    {d.value === "report"
                      ? from || to
                        ? "window"
                        : "2 months"
                      : (counts[d.value] ?? "…")}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {wantsContent && (
            <>
              <div className="my-1 border-t border-border" />
              <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                Content filter
              </p>
              <p className="text-[12px] leading-relaxed text-fg-muted">
                {filterWords.join(" · ")}
              </p>
              <p className="text-[12px] font-medium">
                {needsTarget
                  ? "Pick which one first"
                  : `${plural(preview?.total ?? 0, "item")} match`}
              </p>
            </>
          )}

          <div className="my-1 border-t border-border" />
          <div className="flex items-start gap-2">
            <FileDown size={13} className="mt-0.5 shrink-0 text-fg-subtle" />
            <div className="min-w-0">
              <p className="text-[12px] font-medium">{chosenFormat.label}</p>
              <p className="break-all text-[11px] text-fg-subtle">{fileName}</p>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
