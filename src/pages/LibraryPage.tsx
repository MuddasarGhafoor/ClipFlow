import { useLocation, useNavigate } from "react-router-dom";

import { TopBar } from "../components/AppShell";
import { cn } from "../lib/utils";
import ContentPage from "./ContentPage";
import Phases from "./Phases";
import Playlists from "./Playlists";
import SeriesPage from "./SeriesPage";
import Templates from "./Templates";

export type LibraryTab =
  | "content"
  | "phases"
  | "series"
  | "playlists"
  | "templates";

const TABS: { id: LibraryTab; label: string; hint: string }[] = [
  { id: "content", label: "Content", hint: "Every Short and video, with filters and bulk edits" },
  { id: "phases", label: "Phases", hint: "Date ranges, upload times and exception days" },
  { id: "series", label: "Series", hint: "Games and topics, numbering, title banks" },
  { id: "playlists", label: "Playlists", hint: "YouTube playlists and their descriptions" },
  { id: "templates", label: "Templates", hint: "Reusable description and tag blocks" },
];

/** The tab a path selects. Everything lives under /library/<tab>. */
function tabFromPath(pathname: string): LibraryTab {
  const last = pathname.split("/").filter(Boolean).pop() ?? "";
  return TABS.some((t) => t.id === last) ? (last as LibraryTab) : "content";
}

/**
 * Content, phases and the reference material behind them, in one place. The
 * tab is part of the URL so search results and cross-page links can point at
 * a specific one, and the browser's back button still works.
 */
export default function LibraryPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = tabFromPath(location.pathname);

  return (
    <>
      <TopBar title="Library" />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-1 border-b border-border bg-surface px-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() =>
                // Keep the query string: /library/content?q=… drives the search.
                navigate({ pathname: `/library/${t.id}`, search: location.search })
              }
              title={t.hint}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-[13px] transition-colors",
                tab === t.id
                  ? "border-accent font-medium text-accent"
                  : "border-transparent text-fg-muted hover:text-fg",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          {tab === "content" && <ContentPage embedded />}
          {tab === "phases" && <Phases embedded />}
          {tab === "series" && <SeriesPage embedded />}
          {tab === "playlists" && <Playlists embedded />}
          {tab === "templates" && <Templates embedded />}
        </div>
      </div>
    </>
  );
}
