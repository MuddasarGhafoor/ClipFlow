import { LayoutGrid, List } from "lucide-react";

import { cn } from "../lib/utils";
import type { ViewMode } from "../lib/view-mode";
import { Checkbox } from "./ui";

/** The grid/list switch. Icon-only - the two layouts are self-evident. */
export function ViewToggle({
  value,
  onChange,
}: {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}) {
  const options: { mode: ViewMode; icon: typeof List; label: string }[] = [
    { mode: "grid", icon: LayoutGrid, label: "Grid view" },
    { mode: "list", icon: List, label: "List view" },
  ];

  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-2 p-0.5">
      {options.map(({ mode, icon: Icon, label }) => (
        <button
          key={mode}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded transition-colors",
            value === mode
              ? "bg-accent text-accent-fg shadow-sm"
              : "text-fg-muted hover:text-fg",
          )}
        >
          <Icon size={14} />
        </button>
      ))}
    </div>
  );
}

/**
 * The header every Library tab shares: view switch on the left, a line about
 * what the screen is for, then the archived toggle and the create button on
 * the right. Keeping it in one place is what makes the tabs feel like siblings.
 */
export function SectionToolbar({
  view,
  onViewChange,
  description,
  includeArchived,
  onIncludeArchivedChange,
  action,
  children,
}: {
  view: ViewMode;
  onViewChange: (mode: ViewMode) => void;
  /** Omitted on screens that do not need explaining, such as Phases. */
  description?: string;
  includeArchived?: boolean;
  onIncludeArchivedChange?: (value: boolean) => void;
  action?: React.ReactNode;
  /** Filters - search, type, status - sharing the one row on Content. */
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <ViewToggle value={view} onChange={onViewChange} />
      {children && <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>}
      {!children && description && (
        <p className="min-w-0 flex-1 truncate text-[13px] text-fg-muted">{description}</p>
      )}
      <div
        className={cn(
          "flex shrink-0 items-center gap-3",
          !description && !children && "ml-auto",
        )}
      >
        {onIncludeArchivedChange && (
          <Checkbox
            checked={includeArchived ?? false}
            onChange={onIncludeArchivedChange}
            label="Show archived"
          />
        )}
        {action}
      </div>
    </div>
  );
}
