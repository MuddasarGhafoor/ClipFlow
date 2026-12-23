# Samples

Test data. Nothing here is bundled into the app.

| File | What it is |
| --- | --- |
| `clipflow-demo-backup.db` | A ClipFlow backup holding invented data: 4 phases (two finished, one running on the day the file was made, one still ahead and deliberately empty so **Generate** has something to fill), 3 series with title banks that still hold free titles, 4 playlists, 165 content items covering every status - including published and cancelled ones, which archive themselves - plus one archived by hand, 5 templates (3 descriptions, 2 tag sets), and two exception days. |

## Trying the demo data

Settings → Backups → **Restore from file**, then pick
`samples/clipflow-demo-backup.db`.

Your current database is copied aside as `*-before-restore.db` in the backup
folder first, so restoring is reversible.

## Regenerating the demo backup

It is produced by an `#[ignore]`d test, so ordinary test runs never write to
the working tree:

```bash
cd src-tauri
cargo test --lib -- --ignored generate_demo_backup
```

The seed data itself lives in `src-tauri/src/commands/demo.rs`, compiled only
under `#[cfg(test)]` - it cannot reach a real database through the app.
