<div align="center">

<img src="src/assets/logo.svg" alt="ClipFlow logo" width="96" />

# ClipFlow

**Plan, prepare and track your YouTube uploads, from the first idea to the last Short.**

A Windows app for creators who post often. Set how many Shorts and videos go out each day, let ClipFlow fill the schedule, then work through today's uploads one by one. No account, and your data stays on your computer.

[![Download for Windows](https://img.shields.io/badge/Download-for_Windows-0F766E?style=for-the-badge&logo=github&logoColor=white)](https://github.com/MuddasarGhafoor/ClipFlow/releases/latest)

![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-000000?logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local-003B57?logo=sqlite&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-10_and_11-0078D4)
[![License: MIT](https://img.shields.io/badge/License-MIT-0F766E)](LICENSE)

</div>

<p align="center">
  <img src="docs/screenshots/home.png" alt="The home page with the active phase, today's uploads and what is coming up" width="100%" />
</p>

| Upload mode | Calendar |
| :---: | :---: |
| ![One item with copy buttons for the title, description and tags](docs/screenshots/upload.png) | ![A month with the uploads of each day and one item being dragged to another day](docs/screenshots/calendar.png) |
| **Fill a schedule** | **Reports** |
| ![The Generate window with the free upload times of a phase](docs/screenshots/generate.png) | ![Totals and a chart of the daily uploads](docs/screenshots/reports.png) |

## Table of contents

- [About](#about)
- [Install](#install)
- [Features](#features)
- [How it works](#how-it-works)
- [More screenshots](#more-screenshots)
- [Shortcuts](#shortcuts)
- [Privacy](#privacy)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Testing](#testing)
- [License](#license)

## About

Posting three Shorts a day means about ninety titles, descriptions and upload times a month. In documents and spreadsheets that gets lost quickly. **ClipFlow** keeps it in one place: what goes out when, what is ready, what is late and which title was already used.

You still upload in YouTube Studio. ClipFlow does not connect to YouTube. It gives you the text to paste and remembers what is done.

## Install

1. Open the [latest release](https://github.com/MuddasarGhafoor/ClipFlow/releases/latest) and download the file that ends in `setup.exe`.
2. Run it and follow the steps. It does not need administrator rights.

> [!NOTE]
> The installer is not signed, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.

To remove the app, use **Installed apps** in the Windows settings. Your channels are kept, unless you tick the box that deletes the app data.

## Features

### Plan

| | |
| --- | --- |
| **Phases** | A date range with a number of Shorts and videos per day and their upload times. Skip single uploads, or add extra ones on any day. |
| **Generate** | Fills the free upload times of a phase with content in one go, with series, playlist, description and tags. |
| **Calendar** | A month at a glance. Drag an item to another day to move it. |
| **Series** | Number their items by themselves, such as `Maze Masters #016`, and keep a bank of title ideas that shows which ones are used. |
| **Playlists** | Group items the way they are grouped on YouTube. |

### Prepare and upload

| | |
| --- | --- |
| **Upload mode** | Copy the title, description and tags, mark the item as scheduled and go to the next one, all from the keyboard. |
| **Templates** | Saved descriptions and tags. `{number}`, `{title}`, `{series}`, `{phase}` and `{type}` are filled in for every item. |
| **Status** | Pending, ready, scheduled, published or cancelled, changed with one click. |
| **Bulk edit** | Tick many items to change, move, duplicate or delete them together. |
| **Reminders** | A Windows notification before an upload is due, while ClipFlow is open. |

### Keep track

| | |
| --- | --- |
| **Reports** | Uploads per day, and the progress of every phase, series and playlist. |
| **Export** | PDF, CSV, TSV, Markdown, text and JSON, for everything or only a part. The PDF also shows emoji and languages such as Urdu. |
| **Backups** | Made automatically. Before a restore, the current data is saved first. |
| **Several channels** | Every channel has its own database, and can have its own password. |
| **Look** | Light and dark theme, with a choice of accent colors. |

## How it works

1. **Add a phase.** Choose the dates, how many uploads per day and at what times.
2. **Generate.** Pick the free times to fill. Titles come from the series and its title bank.
3. **Prepare.** Finish the texts and mark the items as ready.
4. **Upload.** Open **Upload**, copy the texts into YouTube Studio and mark each item as scheduled.

## More screenshots

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="docs/screenshots/content.png" alt="The content list with some rows ticked and the bulk edit bar" width="100%" />
      <p align="center"><b>Content</b><br /><sub>Every item, with bulk edit</sub></p>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="docs/screenshots/phases.png" alt="Phases with their dates and progress" width="100%" />
      <p align="center"><b>Phases</b><br /><sub>Dates, uploads per day and progress</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="docs/screenshots/title-bank.png" alt="The title bank of a series with used and free titles" width="100%" />
      <p align="center"><b>Title bank</b><br /><sub>Which titles are used and which are free</sub></p>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="docs/screenshots/export.png" alt="The Export window" width="100%" />
      <p align="center"><b>Export</b><br /><sub>Choose what goes in and the file type</sub></p>
    </td>
  </tr>
  <tr>
    <td colspan="2" valign="top">
      <img src="docs/screenshots/light-theme.png" alt="ClipFlow in the light theme" width="100%" />
      <p align="center"><b>Light theme</b></p>
    </td>
  </tr>
</table>

## Shortcuts

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Search |
| <kbd>Esc</kbd> | Close the open window or menu |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | In upload mode: copy the title, description or tags |
| <kbd>Enter</kbd> | In upload mode: mark as scheduled and go to the next item |
| <kbd>←</kbd> <kbd>→</kbd> | In upload mode: previous or next item |

## Privacy

| | |
| --- | --- |
| **Accounts** | None |
| **Analytics and tracking** | None |
| **Internet** | Not used |
| **Storage** | One database file per channel, in `%APPDATA%\com.clipflow.app` |

> [!IMPORTANT]
> A channel password locks the channel inside the app. The database file itself is not encrypted.

## Tech stack

| Part | Technology |
| --- | --- |
| **App** | [Tauri 2](https://tauri.app), using the WebView2 that comes with Windows |
| **Backend** | Rust: numbering, schedules, reports, backups and reminders |
| **Database** | SQLite, built into the app |
| **Interface** | React 19, TypeScript, Tailwind CSS 4, TanStack Query and Recharts |
| **Build** | Vite 7 and npm |

## Project structure

```text
ClipFlow/
├── src/                  Interface
│   ├── pages/            One file per page
│   ├── components/       Shared parts: windows, dropdowns, date pickers, tables
│   ├── lib/              Calls to the backend, types, PDF export
│   └── assets/logo.svg
├── src-tauri/            Rust backend
│   ├── src/              Database, reminders and tests
│   │   └── commands/     One file per subject
│   ├── icons/            App icons, made from src/assets/logo.svg
│   └── tauri.conf.json   Window and installer settings
├── samples/              A backup with sample data to try the app with
├── docs/screenshots/
└── ARCHITECTURE.md       How the parts fit together
```

## Getting started

You need [Node.js](https://nodejs.org) and [Rust with the C++ build tools](https://tauri.app/start/prerequisites/).

```powershell
git clone https://github.com/MuddasarGhafoor/ClipFlow.git
cd ClipFlow
npm install
npm run tauri dev
```

To look around with sample data, add a channel, open **Settings**, choose **Restore from file** and pick `samples/clipflow-demo-backup.db`.

To make the installer, run the command below. It is saved in `src-tauri/target/release/bundle/nsis`.

```powershell
npm run tauri build
```

## Testing

The backend has 57 tests for numbering, schedules, templates, backups, passwords and reports:

```powershell
cd src-tauri
cargo test --lib
```

## License

Released under the [MIT License](LICENSE). © 2026 Muddasar Ali Ghafoor.

---

<div align="center">

Built by [MuddasarGhafoor](https://github.com/MuddasarGhafoor) · [Download](https://github.com/MuddasarGhafoor/ClipFlow/releases/latest)

</div>
