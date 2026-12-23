import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "../lib/api";
import type { Content, ContentFilter } from "../lib/types";
import { DONE_STATUSES } from "../lib/utils";
import { ContentEditor, ContentViewer } from "./ContentEditor";
import { ContentTableHeader, ContentTableRow, type NumberKind } from "./ContentTable";
import { EmptyState, Loading, Modal } from "./ui";

export type { NumberKind };

/**
 * What belongs to one phase, series or playlist, shown in place rather than
 * sending you off to the Content tab and losing your spot. Same columns as the
 * Content list - only the leading number changes, counting within this
 * container instead of the whole channel. Any row opens the item.
 */
export function ContentListModal({
  open,
  title,
  subtitle,
  filter,
  numberKind,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  /** Usually `{ phaseId }`, `{ seriesId }` or `{ playlistId }`. */
  filter: ContentFilter;
  numberKind: NumberKind;
  onClose: () => void;
}) {
  const [viewing, setViewing] = useState<Content | null>(null);
  const [editing, setEditing] = useState<Content | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["content", "modal", filter],
    queryFn: () => api.listContent({ ...filter, limit: 1000, sortBy: "planned" }),
    enabled: open,
  });

  const items = data?.items ?? [];
  const done = items.filter((i) => DONE_STATUSES.includes(i.status)).length;

  return (
    <>
      <Modal
        open={open}
        // Escape belongs to whatever is stacked on top; this dialog stays put.
        onClose={() => {
          if (!viewing && !editing) onClose();
        }}
        title={title}
        subtitle={
          isLoading
            ? subtitle
            : `${items.length} item${items.length === 1 ? "" : "s"} · ${done} uploaded`
        }
        width="max-w-6xl"
      >
        {isLoading ? (
          <Loading />
        ) : items.length === 0 ? (
          <EmptyState
            title="Nothing here yet"
            message="Content assigned to this shows up in the list."
          />
        ) : (
          <div className="overflow-hidden rounded-md border border-border">
            <ContentTableHeader />
            {items.map((item) => (
              <ContentTableRow
                key={item.id}
                item={item}
                numberKind={numberKind}
                clickTarget="row"
                onOpen={() => setViewing(item)}
                style={{ paddingTop: 6, paddingBottom: 6 }}
              />
            ))}
          </div>
        )}
      </Modal>

      <ContentViewer
        item={viewing}
        onClose={() => setViewing(null)}
        onEdit={() => {
          setEditing(viewing);
          setViewing(null);
        }}
      />

      <ContentEditor
        open={editing !== null}
        item={editing}
        onClose={() => setEditing(null)}
      />
    </>
  );
}
