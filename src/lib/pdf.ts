import jsPDF from "jspdf";
import autoTable, { type RowInput } from "jspdf-autotable";

import type {
  Channel,
  Content,
  Phase,
  Playlist,
  ReportBundle,
  Series,
  Template,
  TitleIdea,
} from "./types";
import {
  PHASE_STATUS_META,
  STATUS_META,
  STATUS_ORDER,
  TYPE_META,
  formatDate,
  formatTime,
  pct,
  splitTags,
} from "./utils";

/** Everything a PDF may draw. Anything left undefined is simply not drawn. */
export interface PdfPayload {
  channel?: Channel | null;
  content?: Content[];
  phases?: Phase[];
  series?: Series[];
  playlists?: Playlist[];
  templates?: Template[];
  titles?: TitleIdea[];
  report?: ReportBundle | null;
  /** Long form draws a card per item; compact draws one row per item. */
  detailed?: boolean;
}

/**
 * jsPDF's built-in fonts are WinAnsi-encoded. A character outside that set —
 * an arrow, a curly quote pasted from somewhere — does not just drop out, it
 * garbles the whole run it sits in. Everything drawn goes through here first.
 */
const SUBSTITUTES: Record<string, string> = {
  "→": "to",
  "⇒": "to",
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  " ": " ",
};

function ascii(value: string): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    // A newline, or anything Latin-1 can carry, goes through untouched.
    if (code === 10 || (code >= 32 && code <= 255)) {
      out += ch;
    } else {
      out += SUBSTITUTES[ch] ?? "";
    }
  }
  return out;
}

/** Sanitise a whole table at once, cells and headers alike. */
function asciiRows(rows: RowInput[]): RowInput[] {
  return rows.map((row) =>
    Array.isArray(row) ? row.map((cell) => ascii(String(cell ?? ""))) : row,
  );
}

const NEWLINE = String.fromCharCode(10);

const INK = { r: 24, g: 26, b: 33 };
const MUTED = { r: 108, g: 115, b: 130 };
const LINE = { r: 226, g: 229, b: 236 };

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type Doc = jsPDF & { lastAutoTable?: { finalY: number } };

/** Usable width between the margins — the page may be portrait or landscape. */
function span(doc: Doc) {
  return doc.internal.pageSize.getWidth() - 80;
}

function cursor(doc: Doc, fallback: number) {
  return doc.lastAutoTable ? doc.lastAutoTable.finalY : fallback;
}

/** Keep drawing below the fold from running off the page. */
function room(doc: Doc, y: number, needed = 40) {
  const height = doc.internal.pageSize.getHeight();
  if (y + needed > height - 40) {
    doc.addPage();
    return 56;
  }
  return y;
}

function sectionTitle(doc: Doc, text: string, y: number, sub?: string) {
  const top = room(doc, y, 60);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(INK.r, INK.g, INK.b);
  doc.text(text, 40, top);
  if (sub) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
    doc.text(sub, 40, top + 13);
  }
  return top + (sub ? 24 : 12);
}

function table(
  doc: Doc,
  head: string[],
  body: RowInput[],
  startY: number,
  columnStyles?: Record<number, { cellWidth: number }>,
) {
  autoTable(doc, {
    head: [head.map(ascii)],
    body: asciiRows(body),
    startY,
    columnStyles,
    margin: { left: 40, right: 40 },
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 4,
      lineColor: [LINE.r, LINE.g, LINE.b],
      lineWidth: 0.5,
      textColor: [INK.r, INK.g, INK.b],
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [99, 102, 241],
      textColor: 255,
      fontStyle: "bold",
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: [247, 248, 251] },
  });
  return cursor(doc, startY) + 24;
}

/**
 * Give every column exactly the width its content needs, and when that will
 * not fit, take it out of the free-text columns only. autoTable's own
 * distribution sizes each column from the longest value anywhere in it, so a
 * single long description used to squeeze "Phase 01 - Launch" into two lines
 * on every row.
 */
