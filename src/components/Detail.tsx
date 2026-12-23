import { Copy } from "lucide-react";
import type { ReactNode } from "react";

import { useApp } from "../lib/app-context";
import { cn } from "../lib/utils";
import { Button } from "./ui";

/**
 * The read-only building blocks every "view" dialog is made of. Each piece
 * carries its own copy button, so anything can be lifted out on its own
 * rather than only as one lump of text.
 */

/** A one-line label/value pair. */
export function DetailRow({
  label,
  value,
  copyValue,
  color,
  copyable = true,
  className,
}: {
  label: string;
  value: ReactNode;
  /** What the copy button puts on the clipboard — defaults to `value`. */
  copyValue?: string;
  /** A swatch shown before the value, for coloured entities. */
  color?: string;
  /** Off for rows nobody would paste anywhere — a colour, a count. */
  copyable?: boolean;
  className?: string;
}) {
  const { copy } = useApp();
  const text = copyValue ?? (typeof value === "string" ? value : "");
  const empty = text.trim() === "" && typeof value === "string";

  return (
    <div
      className={cn(
        "group flex items-center gap-3 border-b border-border px-3 py-2 last:border-0",
        className,
      )}
    >
      <span className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
        {label}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
        {color && (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: color }}
          />
        )}
        {empty ? <span className="text-fg-subtle">—</span> : value}
      </span>
      {copyable && text.trim() !== "" && (
        <Button
          size="icon"
          variant="ghost"
          title={`Copy ${label.toLowerCase()}`}
          className="shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
          onClick={() => copy(text, `${label} copied`)}
        >
          <Copy size={13} />
        </Button>
      )}
    </div>
  );
}

/** A block of free text — description, notes — kept whitespace-faithful. */
export function DetailBlock({
  label,
  value,
  placeholder = "Nothing yet.",
}: {
  label: string;
  value: string;
  placeholder?: string;
}) {
  const { copy } = useApp();
  return (
    <div className="rounded-md border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
          {label}
        </span>
        <div className="flex-1" />
        {value.trim() !== "" && (
          <Button
            size="icon"
            variant="ghost"
            title={`Copy ${label.toLowerCase()}`}
            onClick={() => copy(value, `${label} copied`)}
          >
            <Copy size={13} />
          </Button>
        )}
      </div>
      <p className="whitespace-pre-wrap px-3 py-2 text-[13px] leading-relaxed">
        {value.trim() === "" ? (
          <span className="text-fg-subtle">{placeholder}</span>
        ) : (
          value
        )}
      </p>
    </div>
  );
}

/** Tags as chips, each one copyable on its own, plus the whole set. */
export function DetailTags({ tags }: { tags: string[] }) {
  const { copy } = useApp();
  return (
    <div className="rounded-md border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
          Tags
        </span>
        <span className="text-[11px] text-fg-subtle">{tags.length}</span>
        <div className="flex-1" />
        {tags.length > 0 && (
          <Button
            size="icon"
            variant="ghost"
            title="Copy every tag"
            onClick={() => copy(tags.join(", "), "Tags copied")}
          >
            <Copy size={13} />
          </Button>
        )}
      </div>
      <div className="px-3 py-2">
        {tags.length === 0 ? (
          <p className="text-[13px] text-fg-subtle">None.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                title="Copy this tag"
                onClick={() => copy(t, "Tag copied")}
                className="rounded-full border border-border px-2 py-0.5 text-[12px] text-fg-muted hover:border-accent hover:text-fg"
              >
                {t}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** A framed group of `DetailRow`s. */
export function DetailCard({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-border">{children}</div>;
}
