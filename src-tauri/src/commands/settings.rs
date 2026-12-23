use std::collections::HashMap;

use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use tauri::State;

use crate::db::Db;
use crate::error::{AppError, Result};
use crate::util::now_iso;
use crate::with_conn;

pub fn get_value(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
            r.get::<_, String>(0)
        })
        .optional()?)
}

pub fn put_value(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value, now_iso()],
    )?;
    Ok(())
}

fn hash_password(password: &str, salt: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b"::");
    hasher.update(password.as_bytes());
    let digest = hasher.finalize();
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    format!("{salt}${hex}")
}

#[tauri::command]
pub fn get_settings(db: State<Db>) -> Result<HashMap<String, String>> {
    let conn = with_conn!(db);
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let mut map = HashMap::new();
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    for row in rows {
        let (k, v) = row?;
        map.insert(k, v);
    }
    // Never hand the password hash to the UI — only whether one is set.
    let password_set = map
        .remove("password_hash")
        .map(|h| !h.is_empty())
        .unwrap_or(false);
    map.insert("password_set".into(), password_set.to_string());
    Ok(map)
}

#[tauri::command]
pub fn set_setting(db: State<Db>, key: String, value: String) -> Result<()> {
    if key == "password_hash" {
        return Err(AppError::invalid("use set_password to change the password"));
    }
    let conn = with_conn!(db);
    put_value(&conn, &key, &value)
}

#[tauri::command]
pub fn set_settings(db: State<Db>, values: HashMap<String, String>) -> Result<()> {
    let mut conn = with_conn!(db);
    let tx = conn.transaction()?;
    for (k, v) in values {
        if k == "password_hash" {
            continue;
        }
        tx.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![k, v, now_iso()],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn has_password(db: State<Db>) -> Result<bool> {
    let conn = with_conn!(db);
    Ok(get_value(&conn, "password_hash")?
        .map(|h| !h.is_empty())
        .unwrap_or(false))
}

#[tauri::command]
pub fn verify_password(db: State<Db>, password: String) -> Result<bool> {
    let conn = with_conn!(db);
    let stored = get_value(&conn, "password_hash")?.unwrap_or_default();
    if stored.is_empty() {
        return Ok(true);
    }
    Ok(password_matches(&stored, &password))
}

pub fn password_matches(stored: &str, password: &str) -> bool {
    let salt = stored.split('$').next().unwrap_or("");
    hash_password(password, salt) == stored
}

#[tauri::command]
pub fn set_password(
    db: State<Db>,
    current: Option<String>,
    new_password: String,
) -> Result<()> {
    let conn = with_conn!(db);
    set_password_inner(&conn, current.as_deref(), &new_password)
}

pub fn set_password_inner(
    conn: &Connection,
    current: Option<&str>,
    new_password: &str,
) -> Result<()> {
    let stored = get_value(conn, "password_hash")?.unwrap_or_default();
    if !stored.is_empty() {
        let ok = current.is_some_and(|c| password_matches(&stored, c));
        if !ok {
            return Err(AppError::invalid("current password is incorrect"));
        }
    }
    if new_password.is_empty() {
        put_value(conn, "password_hash", "")?;
        return Ok(());
    }
    if new_password.len() < 4 {
        return Err(AppError::invalid("password must be at least 4 characters"));
    }
    let salt = uuid::Uuid::new_v4().simple().to_string();
    put_value(conn, "password_hash", &hash_password(new_password, &salt))
}

#[tauri::command]
pub fn database_path(db: State<Db>) -> Result<String> {
    Ok(db.file()?.to_string_lossy().to_string())
}

#[tauri::command]
pub fn recent_activity(db: State<Db>, limit: Option<i64>) -> Result<Vec<serde_json::Value>> {
    let conn = with_conn!(db);
    let mut stmt = conn.prepare(
        "SELECT entity, entity_id, action, detail, created_at
           FROM activity_log ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit.unwrap_or(50).clamp(1, 500)], |r| {
        Ok(serde_json::json!({
            "entity":    r.get::<_, String>(0)?,
            "entityId":  r.get::<_, Option<i64>>(1)?,
            "action":    r.get::<_, String>(2)?,
            "detail":    r.get::<_, String>(3)?,
            "createdAt": r.get::<_, String>(4)?,
        }))
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}
