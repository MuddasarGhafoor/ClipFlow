use std::path::{Path, PathBuf};

use chrono::Local;
use rusqlite::{Connection, OpenFlags};
use tauri::State;

use crate::commands::settings::{get_value, put_value};
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::BackupFile;
use crate::with_conn;

/// Where backups live: `backups/` beside the DB, or a folder of this channel's
/// own inside the configured one, so channels sharing a folder never clean up
/// or postpone each other's backups.
fn backup_dir(db: &Db, conn: &Connection) -> Result<PathBuf> {
    let configured = get_value(conn, "backup_dir")?.unwrap_or_default();
    let dir = if configured.trim().is_empty() {
        db.file()?
            .parent()
            .map(|p| p.join("backups"))
            .ok_or_else(|| AppError::invalid("database path has no parent directory"))?
    } else {
        let channel = db
            .channel
            .lock()
            .map_err(|_| AppError::invalid("database lock poisoned"))?
            .clone()
            .ok_or_else(|| AppError::invalid("no channel is open - pick one first"))?;
        PathBuf::from(configured).join(format!("clipflow-{channel}"))
    };
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Only files this app named itself: `clipflow-YYYYMMDD-HHMMSS[-label].db`.
/// Anything else in the folder belongs to someone else and is never touched.
pub fn is_backup_name(name: &str) -> bool {
    let Some(rest) = name
        .strip_prefix("clipflow-")
        .and_then(|r| r.strip_suffix(".db"))
    else {
        return false;
    };
    let b = rest.as_bytes();
    b.len() >= 15
        && b[..8].iter().all(u8::is_ascii_digit)
        && b[8] == b'-'
        && b[9..15].iter().all(u8::is_ascii_digit)
        && (b.len() == 15 || b[15] == b'-')
}

/// A name nothing in `dir` has yet. Two copies made within one second would
/// clash, so the later one takes the next free second.
fn free_name(dir: &Path, label: &str) -> PathBuf {
    let mut at = Local::now();
    loop {
        let path = dir.join(format!("clipflow-{}{label}.db", at.format("%Y%m%d-%H%M%S")));
        if !path.exists() {
            return path;
        }
        at += chrono::Duration::seconds(1);
    }
}

fn file_info(path: &Path) -> Result<BackupFile> {
    let meta = std::fs::metadata(path)?;
    let created: chrono::DateTime<Local> = meta
        .modified()
        .map(chrono::DateTime::from)
        .unwrap_or_else(|_| Local::now());
    Ok(BackupFile {
        name: path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default(),
        path: path.to_string_lossy().to_string(),
        size_bytes: meta.len(),
        created_at: created.format(crate::util::DATETIME_FMT).to_string(),
    })
}

pub fn prune(dir: &Path, keep: usize) -> Result<()> {
    if keep == 0 {
        return Ok(());
    }
    let mut files = collect(dir)?;
    // The name carries the time it was made, which copying a file cannot change.
    files.sort_by(|a, b| b.name.cmp(&a.name));
    for f in files.into_iter().skip(keep) {
        let _ = std::fs::remove_file(&f.path);
    }
    Ok(())
}

fn collect(dir: &Path) -> Result<Vec<BackupFile>> {
    let mut out = Vec::new();
    if !dir.exists() {
        return Ok(out);
    }
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let ours = path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(is_backup_name);
        if ours && path.is_file() {
            out.push(file_info(&path)?);
        }
    }
    out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(out)
}

#[tauri::command]
pub fn list_backups(db: State<Db>) -> Result<Vec<BackupFile>> {
    let conn = with_conn!(db);
    let dir = backup_dir(&db, &conn)?;
    collect(&dir)
}

#[tauri::command]
pub fn create_backup(db: State<Db>, label: Option<String>) -> Result<BackupFile> {
    create_backup_inner(&db, label)
}

pub fn create_backup_inner(db: &Db, label: Option<String>) -> Result<BackupFile> {
    let conn = with_conn!(db);
    let dir = backup_dir(db, &conn)?;
    let slug = label
        .unwrap_or_default()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect::<String>();
    let label = match slug.trim_matches('-') {
        "" => String::new(),
        text => format!("-{text}"),
    };
    let target = free_name(&dir, &label);

    // VACUUM INTO writes a clean, consistent copy without stopping the app.
    conn.execute(
        "VACUUM INTO ?1",
        [target.to_string_lossy().to_string()],
    )?;

    let keep: usize = get_value(&conn, "auto_backup_keep")?
        .and_then(|v| v.parse().ok())
        .unwrap_or(10);
    prune(&dir, keep)?;

    crate::commands::log(&conn, "backup", None, "create", &target.to_string_lossy());
    file_info(&target)
}

