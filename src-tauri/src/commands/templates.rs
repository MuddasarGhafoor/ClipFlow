use rusqlite::{params, Connection, OptionalExtension, Row};
use tauri::State;

use crate::commands::{log, validate_one_of};
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::{Template, TemplateInput};
use crate::util::now_iso;
use crate::with_conn;

/// Descriptions and tags. Title banks live on a series, not here.
pub const TEMPLATE_KINDS: [&str; 2] = ["description", "tags"];

fn map_template(row: &Row) -> rusqlite::Result<Template> {
    Ok(Template {
        id: row.get("id")?,
        name: row.get("name")?,
        kind: row.get("kind")?,
        body: row.get("body")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

fn get_template(conn: &Connection, id: i64) -> Result<Template> {
    conn.query_row("SELECT * FROM templates WHERE id = ?1", [id], map_template)
        .optional()?
        .ok_or_else(|| AppError::not_found(format!("template {id}")))
}

fn validate(input: &TemplateInput) -> Result<()> {
    if input.name.trim().is_empty() {
        return Err(AppError::invalid("template name is required"));
    }
    validate_one_of(&input.kind, &TEMPLATE_KINDS, "template kind")?;
    Ok(())
}

pub fn insert_template(conn: &Connection, input: &TemplateInput) -> Result<i64> {
    validate(input)?;
    let now = now_iso();
    conn.execute(
        "INSERT INTO templates (name, kind, body, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?4)",
        params![input.name.trim(), input.kind, input.body, now],
    )?;
    Ok(conn.last_insert_rowid())
}

#[tauri::command]
pub fn list_templates(db: State<Db>, kind: Option<String>) -> Result<Vec<Template>> {
    let conn = with_conn!(db);
    list_templates_inner(&conn, kind)
}

pub fn list_templates_inner(conn: &Connection, kind: Option<String>) -> Result<Vec<Template>> {
    let (sql, args): (&str, Vec<String>) = match kind.filter(|k| !k.is_empty()) {
        Some(k) => (
            "SELECT * FROM templates WHERE kind = ?1 ORDER BY name COLLATE NOCASE",
            vec![k],
        ),
        None => (
            "SELECT * FROM templates ORDER BY kind, name COLLATE NOCASE",
            vec![],
        ),
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(args), map_template)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn create_template(db: State<Db>, input: TemplateInput) -> Result<Template> {
    let conn = with_conn!(db);
    let id = insert_template(&conn, &input)?;
    log(&conn, "template", Some(id), "create", &input.name);
    get_template(&conn, id)
}

#[tauri::command]
pub fn update_template(db: State<Db>, id: i64, input: TemplateInput) -> Result<Template> {
    validate(&input)?;
    let conn = with_conn!(db);
    let changed = conn.execute(
        "UPDATE templates SET name=?2, kind=?3, body=?4, updated_at=?5 WHERE id=?1",
        params![id, input.name.trim(), input.kind, input.body, now_iso()],
    )?;
    if changed == 0 {
        return Err(AppError::not_found(format!("template {id}")));
    }
    log(&conn, "template", Some(id), "update", &input.name);
    get_template(&conn, id)
}

#[tauri::command]
pub fn delete_template(db: State<Db>, id: i64) -> Result<()> {
    let conn = with_conn!(db);
    let changed = conn.execute("DELETE FROM templates WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::not_found(format!("template {id}")));
    }
    log(&conn, "template", Some(id), "delete", "");
    Ok(())
}
