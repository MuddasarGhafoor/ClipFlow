# ClipFlow

A local-first desktop app for planning, preparing, scheduling and tracking YouTube
content. It replaces a pile of Word files with one SQLite database where phases,
schedules, content, playlists, templates, statuses and reports are all connected.

ClipFlow manages *your* workflow. It does not talk to the YouTube API — uploading
still happens in YouTube Studio, and ClipFlow tracks that separately from your own
production status.

## Stack

| Layer      | Choice                                                     |
| ---------- | ---------------------------------------------------------- |
| Shell      | Tauri 2 (Rust)                                             |
| Database   | SQLite via `rusqlite` (bundled — no system SQLite needed)  |
| Frontend   | React 19 + TypeScript + Vite 7                             |
| Styling    | Tailwind CSS 4                                             |
| Data layer | TanStack Query over typed `invoke` wrappers                |
| Charts     | Recharts                                                   |

All business logic — numbering, schedule generation, progress maths, backups —
lives in Rust behind typed Tauri commands. The frontend only calls `api.*`.
`ARCHITECTURE.md` covers the layers, the folder map, what is safe to delete
before a push, and how to build the installer.

## Channels

The app opens on a channel picker: one card per YouTube channel, each with its
own database file. Opening a channel points ClipFlow at it — the five pages
behave identically, and only the name under the logo changes. The last channel
you used reopens automatically; "Switch channel" in the sidebar brings the cards
back. Deleting a channel deletes its database and its backups.

## Running

```bash
npm install
npm run tauri dev
```

Building a distributable:

```bash
npm run tauri build
```

The database lives in the OS app-data directory (`%APPDATA%/com.clipflow.app/clipflow.db`
on Windows). Settings → Backup shows the exact path.

## Core model

```
Phase → Upload slots → Generated content → Playlist → Status → Reports
```

- **Phase** — a date range with a cadence (shorts/videos per day) and optional
  explicit upload times per weekday. Duration, planned totals, progress and
  status are calculated, never typed in: a phase that ended is completed, one
  that has not started is upcoming, and the one containing today is active.
- **Upload slots** — `(type, time, weekday mask)`. When a phase has slots for a
  content type they override that type's per-day count.
- **Generate** — two steps. First pick which of the phase's slots to fill: a
  grid of days down and upload times across, one circle per slot. Every free one
  starts selected and anything already occupied is shown but disabled; click a
  time to take that whole column, a date to take the whole day.
  Then fill them all from one form — status, series, playlist, description and
  tags apply to every slot, and a row per slot can take its own title, series,
  playlist or status. Nothing is written until you confirm.
- **Exception days** — a date inside a phase that breaks its cadence: a launch
  day with one upload, a day off, a double drop. Planned totals and generation
  both honour them, so a 16-day phase at 3/day with a single-upload first day
  totals 46, not 48.
- **Series** — one game or topic. Owns its own numbering (`Barricade #001`) and
  a bank of title ideas that the content form and Generate draw from. A title is
  used or free according to the content holding it — never set by hand.
- **Content** — the unit of work, carrying one status: pending (unfinished),
  ready (done, waiting), scheduled (on YouTube, private), published (live) or
  cancelled (dropped). Published and cancelled items archive themselves — they
  leave the Content list until "Show archived" is ticked.
- **Numbering** — two kinds. Every Short and video takes the next number in its
  own overall sequence, and separately each item carries its position inside the
  series, phase and playlist it belongs to, counted in date order so nothing
  needs renumbering when an item moves. Series numbering is enforced unique by a
  database index.

## Modules

Five pages. Everything you edit lives under Library, as tabs.

| Area      | What it does                                                            |
| --------- | ----------------------------------------------------------------------- |
| Home      | Channel totals, the active phase in full, today's uploads, what is coming up, the next fifteen days, and where all content sits in the pipeline |
| Calendar  | Month grid; each day shows its dots and `done/total` along the bottom, and opens in a side panel |
| Library   | Content, Phases, Series, Playlists and Templates as tabs, with Export at the end of the tab row |
| Reports   | Totals, daily activity by status over any window inside the phases, and progress per phase, series and playlist |
| Settings  | Appearance, new-content defaults, backups, security — nothing hidden     |

Library tabs are addressable: `/library/phases`, `/library/content?series=3`, and so on.

## Templates

A bank of reusable text, nothing more. Each template is a **name** (what it is
for), a **type**, and a **body** read according to that type:

| Type        | Body is                   | Shown as            |
| ----------- | ------------------------- | ------------------- |
| Description | Free paragraphs           | The text as written |
| Tags        | Words separated by commas | Chips               |

Titles are not templates — each series keeps its own title bank.

Nothing is applied automatically — you copy what you need. A fresh install
ships no templates; the bank is yours to fill.

## Sample data

`samples/` holds a demo backup and the original Word plans. It sits outside
`public/`, so none of it is bundled into a build. Load it with
Settings → Backups → Restore from file. See `samples/README.md`.

## Data safety

- Automatic backup on launch, at your chosen interval, pruned to the configured count.
- Manual backups any time, written with `VACUUM INTO` so they are consistent.
- Restore copies the current database aside as `*-before-restore.db` first.
- Full JSON export of phases, playlists, templates and content.
- Export (in the sidebar, on every page) takes content, phases, series,
  playlists, templates, title banks and the report — all of it or one phase,
  series or playlist, narrowed by status, type or date — as a laid-out colour
  **PDF**, CSV, TSV, Markdown, plain text or JSON.

## Keyboard

- `Ctrl`/`Cmd` + `K` — focus the search field
- `Esc` — close the open dialog

## Viewing an item

Every eye button — on the Content tab, in Today on Home, and in the Calendar's
day panel — opens the same read-only dialog: title, description and tags with a
copy button each, then the item's own numbers beside what it belongs to.