function fitColumns(
  doc: Doc,
  head: string[],
  rows: RowInput[],
  /** Indices allowed to wrap — descriptions, tags, notes. */
  flexible: number[],
  fontSize = 8,
): Record<number, { cellWidth: number }> {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(fontSize);
  const pad = 9;
  // A column may never shrink below its own heading, or the heading wraps and
  // the table reads as "Descriptio / n".
  const floors = head.map((h) => doc.getTextWidth(ascii(h)) + pad);
  const natural = [...floors];

  doc.setFont("helvetica", "normal");
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    row.forEach((cell, i) => {
      const value = ascii(String(cell ?? ""));
      // A wrapped cell only ever needs its longest line, not the whole string.
      const longest = value
        .split(NEWLINE)
        .reduce((w, line) => Math.max(w, doc.getTextWidth(line)), 0);
      natural[i] = Math.max(natural[i] ?? 0, longest + pad);
    });
  }

  // Slightly less than the printable width: autoTable reserves a little for
  // its own borders, and a table that ends exactly on the margin looks cramped.
  const available = doc.internal.pageSize.getWidth() - 120;
  const cap = Math.max(90, available / 6);
  const floor = (i: number) => Math.max(38, floors[i] ?? 38);
  const widths = natural.map((w, i) =>
    flexible.includes(i) ? Math.max(floor(i), Math.min(w, cap)) : w,
  );

  let over = widths.reduce((a, b) => a + b, 0) - available;
  if (over > 0) {
    // Shrink the free text first, then everything, never below the heading.
    for (const group of [flexible, head.map((_, i) => i)]) {
      const room = group.reduce((a, i) => a + Math.max(0, widths[i] - floor(i)), 0);
      if (room <= 0) continue;
      const take = Math.min(over, room);
      for (const i of group) {
        const share = (Math.max(0, widths[i] - floor(i)) / room) * take;
        widths[i] -= share;
      }
      over -= take;
      if (over <= 0) break;
    }
  }

  return Object.fromEntries(
    widths.map((w, i) => [i, { cellWidth: Math.round(w) }]),
  );
}

/** A coloured pill — how a status reads everywhere else in the app. */
function pill(doc: Doc, text: string, hex: string, x: number, y: number) {
  const [r, g, b] = hexToRgb(hex);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  const w = doc.getTextWidth(text) + 12;
  doc.setFillColor(r, g, b);
  doc.roundedRect(x, y - 7.5, w, 12, 6, 6, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(text, x + 6, y + 1);
  doc.setTextColor(INK.r, INK.g, INK.b);
  return w;
}

function bar(doc: Doc, x: number, y: number, width: number, value: number, hex: string) {
  const [r, g, b] = hexToRgb(hex);
  doc.setFillColor(LINE.r, LINE.g, LINE.b);
  doc.roundedRect(x, y, width, 5, 2.5, 2.5, "F");
  const filled = Math.max(0, Math.min(100, value)) / 100;
  if (filled > 0) {
    doc.setFillColor(r, g, b);
    doc.roundedRect(x, y, width * filled, 5, 2.5, 2.5, "F");
  }
}

function header(doc: Doc, payload: PdfPayload) {
  const [r, g, b] = hexToRgb(payload.channel?.color ?? "#6366f1");
  doc.setFillColor(r, g, b);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 6, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(INK.r, INK.g, INK.b);
  doc.text(payload.channel?.name ?? "ClipFlow", 40, 54);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
  doc.text(
    `ClipFlow export · ${new Date().toLocaleString()}`,
    40,
    70,
  );
  if (payload.channel?.description) {
    doc.text(doc.splitTextToSize(payload.channel.description, span(doc)), 40, 84);
    return 104;
  }
  return 92;
}

/** Page numbers go on last, once the page count is known. */
function footers(doc: Doc) {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
    doc.text("ClipFlow", 40, height - 24);
    doc.text(`${i} / ${pages}`, width - 40, height - 24, { align: "right" });
  }
}

const CONTENT_HEAD = [
  "No.",
  "Type",
  "Title",
  "Description",
  "Tags",
  "Notes",
  "Phase",
  "Series",
  "Playlist",
  "Slot",
  "Status",
];

