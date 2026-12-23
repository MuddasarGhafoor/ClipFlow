import { useQuery } from "@tanstack/react-query";
import { Lightbulb, Search } from "lucide-react";
import { useMemo, useState } from "react";

import { api } from "../lib/api";
import type { ContentType, FreeSlot, Template, TitleIdea } from "../lib/types";
import { cn, formatDate, formatTime } from "../lib/utils";
import { Button, EmptyState, Loading, Modal } from "./ui";

/**
 * The three pickers a content form leans on. They live here rather than in
 * the editor because the phase's bulk-create form offers exactly the same
 * choices, and the two must never drift apart.
 */

// ------------------------------------------------------------ title bank

/**
 * A series' whole bank: unused titles are pickable, spent ones are shown
 * greyed with what took them, so the bank reads as a record rather than a
 * list that mysteriously empties.
 */
export function TitleBankPicker({
  seriesId,
  seriesName,
  open,
  onPick,
  onClose,
}: {
  seriesId: number | null;
  seriesName?: string;
  open: boolean;
  onPick: (body: string, ideaId: number) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");

  const { data: ideas, isLoading } = useQuery({
    queryKey: ["title-ideas", seriesId],
    queryFn: () => api.listTitleIdeas(seriesId!, false),
    enabled: open && seriesId !== null,
  });

  const { unused, used } = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matching = (ideas ?? []).filter(
      (i: TitleIdea) => term === "" || i.body.toLowerCase().includes(term),
    );
    return {
      unused: matching.filter((i) => i.usedAt === null),
      used: matching.filter((i) => i.usedAt !== null),
    };
  }, [ideas, search]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={seriesName ? `Title bank — ${seriesName}` : "Pick a title"}
      subtitle={`${unused.length} free · ${used.length} already used`}
      width="max-w-2xl"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <div className="flex flex-col gap-3">
        <div className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5">
          <Search size={14} className="shrink-0 text-fg-subtle" />
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search this bank"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-subtle"
          />
        </div>

        {isLoading ? (
          <Loading />
        ) : (ideas ?? []).length === 0 ? (
          <EmptyState
            icon={<Lightbulb size={22} />}
            title="This bank is empty"
            message="Add titles in Library → Series → Title bank, or just type one."
          />
        ) : unused.length === 0 && used.length === 0 ? (
          <EmptyState title="Nothing matches" message="Try a different search." />
        ) : (
          <div className="flex max-h-[52vh] flex-col gap-1 overflow-y-auto">
            {unused.map((idea) => (
              <button
                key={idea.id}
                type="button"
                onClick={() => {
                  onPick(idea.body, idea.id);
                  onClose();
                }}
                className="rounded-md border border-border px-3 py-2 text-left text-[13px] hover:border-accent hover:bg-surface-2"
              >
                {idea.body}
              </button>
            ))}

            {used.length > 0 && (
              <p className="mt-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                Already used
              </p>
            )}
            {used.map((idea) => (
              <div
                key={idea.id}
                title="This title is already on a content item"
                className="flex items-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-[13px] text-fg-subtle"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: "var(--danger)" }}
                />
                <span className="min-w-0 flex-1 truncate line-through">{idea.body}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

// -------------------------------------------------------------- templates

/** Description or tag templates, previewed before you take one. */
export function TemplatePicker({
  kind,
  open,
  onPick,
  onClose,
}: {
  kind: "description" | "tags";
  open: boolean;
  onPick: (body: string) => void;
  onClose: () => void;
}) {
  const { data: templates, isLoading } = useQuery({
    queryKey: ["templates"],
    queryFn: () => api.listTemplates(),
    enabled: open,
  });
  const matching = (templates ?? []).filter((t: Template) => t.kind === kind);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={kind === "tags" ? "Pick a tag set" : "Pick a description"}
      subtitle="Taking one copies its text in — the template itself is untouched."
      width="max-w-xl"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {isLoading ? (
        <Loading />
      ) : matching.length === 0 ? (
        <EmptyState
          title={`No ${kind} templates`}
          message="Add some in Library → Templates."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {matching.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onPick(t.body);
                onClose();
              }}
              className="rounded-md border border-border p-3 text-left hover:border-accent hover:bg-surface-2"
            >
              <p className="text-[13px] font-medium">{t.name}</p>
              <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[12px] text-fg-muted">
                {t.body}
              </p>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ slots

/**
 * The slots the chosen phase plans, so a date and time is picked from what
 * the phase actually publishes rather than typed in free-hand.
 */
export function SlotPicker({
  phaseId,
  contentType,
  open,
  currentDate,
  currentTime,
  onPick,
  onClose,
}: {
  phaseId: number | null;
  contentType: ContentType;
  open: boolean;
  currentDate: string;
  currentTime: string;
  onPick: (slot: FreeSlot) => void;
  onClose: () => void;
}) {
  const [showTaken, setShowTaken] = useState(false);

  const { data: slots, isLoading } = useQuery({
    queryKey: ["free-slots", phaseId],
    queryFn: () => api.phaseFreeSlots(phaseId!),
    enabled: open && phaseId !== null,
  });

  const matching = useMemo(() => {
    const mine = (slots ?? []).filter((s) => s.contentType === contentType);
    // The slot this item already sits in is never "taken" by something else.
    return mine.filter(
      (s) =>
        showTaken || !s.takenBy || (s.date === currentDate && s.time === currentTime),
    );
  }, [slots, contentType, showTaken, currentDate, currentTime]);

  const byDate = useMemo(() => {
    const acc: Record<string, FreeSlot[]> = {};
    for (const slot of matching) (acc[slot.date] ??= []).push(slot);
    return acc;
  }, [matching]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pick a slot"
      subtitle="Dates and times this phase plans for that type"
      width="max-w-xl"
      footer={
        <>
          <Button onClick={() => setShowTaken((v) => !v)}>
            {showTaken ? "Hide taken" : "Show taken"}
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      {phaseId === null ? (
        <EmptyState
          title="Pick a phase first"
          message="Slots come from the phase's upload grid."
        />
      ) : isLoading ? (
        <Loading />
      ) : Object.keys(byDate).length === 0 ? (
        <EmptyState
          title="Nothing free"
          message="Every slot of this type is taken. Show taken to reuse one."
        />
      ) : (
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
          {Object.entries(byDate).map(([date, list]) => (
            <div key={date} className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-[12px] tabular-nums text-fg-muted">
                {formatDate(date)}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {list.map((slot, i) => {
                  const isCurrent =
                    slot.date === currentDate && slot.time === currentTime;
                  return (
                    <button
                      key={i}
                      type="button"
                      title={slot.takenBy ? `Taken by ${slot.takenBy}` : "Free"}
                      onClick={() => {
                        onPick(slot);
                        onClose();
                      }}
                      className={cn(
                        "h-7 rounded border px-2 text-[11px] font-medium transition-colors",
                        isCurrent
                          ? "border-accent bg-accent text-accent-fg"
                          : slot.takenBy
                            ? "border-border text-fg-subtle line-through hover:border-border-strong"
                            : "border-border text-fg hover:border-accent hover:bg-surface-2",
                      )}
                    >
                      {formatTime(slot.time)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
