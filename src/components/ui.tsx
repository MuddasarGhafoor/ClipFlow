import { Check, X } from "lucide-react";
import {
  forwardRef,
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

import { cn } from "../lib/utils";

// ------------------------------------------------------------- button

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
type Size = "sm" | "md" | "icon";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-fg hover:brightness-110 active:brightness-95 shadow-sm",
  secondary:
    "bg-surface-2 text-fg border border-border hover:border-border-strong hover:bg-elevated",
  outline:
    "bg-transparent text-fg border border-border hover:bg-surface-2",
  ghost: "bg-transparent text-fg-muted hover:bg-surface-2 hover:text-fg",
  danger: "bg-[var(--danger)] text-white hover:brightness-110",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 px-2.5 text-[13px] gap-1.5",
  md: "h-9 px-3.5 text-[13px] gap-2",
  icon: "h-8 w-8 justify-center",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center rounded-md font-medium transition-[background,border,filter] duration-100",
        "disabled:opacity-45 disabled:pointer-events-none select-none whitespace-nowrap",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";

// -------------------------------------------------------------- inputs

const fieldStyles =
  "w-full rounded-md border border-border bg-surface px-2.5 py-1.5 text-[13px] text-fg " +
  "placeholder:text-fg-subtle transition-colors hover:border-border-strong " +
  "focus:border-accent focus:outline-none disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(fieldStyles, "h-9", className)} {...props} />
  ),
);
Input.displayName = "Input";

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(fieldStyles, "resize-y leading-relaxed", className)}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const Select = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(fieldStyles, "h-9 cursor-pointer appearance-none pr-7", className)}
    style={{
      backgroundImage:
        "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b91a1' stroke-width='2'><path d='M6 9l6 6 6-6'/></svg>\")",
      backgroundRepeat: "no-repeat",
      backgroundPosition: "right 6px center",
      backgroundSize: "14px",
    }}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  // Deliberately a <div>, not a <label>: <button> is a labelable element, so a
  // wrapping label re-fires the first button inside it on every click — which
  // silently broke colour pickers and double-toggled native date pickers.
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <span className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
          {label}
        </span>
      )}
      {children}
      {error ? (
        <span className="text-[11px] text-[var(--danger)]">{error}</span>
      ) : hint ? (
        <span className="text-[11px] text-fg-subtle">{hint}</span>
      ) : null}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2", className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer rounded border-border accent-[var(--accent)]"
      />
      {label && <span className="text-[13px] text-fg">{label}</span>}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full transition-colors",
        checked ? "bg-accent" : "bg-border-strong",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left]",
          checked ? "left-4.5" : "left-0.5",
        )}
      />
    </button>
  );
}

/**
 * Colour swatches with an unmistakable selected state — a ring plus a tick.
 * A ring alone reads as a hover effect on small circles, so the tick is what
 * actually answers "which one is on?".
 */
export function ColorPicker({
  value,
  onChange,
  colors,
  className,
}: {
  /** Either the colour's name or its hex — both are recognised as selected. */
  value: string;
  onChange: (name: string, hex: string) => void;
  /** name → hex. */
  colors: Record<string, string>;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {Object.entries(colors).map(([name, hex]) => {
        const selected = value === name || value === hex;
        return (
          <button
            key={name}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={selected}
            onClick={() => onChange(name, hex)}
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full transition-transform",
              "outline-none hover:scale-110",
              selected && "scale-100",
            )}
            style={{
              background: hex,
              boxShadow: selected
                ? `0 0 0 2px var(--surface), 0 0 0 4px ${hex}`
                : `0 0 0 1px ${hex}55`,
            }}
          >
            {selected && <Check size={13} strokeWidth={3} className="text-white drop-shadow" />}
          </button>
        );
      })}
    </div>
  );
}

/** A row of mutually exclusive choices where the active one is filled in. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  fullWidth,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  /** Stretch to the container and split the width evenly between options. */
  fullWidth?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "items-center gap-0.5 rounded-md border border-border bg-surface-2 p-0.5",
        fullWidth ? "flex w-full" : "inline-flex",
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            title={opt.title}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "flex h-7 items-center gap-1 rounded text-[12px] font-medium transition-colors",
              fullWidth ? "flex-1 justify-center px-2" : "px-2.5",
              active
                ? "bg-accent text-accent-fg shadow-sm"
                : "text-fg-muted hover:text-fg",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// --------------------------------------------------------------- cards

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-surface",
        "shadow-[var(--shadow-card)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3 border-b border-border px-4 py-3",
        className,
      )}
    >
      <div className="min-w-0">
        <h3 className="truncate text-[13px] font-semibold text-fg">{title}</h3>
        {subtitle && (
          <p className="mt-0.5 truncate text-[12px] text-fg-muted">{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function Badge({
  children,
  color,
  className,
}: {
  children: ReactNode;
  color?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        className,
      )}
      style={
        color
          ? { backgroundColor: `${color}1f`, color, border: `1px solid ${color}33` }
          : undefined
      }
    >
      {children}
    </span>
  );
}

export function ProgressBar({
  value,
  color,
  className,
}: {
  value: number;
  color?: string;
  className?: string;
}) {
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-border", className)}>
      <div
        className="h-full rounded-full transition-[width] duration-300"
        style={{
          width: `${Math.max(0, Math.min(100, value))}%`,
          backgroundColor: color ?? "var(--accent)",
        }}
      />
    </div>
  );
}

// -------------------------------------------------------------- modal

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "max-w-2xl",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/45 p-6 backdrop-blur-[2px]">
      <div
        className={cn(
          "animate-in my-auto w-full rounded-xl border border-border bg-elevated shadow-2xl",
          width,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[12px] text-fg-muted">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X size={16} />
          </Button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  destructive = true,
  confirmDisabled,
  children,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  confirmDisabled?: boolean;
  /** Anything the question needs answered first, under the message. */
  children?: ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} width="max-w-md"
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-[13px] leading-relaxed text-fg-muted">{message}</p>
      {children}
    </Modal>
  );
}

// -------------------------------------------------------------- states

export function EmptyState({
  icon,
  title,
  message,
  action,
}: {
  icon?: ReactNode;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      {icon && <div className="mb-1 text-fg-subtle">{icon}</div>}
      <p className="text-[14px] font-medium text-fg">{title}</p>
      {message && <p className="max-w-sm text-[13px] text-fg-muted">{message}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "h-4 w-4 animate-spin rounded-full border-2 border-border border-t-accent",
        className,
      )}
    />
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-14 text-[13px] text-fg-muted">
      <Spinner />
      {label}
    </div>
  );
}

export function StatTile({
  label,
  value,
  sub,
  accent,
  icon,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  accent?: string;
  icon?: ReactNode;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
            {label}
          </p>
          <p
            className="mt-1.5 text-2xl font-semibold leading-none tabular-nums"
            style={accent ? { color: accent } : undefined}
          >
            {value}
          </p>
          {sub && <p className="mt-1.5 text-[12px] text-fg-muted">{sub}</p>}
        </div>
        {icon && <div className="shrink-0 text-fg-subtle">{icon}</div>}
      </div>
    </Card>
  );
}
