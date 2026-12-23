import type jsPDF from "jspdf";

/**
 * jsPDF's built-in fonts only know Latin-1. Emoji, Urdu, Hindi and the rest
 * are drawn by the browser onto a small canvas, with the fonts of the computer
 * and proper letter joining, and placed in the line as a picture. Everything
 * else stays real text.
 */

const SUBSTITUTES: Record<string, string> = {
  "\u2192": "to",
  "\u21d2": "to",
  "\u2018": "'",
  "\u2019": "'",
  "\u201a": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u201e": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2026": "...",
  "\u202f": " ",
  "\t": " ",
};

const LATIN = /^[\n\u0020-\u007e\u00a0-\u00ff]*$/;
/** Scripts written right to left: the line has to be laid out as a whole. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** Control characters, and marks that mean nothing on their own. */
const INVISIBLE = /^[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff]*$/;

const FONTS = 'Arial, "Segoe UI", "Segoe UI Emoji", "Segoe UI Symbol", sans-serif';
/** Canvas pixels per point: sharp in print without making the file huge. */
const SCALE = 3;

/** A line reads in the direction of its first letter. */
function isRtl(line: string): boolean {
  const letter = line.match(/\p{L}/u);
  return letter !== null && RTL.test(letter[0]);
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

/** Swap typographic characters for plain ones and drop what cannot be seen. */
export function cleanText(value: string): string {
  const text = value.normalize("NFC");
  if (LATIN.test(text)) return text;
  let out = "";
  for (const g of graphemes(text)) {
    if (SUBSTITUTES[g] !== undefined) out += SUBSTITUTES[g];
    else if (g === "\r\n") out += "\n";
    else if (!INVISIBLE.test(g)) out += g;
  }
  return out;
}

interface Run {
  text: string;
  latin: boolean;
}

/** Cut a line into parts the font can write and parts that need a picture. */
function runsOf(line: string): Run[] {
  if (LATIN.test(line)) return [{ text: line, latin: true }];
  if (RTL.test(line)) return [{ text: line, latin: false }];
  const runs: Run[] = [];
  for (const g of graphemes(line)) {
    const latin = LATIN.test(g);
    const last = runs[runs.length - 1];
    if (last && last.latin === latin) last.text += g;
    else runs.push({ text: g, latin });
  }
  return runs;
}

type Lines = string | string[];

/** Teach one document to measure, wrap and draw any character. */
export function drawAnyText(doc: jsPDF): void {
  const text = doc.text.bind(doc);
  const textWidth = doc.getTextWidth.bind(doc);
  const unitWidth = doc.getStringUnitWidth.bind(doc);
  const split = doc.splitTextToSize.bind(doc);

  const context = () => document.createElement("canvas").getContext("2d")!;
  const ruler = context();
  const fontAt = (size: number) =>
    `${doc.getFont().fontStyle.includes("bold") ? "bold " : ""}${size}px ${FONTS}`;

  const pictureWidth = (value: string, size: number) => {
    // Measured large and scaled down, because small sizes round.
    ruler.font = fontAt(100);
    return (ruler.measureText(value).width * size) / 100;
  };
  const widthOf = (line: string, size: number) =>
    runsOf(line).reduce(
      (w, run) => w + (run.latin ? unitWidth(run.text) * size : pictureWidth(run.text, size)),
      0,
    );

  const drawPicture = (value: string, x: number, y: number, size: number) => {
    const width = pictureWidth(value, size);
    if (width <= 0) return;
    const font = fontAt(size * SCALE);
    const color = doc.getTextColor();
    ruler.font = font;
    const box = ruler.measureText(value);
    // A little air on every side: joined scripts reach past their own width.
    const pad = Math.ceil(size * SCALE * 0.25);
    const up = Math.ceil(box.actualBoundingBoxAscent) + pad;
    const down = Math.ceil(box.actualBoundingBoxDescent) + pad;
    const ctx = context();
    ctx.canvas.width = Math.ceil(width * SCALE) + pad * 2;
    ctx.canvas.height = up + down;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.direction = isRtl(value) ? "rtl" : "ltr";
    ctx.textAlign = "left";
    ctx.fillText(value, pad, up);
    doc.addImage(
      ctx.canvas,
      "PNG",
      x - pad / SCALE,
      y - up / SCALE,
      ctx.canvas.width / SCALE,
      ctx.canvas.height / SCALE,
      // The same emoji in the same size is stored once.
      `${font}|${color}|${value}`,
      "FAST",
    );
  };

  const wrap = (paragraph: string, max: number, size: number): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(" ")) {
      const joined = line ? `${line} ${word}` : word;
      if (widthOf(joined, size) <= max) {
        line = joined;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      if (widthOf(word, size) <= max) continue;
      // One unbroken word, wider than the space: cut it where it fits.
      line = "";
      for (const g of graphemes(word)) {
        if (line && widthOf(line + g, size) > max) {
          lines.push(line);
          line = "";
        }
        line += g;
      }
    }
    lines.push(line);
    return lines;
  };

  doc.getTextWidth = (value: string) => {
    const line = cleanText(String(value));
    return LATIN.test(line) ? textWidth(line) : widthOf(line, doc.getFontSize());
  };

  doc.getStringUnitWidth = ((value: string, options?: never) => {
    const line = cleanText(String(value));
    return LATIN.test(line) ? unitWidth(line, options) : widthOf(line, 1);
  }) as typeof doc.getStringUnitWidth;

  doc.splitTextToSize = ((value: Lines, max: number, options?: { fontSize?: number }) => {
    const size = options?.fontSize ?? doc.getFontSize();
    const paragraphs = (Array.isArray(value) ? value : [value]).flatMap((v) =>
      cleanText(String(v)).split("\n"),
    );
    return paragraphs.flatMap((p) =>
      LATIN.test(p) ? (split(p, max, options) as string[]) : wrap(p, max, size),
    );
  }) as typeof doc.splitTextToSize;

  doc.text = ((value: Lines, x: number, y: number, options?: { align?: string }) => {
    const lines = Array.isArray(value)
      ? value.map((v) => cleanText(String(v)))
      : cleanText(String(value));
    const list = Array.isArray(lines) ? lines : lines.split("\n");
    if (list.every((line) => LATIN.test(line))) return text(lines, x, y, options as never);

    const size = doc.getFontSize();
    list.forEach((line, i) => {
      const width = widthOf(line, size);
      let left = x;
      if (options?.align === "right") left -= width;
      if (options?.align === "center") left -= width / 2;
      const base = y + i * size * doc.getLineHeightFactor();
      for (const run of runsOf(line)) {
        if (run.latin) {
          text(run.text, left, base);
          left += unitWidth(run.text) * size;
        } else {
          drawPicture(run.text, left, base, size);
          left += pictureWidth(run.text, size);
        }
      }
    });
    return doc;
  }) as typeof doc.text;
}
