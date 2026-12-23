import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";

import { api, errorMessage } from "../lib/api";
import { useApp } from "../lib/app-context";
import type { Content, ContentStatus } from "../lib/types";
import { SELF_ARCHIVING_STATUSES, STATUS_META, STATUS_ORDER, cn } from "../lib/utils";
import { Dropdown } from "./Dropdown";

export const STATUS_OPTIONS = STATUS_ORDER.map((s) => ({
  value: s,
  label: STATUS_META[s].label,
  color: STATUS_META[s].color,
}));

/** The status filter, with a "no filter" choice on top. */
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
  return (
    <Dropdown<ContentStatus | "">
      size="sm"
      className={cn("shrink-0", className)}
      value={value}
      onChange={onChange}
      options={[{ value: "", label: allLabel }, ...STATUS_OPTIONS]}
    />
  );
}

/** An item's status, changed right where it is shown. */
export function StatusMenu({ item, badge }: { item: Content; badge?: boolean }) {
  const queryClient = useQueryClient();
  const { notify } = useApp();
  const meta = STATUS_META[item.status];

  const change = useMutation({
    mutationFn: (status: ContentStatus) => api.updateContent(item.id, { status }),
    onSuccess: (_, status) => {
      queryClient.invalidateQueries();
      // These two leave the list, so say where the item went.
      if (SELF_ARCHIVING_STATUSES.includes(status)) {
        notify(`Marked as ${STATUS_META[status].label.toLowerCase()}`, "success");
      }
    },
    onError: (err) => notify(errorMessage(err), "error"),
  });

  return (
    <Dropdown<ContentStatus>
      value={item.status}
      onChange={(status) => change.mutate(status)}
      options={STATUS_OPTIONS}
      title="Change status"
      triggerClassName={cn(
        "group flex max-w-full items-center gap-1.5 rounded-full text-[11px]",
        badge
          ? "px-2 py-0.5 font-medium hover:brightness-110"
          : "-ml-1.5 px-1.5 py-0.5 text-fg-muted hover:bg-border hover:text-fg",
      )}
      trigger={
        <>
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ background: meta.color }}
          />
          <span className="truncate" style={badge ? { color: meta.color } : undefined}>
            {meta.label}
          </span>
          <ChevronDown size={11} className="shrink-0 opacity-50 group-hover:opacity-100" />
        </>
      }
    />
  );
}
