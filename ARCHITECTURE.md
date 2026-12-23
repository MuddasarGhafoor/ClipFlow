# ClipFlow - architecture and build guide

`README.md` describes what ClipFlow *is*. This file describes how it is **built**:
the layers, where each responsibility lives, what every folder holds, what is
safe to delete before pushing to GitHub, and how to run and package the app.

---

## 1. The shape of the system

```
┌──────────────────────────────────────────────────────────────┐
│  WebView (React 19 + TypeScript + Vite + Tailwind 4)         │
│                                                              │
│  pages/*  ── screens          components/*  ── shared UI     │
│  lib/api.ts ─ one typed wrapper per backend command          │
│  TanStack Query ─ every read is a cached query, every write  │
│                   a mutation that invalidates                │
└───────────────────────────┬──────────────────────────────────┘
                            │  invoke("command_name", args)
                            │  Tauri IPC - JSON in, JSON out
┌───────────────────────────▼──────────────────────────────────┐
│  Rust (Tauri 2)                                              │
│                                                              │
│  commands/*.rs ── #[tauri::command] handlers, one file per   │
│                   subject; all business logic lives here     │
│  models.rs     ── serde structs mirrored by src/lib/types.ts │
│  db.rs         ── connection, pragmas, migrations            │
│  channels.rs   ── the channel registry and its folders       │
└───────────────────────────┬──────────────────────────────────┘
                            │  rusqlite (bundled SQLite)
┌───────────────────────────▼──────────────────────────────────┐
│  One SQLite file per channel                                 │
│  %APPDATA%/com.clipflow.app/channels/<id>/clipflow.db        │
└──────────────────────────────────────────────────────────────┘
```

**The rule that keeps this honest:** the frontend never computes anything that
belongs to the domain. Numbering, planned totals, progress, phase status,
overdue counts, exports - all of it is Rust. React reads and draws.

### Why each choice

| Decision | Reason |
| --- | --- |
| Tauri over Electron | A ~10 MB binary instead of ~150 MB, and the system WebView instead of a bundled Chromium. |
| SQLite over files | Phases, content, series and playlists are relational; a Word file is not. |
| Bundled `rusqlite` | No system SQLite to install on the user's machine. |
| Logic in Rust | One implementation, typed end to end, testable without a browser. |
| TanStack Query | Caching and invalidation without hand-written state syncing. |
| One DB per channel | Deleting a channel is deleting a folder; two channels can never leak into each other. |

---

## 2. Channels

The app opens on a **channel picker** - one card per YouTube channel, each with
its own database. Opening a channel points the single `Db` handle at that
channel's file; every screen after that is identical regardless of which
channel is open. Only the label under "ClipFlow" in the sidebar changes.

```
%APPDATA%/com.clipflow.app/
├── channels.json                     ← the registry: names, colours, last opened
├── clipflow-pre-channels.db          ← your pre-channel database, kept as a safety net
└── channels/
    ├── ch-20260818153000/
    │   ├── clipflow.db               ← everything for this channel
    │   └── backups/                  ← its own backups, pruned to your setting
    └── ch-20260818153145/
        ├── clipflow.db
        └── backups/
```

- `channels.rs` owns the registry file and the folder layout.
- `commands/channels.rs` exposes list / create / update / delete / open / close.
- `db.rs` holds the swappable connection: `Db::attach` points at a channel,
  `Db::detach` closes it. Until a channel is open, `with_conn!` refuses every
  command rather than quietly writing to a scratch database.
- On launch the backend reopens the **last channel used**, so the picker only
  appears when there is a real choice. "Switch channel" in the sidebar closes
  the current one and brings the cards back.
- **First run after channels existed:** the old single `clipflow.db` is copied
  into a channel called *My Channel* with `VACUUM INTO` (which folds in any
  `-wal`), and the original is renamed `clipflow-pre-channels.db`. Nothing is
  deleted.

---

## 3. Pages and what they own

| Page | File | What it does |
| --- | --- | --- |
| Channels | `pages/Channels.tsx` | The front door. Cards with content and phase counts; open, edit, delete. Shown only when no channel is open. |
| Home | `pages/Home.tsx` | Channel totals, the active phase in full, today's uploads, what is coming up, the next 15 days, the pipeline by status. Status can be changed from today's list. |
| Upload | `pages/UploadPage.tsx` | One item at a time: copy the title, description and tags, mark it scheduled, go on. Works from the keyboard. |
| Calendar | `pages/CalendarPage.tsx` | Month grid, dots and `done/total` per day, a side panel per day that opens the shared view dialog. Items are dragged from the panel onto another day. |
| Library | `pages/LibraryPage.tsx` | Five tabs, each its own page component: Content, Phases, Series, Playlists, Templates. The tab is part of the URL. |
| Reports | `pages/Reports.tsx` | Totals, daily activity by status over any window inside the phases (bars or lines), content by status, and collapsible progress per phase, series and playlist. |
| Settings | `pages/SettingsPage.tsx` | Appearance, new-content defaults, reminders, backups and restore, password, database path. |

