import { Check, ChevronDown, Search } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "../lib/utils";

// ------------------------------------------------------------ popover

/** Open panels, the innermost last: a date picker can sit inside a menu. */
const stack: RefObject<HTMLDivElement | null>[] = [];

/**
 * A panel hanging off a button. It lives at the end of the page, so neither a
 * scrolling list nor a dialog can cut it off, and it opens upwards when there
 * is no room below.
 */
export function Popover({
  anchor,
  open,
  onClose,
  minWidth,
  align = "left",
  className,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** Defaults to the width of the button it hangs off. */
  minWidth?: number;
  align?: "left" | "right";
  className?: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; width: number } | null>(
    null,
  );
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    if (!open) {
      setPlace(null);
      return;
    }
    const move = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const width = Math.max(minWidth ?? 0, a.width);
      const w = Math.max(width, p.offsetWidth);
      const h = p.offsetHeight;
      const below = window.innerHeight - a.bottom - 8;
      const top = h <= below || a.top < below ? a.bottom + 4 : a.top - h - 4;
      const left = align === "right" ? a.right - w : a.left;
      const next = {
        left: Math.max(8, Math.min(left, window.innerWidth - w - 8)),
        top: Math.max(8, Math.min(top, window.innerHeight - h - 8)),
        width,
      };
      setPlace((old) =>
        old && old.left === next.left && old.top === next.top && old.width === next.width
          ? old
          : next,
      );
    };
    move();
    const watcher = new ResizeObserver(move);
    if (panel.current) watcher.observe(panel.current);
    window.addEventListener("resize", move);
    window.addEventListener("scroll", move, true);
    return () => {
      watcher.disconnect();
      window.removeEventListener("resize", move);
      window.removeEventListener("scroll", move, true);
    };
  }, [open, anchor, minWidth, align]);

  useEffect(() => {
    if (!open) return;
    stack.push(panel);
    const onDown = (e: MouseEvent) => {
      const at = e.target as Node;
      const inside = stack.slice(stack.indexOf(panel)).some((p) => p.current?.contains(at));
      if (!inside && !anchor.current?.contains(at)) close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || stack[stack.length - 1] !== panel) return;
      // Escape closes this panel, not the dialog underneath it.
      e.stopPropagation();
      close.current();
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      stack.splice(stack.indexOf(panel), 1);
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, anchor]);

  if (!open) return null;
  return createPortal(
    <div
      ref={panel}
      // Clicks travel up the React tree, and the button may sit in a clickable row.
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "fixed z-[60] overflow-hidden rounded-md border border-border bg-elevated shadow-lg",
        className,
      )}
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        minWidth: place?.width ?? minWidth,
        // Not visibility, which would keep the search box from taking focus.
        opacity: place ? 1 : 0,
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------ choices

/** Rows that belong to a parent, with a "none" choice on top. */
export function withNone(
  none: string,
  rows: { value: number; label: string }[],
): Option<number | null>[] {
  return [{ value: null, label: none }, ...rows];
}

export interface Option<T> {
  value: T;
  label: string;
  /** A dot in front of the label, the way a status is shown everywhere. */
  color?: string;
}

function Dot({ color }: { color?: string }) {
  return (
    <span
      className={cn("h-2 w-2 shrink-0 rounded-full", !color && "border border-border-strong")}
      style={color ? { background: color } : undefined}
    />
  );
}

function Choices<T extends string | number | null>({
  options,
  value,
  onPick,
}: {
  options: Option<T>[];
  value: T | undefined;
  onPick: (value: T) => void;
}) {
  const searchable = options.length > 8;
  const dots = options.some((o) => o.color);
  const [term, setTerm] = useState("");
  const [at, setAt] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)));
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    const t = term.trim().toLowerCase();
    return t ? options.filter((o) => o.label.toLowerCase().includes(t)) : options;
  }, [options, term]);

  // Focus moves in while the list is open and back to where it was after.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const target = box.current?.querySelector("input") ?? box.current;
    target?.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && shown.length) {
      e.preventDefault();
      setAt((i) => (i + step + shown.length) % shown.length);
    } else if (e.key === "Enter" || (e.key === " " && !searchable)) {
      e.preventDefault();
      if (shown[at]) onPick(shown[at].value);
    } else if (e.key === "Tab") {
      e.preventDefault();
    }
  };

  return (
    <div ref={box} tabIndex={-1} onKeyDown={onKeyDown} className="outline-none">
      {searchable && (
        <div className="flex h-9 items-center gap-1.5 border-b border-border px-2.5">
          <Search size={13} className="shrink-0 text-fg-subtle" />
          <input
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setAt(0);
            }}
            placeholder="Search"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-subtle"
          />
        </div>
      )}
      <div ref={list} role="listbox" className="max-h-64 overflow-y-auto py-1">
        {shown.map((opt, i) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="option"
              aria-selected={active}
              tabIndex={-1}
              onMouseMove={() => setAt(i)}
              onClick={() => onPick(opt.value)}
              className={cn(
                "flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[13px]",
                i === at && "bg-surface-2",
                active || i === at ? "text-fg" : "text-fg-muted",
              )}
            >
              {dots && <Dot color={opt.color} />}
              <span className="min-w-0 max-w-72 flex-1 truncate">{opt.label}</span>
              {active && <Check size={13} className="shrink-0 text-accent" />}
            </button>
          );
        })}
        {shown.length === 0 && (
          <p className="px-2.5 py-1.5 text-[13px] text-fg-subtle">Nothing matches</p>
        )}
      </div>
    </div>
  );
}

// ----------------------------------------------------------- dropdown

/** The app's own dropdown, in place of the system one. */
export function Dropdown<T extends string | number | null>({
  value,
  onChange,
  options,
  placeholder = "Choose",
  size = "md",
  disabled,
  className,
  trigger,
  triggerClassName,
  title,
}: {
  value: T | undefined;
  onChange: (value: T) => void;
  options: Option<T>[];
  placeholder?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  className?: string;
  /** Replaces the usual box, for a dropdown that sits inside a table or badge. */
  trigger?: ReactNode;
  triggerClassName?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value);
  const dots = options.some((o) => o.color);

  return (
    <div className={cn("min-w-0", className)}>
      <button
        ref={button}
        type="button"
        title={title}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={
          trigger
            ? triggerClassName
            : cn(
                "flex w-full items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-[13px]",
                "transition-colors hover:border-border-strong focus:outline-none focus-visible:border-accent",
                "disabled:pointer-events-none disabled:opacity-50",
                size === "sm" ? "h-8" : "h-9",
                open && "border-accent",
                triggerClassName,
              )
        }
      >
        {trigger ?? (
          <>
            {dots && <Dot color={current?.color} />}
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-left",
                current ? "text-fg" : "text-fg-subtle",
              )}
            >
              {current?.label ?? placeholder}
            </span>
            <ChevronDown size={13} className="shrink-0 text-fg-subtle" />
          </>
        )}
      </button>
      <Popover
        anchor={button}
        open={open}
        onClose={() => setOpen(false)}
        minWidth={trigger ? 150 : undefined}
      >
        <Choices
          options={options}
          value={value}
          onPick={(v) => {
            setOpen(false);
            if (v !== value) onChange(v);
          }}
        />
      </Popover>
    </div>
  );
}