/// Copy `source` to `staged` and prove it is a usable ClipFlow database, fully
/// migrated, before anything live is touched.
fn stage_restore(source: &Path, staged: &Path) -> Result<()> {
    let bad = |_| AppError::invalid("that file is not a ClipFlow backup");
    let conn = Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let version: i64 = conn
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(bad)?;
    let tables: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table'
                AND name IN ('settings', 'phases', 'playlists', 'content')",
            [],
            |r| r.get(0),
        )
        .map_err(bad)?;
    if tables != 4 || version < 1 {
        return Err(AppError::invalid("that file is not a ClipFlow backup"));
    }
    if version > crate::db::schema_version() {
        return Err(AppError::invalid(
            "that backup was made by a newer version of ClipFlow",
        ));
    }
    // Also folds in a -wal, should the file be another channel's live database.
    conn.execute("VACUUM INTO ?1", [staged.to_string_lossy().to_string()])?;
    drop(conn);

    let copy = crate::db::open_connection(staged)?;
    let check: String = copy.query_row("PRAGMA quick_check(1)", [], |r| r.get(0))?;
    if check != "ok" {
        return Err(AppError::invalid("that backup is damaged"));
    }
    copy.pragma_update(None, "journal_mode", "DELETE")?;
    copy.close().map_err(|(_, e)| AppError::Db(e))
}

fn remove_with_sides(path: &Path) {
    for suffix in ["", "-wal", "-shm", "-journal"] {
        let _ = std::fs::remove_file(format!("{}{suffix}", path.to_string_lossy()));
    }
}

/// Replace the live database with a backup. The backup is checked first, and
/// the current database is copied aside as `*-before-restore.db`, so a wrong
/// file changes nothing and a wrong choice can be undone.
#[tauri::command]
pub fn restore_backup(db: State<Db>, path: String) -> Result<String> {
    restore_backup_inner(&db, Path::new(&path))
}

pub fn restore_backup_inner(db: &Db, source: &Path) -> Result<String> {
    if !source.is_file() {
        return Err(AppError::not_found(format!(
            "backup file {}",
            source.display()
        )));
    }
    let mut guard = with_conn!(db);
    let live = db.file()?;

    let staged = live.with_extension("restoring");
    remove_with_sides(&staged);
    if let Err(err) = stage_restore(source, &staged) {
        remove_with_sides(&staged);
        return Err(err);
    }

    let swapped = (|| -> Result<PathBuf> {
        let safety = free_name(&backup_dir(db, &guard)?, "-before-restore");
        guard.execute("VACUUM INTO ?1", [safety.to_string_lossy().to_string()])?;

        // The lock and the backup folder belong to this channel on this
        // computer, not to whatever the backup happened to hold.
        let password = get_value(&guard, "password_hash")?.unwrap_or_default();
        let folder = get_value(&guard, "backup_dir")?.unwrap_or_default();

        // Close the live connection before swapping the file underneath it.
        let old = std::mem::replace(&mut *guard, Connection::open_in_memory()?);
        old.close().map_err(|(_, e)| AppError::Db(e))?;
        let renamed = std::fs::rename(&staged, &live);
        if renamed.is_ok() {
            for suffix in ["-wal", "-shm"] {
                let _ = std::fs::remove_file(format!("{}{suffix}", live.to_string_lossy()));
            }
        }
        // Reopened either way: a failed swap leaves the old file in place.
        *guard = crate::db::open_connection(&live)?;
        renamed?;
        put_value(&guard, "password_hash", &password)?;
        put_value(&guard, "backup_dir", &folder)?;
        Ok(safety)
    })();
    remove_with_sides(&staged);
    Ok(swapped?.to_string_lossy().to_string())
}

/// Delete one of this channel's backups - and nothing else on the disk.
#[tauri::command]
pub fn delete_backup(db: State<Db>, path: String) -> Result<()> {
    delete_backup_inner(&db, &path)
}

pub fn delete_backup_inner(db: &Db, path: &str) -> Result<()> {
    let conn = with_conn!(db);
    let known = collect(&backup_dir(db, &conn)?)?
        .into_iter()
        .any(|f| f.path == path);
    if !known {
        return Err(AppError::not_found("that backup"));
    }
    std::fs::remove_file(path)?;
    Ok(())
}

/// Run an automatic backup on launch, if enabled and one is due. "Due" is
/// measured from the newest automatic backup, so the chosen interval holds
/// even when the app is left running for days or opened several times a day.
#[tauri::command]
pub fn auto_backup(db: State<Db>) -> Result<Option<BackupFile>> {
    let (enabled, every_days) = {
        let conn = with_conn!(db);
        (
            get_value(&conn, "auto_backup_enabled")?.unwrap_or_else(|| "true".into()) == "true",
            get_value(&conn, "auto_backup_every_days")?
                .and_then(|v| v.parse::<i64>().ok())
                .unwrap_or(1)
                .max(1),
        )
    };
    if !enabled {
        return Ok(None);
    }
    {
        let conn = with_conn!(db);
        let dir = backup_dir(&db, &conn)?;
        let newest = collect(&dir)?
            .into_iter()
            .filter(|f| f.name.ends_with("-auto.db"))
            .map(|f| f.created_at)
            .max();
        if let Some(stamp) = newest {
            if let Ok(when) =
                chrono::NaiveDateTime::parse_from_str(&stamp, crate::util::DATETIME_FMT)
            {
                if Local::now().naive_local() - when < chrono::Duration::days(every_days) {
                    return Ok(None);
                }
            }
        }
    }
    create_backup(db, Some("auto".into())).map(Some)
}