### Shared components worth knowing

| File | Responsibility |
| --- | --- |
| `components/AppShell.tsx` | Sidebar (nav, Export, Switch channel, active phase), TopBar, global search, toasts. |
| `components/ContentTable.tsx` | The one content list layout - `No │ Type │ Title │ Phase │ Series │ Playlist │ Slot │ Status`. Used by the Content tab and every container dialog; only the leading number changes. |
| `components/ContentEditor.tsx` | `ContentEditor` (the form) and `ContentViewer` (the read-only dialog used by Home, Calendar, Content and every container dialog). |
| `components/ContentListModal.tsx` | "Content" for one phase, series or playlist, with its own viewer and editor stacked on top. |
| `components/Detail.tsx` | `DetailRow`, `DetailBlock`, `DetailTags`, `DetailCard` - the building blocks every view dialog is made of. |
| `components/ExportDialog.tsx` | The whole export UI. |
| `components/Dropdown.tsx` | `Popover` and `Dropdown` - every menu in the app, in place of the system ones. |
| `components/DateTime.tsx` | `DatePicker`, `TimePicker` and `NumberField`. |
| `components/StatusSelect.tsx` | The status menu, as a form field and as a one-click badge. |
| `components/BulkBar.tsx` | Edit, duplicate, archive or delete the ticked items. |
| `components/ui.tsx` | Buttons, inputs, modals, cards, progress bars - no domain knowledge. |
| `lib/upload-grid.ts` | Turns a phase's cadence and exception days into the editable circle grid, and back into slots and overrides. |
| `lib/pdf.ts` | Draws the PDF export with jsPDF + autoTable. |
| `lib/pdf-text.ts` | Draws text the PDF font has no letters for, such as emoji and Urdu. |

---

## 4. Data model, in one page

```
Channel (a database file)
└── Phase ── date range + cadence + upload slots + exception days
     └── Content ── the unit of work
          ├── Series   ── owns its own numbering and a bank of title ideas
          ├── Playlist ── the YouTube playlist and its description
          └── Status   ── pending → ready → scheduled → published (or cancelled)
    Template ── reusable description / tag text; {number}, {title},
                 {series}, {phase} and {type} are filled in on save
```

**Two kinds of numbering, and they never collide:**

1. Every Short and every video takes the next number in its own overall
   sequence - `S117`, `V7`.
2. Separately, each item carries its **position inside** the phase, series and
   playlist it belongs to, counted in slot order by a correlated subquery. It is
   never stored, so moving an item renumbers nothing.

**Derived, never typed in:** phase status (dates decide), planned totals
(cadence and exceptions decide), progress, overdue, and whether a title idea is
used (the content holding it decides).

**Archiving is a display rule.** Published and cancelled items drop out of the
Content list; "Show archived" brings them back. Nothing is destroyed.

---

## 5. Adding a feature - the path through the layers

1. `src-tauri/src/models.rs` - add or extend the struct
   (`#[serde(rename_all = "camelCase")]`).
2. `src-tauri/src/commands/<subject>.rs` - write the `#[tauri::command]`, with
   an `_inner(conn, …)` variant if anything else needs to call it.
3. `src-tauri/src/lib.rs` - register it in `invoke_handler![…]`.
4. `src/lib/types.ts` - mirror the struct.
5. `src/lib/api.ts` - add the typed wrapper.
6. Use it from a page with `useQuery` / `useMutation`; invalidate on write.
7. `src-tauri/src/tests.rs` - add a test that runs against an in-memory DB.

Schema changes go in `db.rs` as a **new** entry at the end of `MIGRATIONS`.
Never edit an existing migration: `user_version` decides what has already run,
and an installed copy has already run it.

---

## 6. Folder map

```
ClipFlow/
├── ARCHITECTURE.md         ← this file
├── README.md               ← what the app is and how to use it
├── index.html              ← Vite entry point
├── package.json            ← frontend dependencies and scripts
├── package-lock.json       ← commit this: it pins exact versions
├── tsconfig.json           ← TypeScript config (strict)
├── vite.config.ts          ← dev server on port 1420, build to dist/
│
├── docs/screenshots/       ← the pictures in README.md
├── samples/                ← demo backup (not bundled)
│
├── src/                    ← the frontend
│   ├── main.tsx            ← React root, router, QueryClient, AppProvider
│   ├── App.tsx             ← channel gate, lock screen, routes
│   ├── index.css           ← Tailwind layer + the CSS variables the theme uses
│   ├── assets/             ← logo.svg, the source of every app icon
│   ├── components/         ← shared UI (see the table above)
│   ├── lib/                ← api, types, utils, app context, pdf, upload grid
│   └── pages/              ← one file per screen
│
└── src-tauri/              ← the backend
    ├── Cargo.toml          ← Rust dependencies
    ├── Cargo.lock          ← commit this
    ├── build.rs            ← Tauri's build script
    ├── tauri.conf.json     ← window, bundle, identifier, dev/build commands
    ├── capabilities/       ← which plugin APIs the WebView may call
    ├── icons/              ← app icons for every platform
    └── src/
        ├── main.rs         ← thin entry point, calls lib::run()
        ├── lib.rs          ← plugins, setup (channels + Db), command registry
        ├── db.rs           ← connection, pragmas, MIGRATIONS, with_conn!
        ├── channels.rs     ← channel registry, folders, first-run adoption
        ├── models.rs       ← every serde struct crossing the IPC boundary
        ├── error.rs        ← AppError and the Result alias
        ├── reminders.rs    ← notifications before an upload is due
        ├── util.rs         ← dates, times, ids
        ├── tests.rs        ← the tests, all against in-memory databases
        └── commands/       ← one file per subject
```