function contentRows(items: Content[]): RowInput[] {
  return items.map((c) => [
    `${TYPE_META[c.contentType].short}${c.contentNumber}`,
    TYPE_META[c.contentType].label,
    c.title || "Untitled",
    c.description,
    c.tags,
    c.notes,
    c.phaseName ?? "-",
    c.seriesName ?? "-",
    c.playlistTitle ?? "-",
    c.plannedDate ? `${formatDate(c.plannedDate)} ${formatTime(c.plannedTime)}` : "-",
    STATUS_META[c.status].label,
  ]);
}

/** One framed card per item: every field the item has, nothing summarised. */
function contentCards(doc: Doc, items: Content[], startY: number) {
  const w = span(doc);
  const inner = w - 24;
  let y = startY;

  for (const item of items) {
    const tags = splitTags(item.tags);
    const meta = [
      `${TYPE_META[item.contentType].short}${item.contentNumber}`,
      TYPE_META[item.contentType].label,
      item.plannedDate
        ? `${formatDate(item.plannedDate)} · ${formatTime(item.plannedTime)}`
        : "No slot",
      `Phase: ${item.phaseName ?? "none"}`,
      `Series: ${item.seriesLabel ?? item.seriesName ?? "none"}`,
      `Playlist: ${item.playlistTitle ?? "none"}`,
      item.uploadedAt ? `Uploaded ${formatDate(item.uploadedAt)}` : null,
      item.archived ? "Archived" : null,
    ]
      .filter(Boolean)
      .join("  ·  ");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const metaLines: string[] = doc.splitTextToSize(meta, inner);
    const descLines = item.description.trim()
      ? doc.splitTextToSize(item.description.trim(), inner)
      : [];
    const noteLines = item.notes.trim()
      ? doc.splitTextToSize(item.notes.trim(), inner)
      : [];
    const tagLines = tags.length
      ? doc.splitTextToSize(`Tags: ${tags.join(", ")}`, inner)
      : [];

    const height =
      26 +
      metaLines.length * 10 +
      (descLines.length ? descLines.length * 10 + 12 : 0) +
      (tagLines.length ? tagLines.length * 10 + 6 : 0) +
      (noteLines.length ? noteLines.length * 10 + 12 : 0);
    y = room(doc, y, height + 10);

    const [r, g, b] = hexToRgb(STATUS_META[item.status].color);
    doc.setDrawColor(LINE.r, LINE.g, LINE.b);
    doc.setFillColor(252, 252, 254);
    doc.roundedRect(40, y, w, height, 4, 4, "FD");
    doc.setFillColor(r, g, b);
    doc.rect(40, y, 3, height, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(INK.r, INK.g, INK.b);
    doc.text(doc.splitTextToSize(item.title || "Untitled", inner - 110)[0], 52, y + 18);
    pill(
      doc,
      STATUS_META[item.status].label,
      STATUS_META[item.status].color,
      40 + w - 90,
      y + 15,
    );

    // Everything the item belongs to. Wrapped, because jsPDF's text() does not
    // wrap on its own — an unbroken line here ran off the card and off the page.
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
    doc.text(metaLines, 52, y + 32);

    let line = y + 34 + metaLines.length * 10;
    const block = (label: string, lines: string[]) => {
      if (!lines.length) return;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
      doc.text(label.toUpperCase(), 52, line);
      line += 9;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(INK.r, INK.g, INK.b);
      doc.text(lines, 52, line);
      line += lines.length * 10 + 3;
    };

    block("Description", descLines);
    if (tagLines.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
      doc.text(tagLines, 52, line);
      line += tagLines.length * 10 + 6;
    }
    block("Notes", noteLines);

    y += height + 10;
  }
  return y + 8;
}

/**
 * Build the PDF. Everything is drawn from the same data the screens use, so a
 * printed plan says exactly what the app says.
 */
export function buildPdf(payload: PdfPayload): Uint8Array {
  // A grid of every field needs the width; a column of cards reads better
  // upright. The layout chooses the paper rather than the other way round.
  const doc = new jsPDF({
    unit: "pt",
    format: "a4",
    orientation: payload.detailed ? "portrait" : "landscape",
  }) as Doc;

  // Wrap text() once rather than sanitising at two dozen call sites: nothing
  // can then reach the page without passing the encoding check.
  const draw = doc.text.bind(doc);
  doc.text = ((text: string | string[], x: number, y: number, options?: unknown) =>
    draw(
      Array.isArray(text) ? text.map(ascii) : ascii(String(text)),
      x,
      y,
      options as never,
    )) as typeof doc.text;

  let y = header(doc, payload);

  if (payload.report) {
    const r = payload.report;
    y = sectionTitle(doc, "Report", y + 8, `${formatDate(r.from)} to ${formatDate(r.to)}`);

    // Four tiles across, drawn rather than tabulated so they read as figures.
    const tiles: [string, string, string][] = [
      ["Total content", String(r.totalContent), "#6366f1"],
      ["Completed", String(r.totalDone), "#16a34a"],
      ["Remaining", String(r.totalRemaining), "#d97706"],
      ["Overdue", String(r.overdue), "#ef4444"],
    ];
    y = room(doc, y, 70);
    tiles.forEach(([label, value, hex], i) => {
      const x = 40 + i * 130;
      const [tr, tg, tb] = hexToRgb(hex);
      doc.setDrawColor(LINE.r, LINE.g, LINE.b);
      doc.setFillColor(250, 250, 252);
      doc.roundedRect(x, y, 120, 52, 4, 4, "FD");
      doc.setFillColor(tr, tg, tb);
      doc.rect(x, y, 120, 3, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
      doc.text(label.toUpperCase(), x + 10, y + 20);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      doc.setTextColor(tr, tg, tb);
      doc.text(value, x + 10, y + 42);
    });
    y += 72;

    y = table(
      doc,
      ["Breakdown", "Items", "Share"],
      [
        ...r.statusCounts.map((s) => [
          STATUS_META[s.status].label,
          String(s.count),
          `${pct(s.count, r.totalContent)}%`,
        ]),
        ...r.typeProgress.map((t) => [
          `${t.contentType === "video" ? "Videos" : "Shorts"} uploaded`,
          `${t.done} / ${t.planned}`,
          `${pct(t.done, t.planned)}%`,
        ]),
        ["Archived", String(r.archived), `${pct(r.archived, r.totalContent)}%`],
      ],
      y,
    );
  }

  if (payload.phases?.length) {
    y = sectionTitle(doc, "Phases", y, `${payload.phases.length} in this channel`);
    const w = span(doc);
    for (const p of payload.phases) {
      const slots = p.slots.length
        ? p.slots
            .map(
              (s) =>
                `${formatTime(s.slotTime)} ${s.contentType === "video" ? "V" : "S"}`,
            )
            .join(", ")
        : `${p.shortsPerDay} short(s), ${p.videosPerDay} video(s) per day`;
      const exceptions = p.overrides.length
        ? p.overrides.map((o) => formatDate(o.day)).join(", ")
        : "";

      const descLines = p.description.trim()
        ? doc.splitTextToSize(p.description.trim(), w - 24)
        : [];
      const noteLines = p.notes.trim()
        ? doc.splitTextToSize(`Notes: ${p.notes.trim()}`, w - 24)
        : [];
      const slotLines = doc.splitTextToSize(`Upload times: ${slots}`, w - 24);
      const excLines = exceptions
        ? doc.splitTextToSize(`Exception days: ${exceptions}`, w - 24)
        : [];

      const extra =
        (descLines.length + noteLines.length + slotLines.length + excLines.length) * 10;
      const height = 46 + (extra ? extra + 6 : 0);
      y = room(doc, y, height + 8);

      doc.setDrawColor(LINE.r, LINE.g, LINE.b);
      doc.setFillColor(252, 252, 254);
      doc.roundedRect(40, y, w, height, 4, 4, "FD");
      const [r, g, b] = hexToRgb(p.color);
      doc.setFillColor(r, g, b);
      doc.rect(40, y, 3, height, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(INK.r, INK.g, INK.b);
      doc.text(p.name, 52, y + 16);
      pill(
        doc,
        PHASE_STATUS_META[p.status].label,
        PHASE_STATUS_META[p.status].color,
        40 + w - 85,
        y + 13,
      );

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
      doc.text(
        `${formatDate(p.startDate)} to ${formatDate(p.endDate)} · ${p.durationDays} days · ` +
          `${p.plannedTotal} planned · ${p.contentTotal} created · ${p.contentDone} uploaded`,
        52,
        y + 29,
      );
      bar(doc, 52, y + 34, w - 150, p.progressPercent, p.color);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(INK.r, INK.g, INK.b);
      doc.text(`${Math.round(p.progressPercent)}%`, 40 + w - 100, y + 39);

      let line = y + 52;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      if (descLines.length) {
        doc.setTextColor(INK.r, INK.g, INK.b);
        doc.text(descLines, 52, line);
        line += descLines.length * 10;
      }
      doc.setTextColor(MUTED.r, MUTED.g, MUTED.b);
      for (const lines of [slotLines, excLines, noteLines]) {
        if (!lines.length) continue;
        doc.text(lines, 52, line);
        line += lines.length * 10;
      }

      y += height + 8;
    }
    y += 6;
  }

  if (payload.series?.length) {
    y = sectionTitle(doc, "Series", y, `${payload.series.length} in this channel`);
    y = table(
      doc,
      ["Series", "Description", "Items", "Uploaded", "Progress", "Next", "Titles free"],
      payload.series.map((s) => [
        s.name,
        s.description,
        String(s.contentCount),
        String(s.uploadedCount),
        `${pct(s.uploadedCount, s.contentCount)}%`,
        `#${String(s.nextNumber).padStart(3, "0")}`,
        `${s.ideasUnused} / ${s.ideasTotal}`,
      ]),
      y,
    );
  }

  if (payload.playlists?.length) {
    y = sectionTitle(doc, "Playlists", y, `${payload.playlists.length} in this channel`);
    y = table(
      doc,
      ["Playlist", "Description", "Notes", "Items", "Uploaded", "Progress"],
      payload.playlists.map((p) => [
        p.title,
        p.description,
        p.notes,
        String(p.contentCount),
        String(p.uploadedCount),
        `${pct(p.uploadedCount, p.contentCount)}%`,
      ]),
      y,
    );
  }

  if (payload.content?.length) {
    y = sectionTitle(
      doc,
      "Content",
      y,
      `${payload.content.length} item${payload.content.length === 1 ? "" : "s"}`,
    );
    y = payload.detailed
      ? contentCards(doc, payload.content, y)
      : table(
          doc,
          CONTENT_HEAD,
          contentRows(payload.content),
          y,
          fitColumns(doc, CONTENT_HEAD, contentRows(payload.content), [3, 4, 5]),
        );

    // A count per status, so the tail of the section says where things stand.
    y = room(doc, y, 30);
    let x = 40;
    for (const status of STATUS_ORDER) {
      const n = payload.content.filter((c) => c.status === status).length;
      if (n === 0) continue;
      x += pill(doc, `${STATUS_META[status].label} ${n}`, STATUS_META[status].color, x, y) + 6;
    }
    y += 24;
  }

  if (payload.templates?.length) {
    y = sectionTitle(doc, "Templates", y, `${payload.templates.length} saved`);
    y = table(
      doc,
      ["Name", "Kind", "Body"],
      payload.templates.map((t) => [t.name, t.kind, t.body]),
      y,
    );
  }

  if (payload.titles?.length) {
    y = sectionTitle(doc, "Title bank", y, `${payload.titles.length} titles`);
    y = table(
      doc,
      ["Title", "Used"],
      payload.titles.map((t) => [t.body, t.usedAt ? "Used" : "Free"]),
      y,
    );
  }

  footers(doc);
  return new Uint8Array(doc.output("arraybuffer"));
}
