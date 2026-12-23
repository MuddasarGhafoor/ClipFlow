import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { ContentStatus } from "../lib/types";
import { STATUS_META, STATUS_ORDER, cn } from "../lib/utils";

/**
 * A status picker that shows its colours. A native `<select>` cannot carry a
 * swatch, and the colour is how a status is recognised everywhere else in the
 * app — the dropdown should read the same way as the rows it filters.
 */
export function StatusSelect({
  value,
  onChange,
  allLabel = "All statuses",
  className,
}: {
  /** "" is the "no filter" choice. */
  value: ContentStatus | "";
  onChange: (value: ContentStatus | "") => void;
  allLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const options: { value: ContentStatus | ""; label: string; color?: string }[] = [
    { value: "", label: allLabel },
    ...STATUS_ORDER.map((s) => ({
      value: s as ContentStatus | "",
      label: STATUS_META[s].label,
      color: STATUS_META[s].color,
    })),
  ];
  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={ref} className={cn("relative shrink-0", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-md border border-border bg-surface px-2.5",
          "text-[13px] text-fg transition-colors hover:border-border-strong",
          open && "border-accent",
        )}
      >
        <span
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            !current.color && "border border-border-strong",
          )}
          style={current.color ? { background: current.color } : undefined}
        />
        <span className="min-w-0 flex-1 truncate text-left">{current.label}</span>
        <ChevronDown size={13} className="shrink-0 text-fg-subtle" />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-9 z-40 w-full overflow-hidden rounded-md border border-border bg-elevated py-1 shadow-lg"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value || "all"}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                  active ? "bg-surface-2 text-fg" : "text-fg-muted hover:bg-surface-2",
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    !opt.color && "border border-border-strong",
                  )}
                  style={opt.color ? { background: opt.color } : undefined}
                />
                <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                {active && <Check size={13} className="shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