---

## 7. What is safe to delete before pushing to GitHub

These are **generated**. Deleting them costs nothing but time to rebuild, and
they are already in `.gitignore` - but if you are zipping the folder by hand or
cleaning up before a push, these are the ones to remove.

| Path | Size | Regenerate with |
| --- | --- | --- |
| `node_modules/` | ~300 MB | `npm install` |
| `dist/` | ~2 MB | `npm run build` |
| `src-tauri/target/` | 2–8 GB | `cargo build` (or any `npm run tauri …`) |
| `src-tauri/gen/` | small | Regenerated by Tauri on the next build |
| `*.log`, `.DS_Store`, `*.local` | tiny | Nothing to regenerate |

```bash
rm -rf node_modules dist src-tauri/target src-tauri/gen
```

On Windows PowerShell:

```bash
Remove-Item -Recurse -Force node_modules, dist, src-tauri/target, src-tauri/gen
```

**Never delete these** - they are not generated, and losing them costs real work:

- `package-lock.json` and `src-tauri/Cargo.lock` - they pin exact versions.
  Without them a fresh clone can install different libraries than you tested.
- `src/assets/logo.svg` and `src-tauri/icons/` - the logo and the icons made
  from it with `npm run tauri icon src/assets/logo.svg`.
- `src-tauri/capabilities/` - without them the WebView loses permission to use
  the dialog, filesystem, clipboard and notification plugins.
- `docs/` and `samples/`.

**Your data is never in the repo.** The databases live in the OS app-data
directory (`%APPDATA%/com.clipflow.app/` on Windows), not in the project, so
cleaning the project folder cannot touch your channels.

After a clean clone:

```bash
npm install          # restores node_modules
npm run tauri dev    # restores src-tauri/target on the first (slow) build
```

---

## 8. Running in development

Prerequisites, once per machine:

- **Node.js 18+** - <https://nodejs.org>
- **Rust (stable)** - <https://rustup.rs>
- **Windows:** Microsoft C++ Build Tools and WebView2 (WebView2 ships with
  Windows 11 and current Windows 10).

Then:

```bash
npm install
```

```bash
npm run tauri dev
```

What that does: starts Vite on `http://localhost:1420`, compiles the Rust
backend in debug mode, and opens the desktop window pointed at the dev server.

- Editing anything under `src/` hot-reloads the window immediately.
- Editing anything under `src-tauri/src/` recompiles Rust and **restarts the
  app** - expect a few seconds, and the window reopens on the channel you had
  open.
- The first Rust build takes several minutes. Later builds are seconds.

Useful checks while working:

```bash
npx tsc --noEmit
```

```bash
cd src-tauri && cargo test --lib
```

If port 1420 is already in use, an old dev server is still running - close it,
or kill the process holding the port.

---

## 9. Building the .exe

```bash
npm run tauri build
```

That runs `npm run build` for the frontend, compiles Rust in release mode, and
bundles the result. Output lands in:

```
src-tauri/target/release/
├── clipflow.exe                       ← the standalone executable
└── bundle/
    └── nsis/ClipFlow_1.0.0_x64-setup.exe    ← the installer
```

- `clipflow.exe` runs on its own - copy it anywhere. It creates its app-data
  folder on first launch.
- The installer is what you hand to someone else; it adds a Start-menu entry and
  an uninstaller, and needs no administrator rights.
- The first release build is slow (optimised, from scratch). Later ones reuse
  `src-tauri/target`.

Version and product name come from `src-tauri/tauri.conf.json`. Bump `version`
there before cutting a release; the installer filename follows it.

To build only the executable and skip the installer:

```bash
cd src-tauri && cargo build --release
```

---

## 10. Data safety

- **Automatic backup on launch**, at your chosen interval, pruned to a count you
  set. Written with `VACUUM INTO`, so a backup is always a consistent file.
- **Manual backups** any time from Settings.
- **Restore** copies the current database aside as `*-before-restore.db` first,
  and migrates the incoming file on the way in - a backup from an older build
  still opens.
- **Backups are per channel**, in that channel's own folder.
- **Export** (sidebar, on every page) writes content, phases, series, playlists,
  templates, title banks and the report - filtered however you like - as PDF,
  CSV, TSV, Markdown, plain text or JSON.
