use std::path::{Path, PathBuf};

use chrono::Local;
use rusqlite::Connection;
use tauri::State;

use crate::commands::settings::get_value;
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::BackupFile;
use crate::with_conn;

/// Where backups live: the configured folder, else `backups/` beside the DB.
fn backup_dir(db: &Db, conn: &Connection) -> Result<PathBuf> {
    let configured = get_value(conn, "backup_dir")?.unwrap_or_default();
    let dir = if configured.trim().is_empty() {
        db.file()?
            .parent()
            .map(|p| p.join("backups"))
            .ok_or_else(|| AppError::invalid("database path has no parent directory"))?
    } else {
        PathBuf::from(configured)
    };
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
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

fn prune(dir: &Path, keep: usize) -> Result<()> {
    if keep == 0 {
        return Ok(());
    }
    let mut files = collect(dir)?;
    files.sort_by(|a, b| b.created_at.cmp(&a.created_at));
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
        if path.extension().and_then(|e| e.to_str()) == Some("db") {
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
    let conn = with_conn!(db);
    let dir = backup_dir(&db, &conn)?;
    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let slug = label
        .unwrap_or_default()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect::<String>();
    let name = if slug.trim_matches('-').is_empty() {
        format!("clipflow-{stamp}.db")
    } else {
        format!("clipflow-{stamp}-{}.db", slug.trim_matches('-'))
    };
    let target = dir.join(&name);

    // VACUUM INTO writes a clean, consistent copy without stopping the app.
    conn.execute(
        "VACUUM INTO ?1",
        [target.to_string_lossy().to_string()],
    )?;

    let keep: usize = get_value(&conn, "auto_backup_keep")?
        .and_then(|v| v.parse().ok())
        .unwrap_or(10);
    prune(&dir, keep)?;

    crate::commands::log(&conn, "backup", None, "create", &name);
    file_info(&target)
}

/// Replace the live database with a backup. The current database is first
/// copied aside as `*-before-restore.db` so a bad restore is recoverable.
#[tauri::command]
pub fn restore_backup(db: State<Db>, path: String) -> Result<String> {
    let source = PathBuf::from(&path);
    if !source.exists() {
        return Err(AppError::not_found(format!("backup file {path}")));
    }

    if !db.is_open() {
        return Err(AppError::invalid("no channel is open — pick one first"));
    }
    let live = db.file()?;
    let mut guard = db
        .conn
        .lock()
        .map_err(|_| AppError::invalid("database lock poisoned"))?;

    let dir = {
        let configured = get_value(&guard, "backup_dir")?.unwrap_or_default();
        if configured.trim().is_empty() {
            live.parent()
                .map(|p| p.join("backups"))
                .ok_or_else(|| AppError::invalid("database path has no parent directory"))?
        } else {
            PathBuf::from(configured)
        }
    };
    std::fs::create_dir_all(&dir)?;

    let safety = dir.join(format!(
        "clipflow-{}-before-restore.db",
        Local::now().format("%Y%m%d-%H%M%S")
    ));
    guard.execute("VACUUM INTO ?1", [safety.to_string_lossy().to_string()])?;

    // Close the live connection before swapping the file underneath it.
    let placeholder = Connection::open_in_memory()?;
    let old = std::mem::replace(&mut *guard, placeholder);
    old.close().map_err(|(_, e)| AppError::Db(e))?;

    for suffix in ["-wal", "-shm"] {
        let side = PathBuf::from(format!("{}{suffix}", live.to_string_lossy()));
        let _ = std::fs::remove_file(side);
    }
    std::fs::copy(&source, &live)?;

    // Migrates on the way in, so a backup taken by an older build still works.
    *guard = crate::db::open_connection(&live)?;

    Ok(safety.to_string_lossy().to_string())
}

#[tauri::command]
pub fn delete_backup(path: String) -> Result<()> {
    std::fs::remove_file(PathBuf::from(path))?;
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
