use rusqlite::{params, Connection, OptionalExtension, Row};
use tauri::State;

use crate::commands::log;
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::{Series, SeriesInput, TitleIdea, TitleIdeaBulkInput, TitleIdeaInput};
use crate::util::now_iso;
use crate::with_conn;

const SELECT_SERIES: &str = "SELECT s.*,
        (SELECT COUNT(*) FROM content c
          WHERE c.series_id = s.id AND c.archived = 0) AS content_count,
        (SELECT COUNT(*) FROM content c
          WHERE c.series_id = s.id AND c.archived = 0
            AND c.status IN ('scheduled','published')) AS uploaded_count,
        (SELECT COALESCE(MAX(c.series_number), 0) + 1 FROM content c
          WHERE c.series_id = s.id) AS next_number,
        (SELECT COUNT(*) FROM title_ideas t WHERE t.series_id = s.id) AS ideas_total,
        (SELECT COUNT(*) FROM title_ideas t
          WHERE t.series_id = s.id AND t.used_at IS NULL) AS ideas_unused
   FROM series s";

fn map_series(row: &Row) -> rusqlite::Result<Series> {
    Ok(Series {
        id: row.get("id")?,
        name: row.get("name")?,
        number_label: row.get("number_label")?,
        description: row.get("description")?,
        color: row.get("color")?,
        sort_order: row.get("sort_order")?,
        archived: row.get::<_, i64>("archived")? != 0,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        content_count: row.get("content_count")?,
        uploaded_count: row.get("uploaded_count")?,
        next_number: row.get("next_number")?,
        ideas_total: row.get("ideas_total")?,
        ideas_unused: row.get("ideas_unused")?,
    })
}

pub fn get_series(conn: &Connection, id: i64) -> Result<Series> {
    conn.query_row(&format!("{SELECT_SERIES} WHERE s.id = ?1"), [id], map_series)
        .optional()?
        .ok_or_else(|| AppError::not_found(format!("series {id}")))
}

pub fn list_series_inner(conn: &Connection, include_archived: bool) -> Result<Vec<Series>> {
    let sql = if include_archived {
        format!("{SELECT_SERIES} ORDER BY s.sort_order, s.name COLLATE NOCASE")
    } else {
        format!("{SELECT_SERIES} WHERE s.archived = 0 ORDER BY s.sort_order, s.name COLLATE NOCASE")
    };
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map([], map_series)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

/// The next free number within a series.
pub fn next_series_number_inner(conn: &Connection, series_id: i64) -> Result<i64> {
    let max: Option<i64> = conn.query_row(
        "SELECT MAX(series_number) FROM content WHERE series_id = ?1",
        [series_id],
        |r| r.get(0),
    )?;
    Ok(max.unwrap_or(0) + 1)
}

/// "Barricade #012" — the label a series item carries in titles and descriptions.
pub fn series_label(conn: &Connection, series_id: i64, number: Option<i64>) -> Result<String> {
    let (name, label): (String, String) = conn.query_row(
        "SELECT name, number_label FROM series WHERE id = ?1",
        [series_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let prefix = if label.trim().is_empty() { name } else { label };
    Ok(match number {
        Some(n) => format!("{prefix} #{n:03}"),
        None => prefix,
    })
}

pub fn create_series_inner(conn: &Connection, input: &SeriesInput) -> Result<i64> {
    if input.name.trim().is_empty() {
        return Err(AppError::invalid("series name is required"));
    }
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM series WHERE name = ?1 COLLATE NOCASE",
        [input.name.trim()],
        |r| r.get(0),
    )?;
    if exists > 0 {
        return Err(AppError::conflict(format!(
            "a series named '{}' already exists",
            input.name.trim()
        )));
    }
    let next_order: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM series",
        [],
        |r| r.get(0),
    )?;
    let now = now_iso();
    let label = if input.number_label.trim().is_empty() {
        input.name.trim()
    } else {
        input.number_label.trim()
    };
    conn.execute(
        "INSERT INTO series (name, number_label, description, color,
                             sort_order, archived, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,0,?6,?6)",
        params![
            input.name.trim(),
            label,
            input.description,
            input.color,
            next_order,
            now
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

// ------------------------------------------------------------- commands

#[tauri::command]
pub fn list_series(db: State<Db>, include_archived: Option<bool>) -> Result<Vec<Series>> {
    let conn = with_conn!(db);
    list_series_inner(&conn, include_archived.unwrap_or(false))
}

#[tauri::command]
pub fn create_series(db: State<Db>, input: SeriesInput) -> Result<Series> {
    let conn = with_conn!(db);
    let id = create_series_inner(&conn, &input)?;
    log(&conn, "series", Some(id), "create", &input.name);
    get_series(&conn, id)
}

#[tauri::command]
pub fn update_series(db: State<Db>, id: i64, input: SeriesInput) -> Result<Series> {
    if input.name.trim().is_empty() {
        return Err(AppError::invalid("series name is required"));
    }
    let conn = with_conn!(db);
    let clash: i64 = conn.query_row(
        "SELECT COUNT(*) FROM series WHERE name = ?1 COLLATE NOCASE AND id <> ?2",
        params![input.name.trim(), id],
        |r| r.get(0),
    )?;
    if clash > 0 {
        return Err(AppError::conflict(format!(
            "a series named '{}' already exists",
            input.name.trim()
        )));
    }
    let label = if input.number_label.trim().is_empty() {
        input.name.trim()
    } else {
        input.number_label.trim()
    };
    let changed = conn.execute(
        "UPDATE series SET name=?2, number_label=?3, description=?4,
                color=?5, updated_at=?6
          WHERE id=?1",
        params![
            id,
            input.name.trim(),
            label,
            input.description,
            input.color,
            now_iso()
        ],
    )?;
    if changed == 0 {
        return Err(AppError::not_found(format!("series {id}")));
    }
    log(&conn, "series", Some(id), "update", &input.name);
    get_series(&conn, id)
}

#[tauri::command]
pub fn set_series_archived(db: State<Db>, id: i64, archived: bool) -> Result<Series> {
    let conn = with_conn!(db);
    conn.execute(
        "UPDATE series SET archived=?2, updated_at=?3 WHERE id=?1",
        params![id, archived as i64, now_iso()],
    )?;
    get_series(&conn, id)
}

#[tauri::command]
pub fn delete_series(db: State<Db>, id: i64) -> Result<()> {
    let conn = with_conn!(db);
    let changed = conn.execute("DELETE FROM series WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::not_found(format!("series {id}")));
    }
    log(&conn, "series", Some(id), "delete", "");
    Ok(())
}

#[tauri::command]
pub fn next_series_number(db: State<Db>, series_id: i64) -> Result<i64> {
    let conn = with_conn!(db);
    next_series_number_inner(&conn, series_id)
}

// --------------------------------------------------------- title ideas

fn map_idea(row: &Row) -> rusqlite::Result<TitleIdea> {
    Ok(TitleIdea {
        id: row.get("id")?,
        series_id: row.get("series_id")?,
        body: row.get("body")?,
        used_at: row.get("used_at")?,
        used_by_content_id: row.get("used_by_content_id")?,
        sort_order: row.get("sort_order")?,
    })
}

#[tauri::command]
pub fn list_title_ideas(
    db: State<Db>,
    series_id: Option<i64>,
    only_unused: Option<bool>,
) -> Result<Vec<TitleIdea>> {
    let conn = with_conn!(db);
    list_title_ideas_inner(&conn, series_id, only_unused)
}

pub fn list_title_ideas_inner(
    conn: &Connection,
    series_id: Option<i64>,
    only_unused: Option<bool>,
) -> Result<Vec<TitleIdea>> {
    let mut sql = String::from("SELECT * FROM title_ideas WHERE 1=1");
    if series_id.is_some() {
        sql.push_str(" AND series_id = ?1");
    }
    if only_unused.unwrap_or(false) {
        sql.push_str(" AND used_at IS NULL");
    }
    sql.push_str(" ORDER BY sort_order, id");

    let mut stmt = conn.prepare(&sql)?;
    let rows = match series_id {
        Some(sid) => stmt.query_map([sid], map_idea)?.collect::<rusqlite::Result<Vec<_>>>()?,
        None => stmt.query_map([], map_idea)?.collect::<rusqlite::Result<Vec<_>>>()?,
    };
    Ok(rows)
}

pub fn add_title_ideas_inner(
    conn: &Connection,
    series_id: Option<i64>,
    bodies: &[String],
) -> Result<i64> {
    let now = now_iso();
    let mut next_order: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM title_ideas",
        [],
        |r| r.get(0),
    )?;
    let mut added = 0;
    for body in bodies {
        let text = body.trim();
        if text.is_empty() {
            continue;
        }
        // Skip duplicates within the same series so pasted lists stay clean.
        let dup: i64 = match series_id {
            Some(sid) => conn.query_row(
                "SELECT COUNT(*) FROM title_ideas WHERE series_id = ?1 AND body = ?2 COLLATE NOCASE",
                params![sid, text],
                |r| r.get(0),
            )?,
            None => conn.query_row(
                "SELECT COUNT(*) FROM title_ideas WHERE series_id IS NULL AND body = ?1 COLLATE NOCASE",
                [text],
                |r| r.get(0),
            )?,
        };
        if dup > 0 {
            continue;
        }
        conn.execute(
            "INSERT INTO title_ideas (series_id, body, sort_order, created_at)
             VALUES (?1,?2,?3,?4)",
            params![series_id, text, next_order, now],
        )?;
        next_order += 1;
        added += 1;
    }
    Ok(added)
}

#[tauri::command]
pub fn add_title_idea(db: State<Db>, input: TitleIdeaInput) -> Result<i64> {
    let conn = with_conn!(db);
    add_title_ideas_inner(&conn, input.series_id, &[input.body])
}

#[tauri::command]
pub fn add_title_ideas(db: State<Db>, input: TitleIdeaBulkInput) -> Result<i64> {
    let conn = with_conn!(db);
    let n = add_title_ideas_inner(&conn, input.series_id, &input.bodies)?;
    log(&conn, "title_idea", None, "bulk_add", &format!("{n} idea(s)"));
    Ok(n)
}

/// Record a title that was written by hand straight into the bank, already
/// spent. Keeps the bank a complete record of what a series has been called,
/// not just the ideas that were waiting there first. Existing titles are
/// left alone rather than duplicated.
#[tauri::command]
pub fn add_used_title_idea(
    db: State<Db>,
    series_id: i64,
    body: String,
    content_id: Option<i64>,
) -> Result<()> {
    let conn = with_conn!(db);
    add_used_title_idea_inner(&conn, series_id, &body, content_id)
}

pub fn add_used_title_idea_inner(
    conn: &Connection,
    series_id: i64,
    body: &str,
    content_id: Option<i64>,
) -> Result<()> {
    let text = body.trim();
    if text.is_empty() {
        return Ok(());
    }
    // The title it took from this bank may read differently once its number is
    // filled in. That is still the same title.
    let has_one: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM title_ideas
                         WHERE series_id = ?1 AND used_by_content_id = ?2)",
        params![series_id, content_id],
        |r| r.get(0),
    )?;
    if has_one {
        return Ok(());
    }
    let existing: Option<(i64, Option<i64>)> = conn
        .query_row(
            "SELECT id, used_by_content_id FROM title_ideas
              WHERE series_id = ?1 AND body = ?2 COLLATE NOCASE",
            params![series_id, text],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;

    let id = match existing {
        // Whoever took it first keeps it, or deleting this item would free a
        // title that is still in use.
        Some((_, Some(_))) => return Ok(()),
        Some((id, None)) => id,
        None => {
            let added = add_title_ideas_inner(conn, Some(series_id), &[text.to_string()])?;
            if added == 0 {
                return Ok(());
            }
            let id = conn.last_insert_rowid();
            conn.execute("UPDATE title_ideas SET typed = 1 WHERE id = ?1", [id])?;
            id
        }
    };
    set_idea_used(conn, id, content_id)
}

/// After an edit: titles this item holds but no longer carries. Ones from the
/// bank go back to it, ones that were only ever typed here disappear.
pub fn release_outdated_ideas(
    conn: &Connection,
    content_id: i64,
    series_id: Option<i64>,
    title: &str,
    claimed: Option<i64>,
) -> Result<()> {
    let stale = "used_by_content_id = ?1 AND id IS NOT ?2
                 AND (?2 IS NOT NULL OR series_id IS NOT ?3 OR body <> ?4 COLLATE NOCASE)";
    let args = params![content_id, claimed, series_id, title.trim()];
    conn.execute(
        &format!("DELETE FROM title_ideas WHERE typed = 1 AND {stale}"),
        args,
    )?;
    conn.execute(
        &format!("UPDATE title_ideas SET used_at = NULL, used_by_content_id = NULL WHERE {stale}"),
        args,
    )?;
    Ok(())
}

/// Reword one idea in place. Its used/unused state is untouched.
#[tauri::command]
pub fn update_title_idea(db: State<Db>, id: i64, body: String) -> Result<()> {
    let text = body.trim();
    if text.is_empty() {
        return Err(AppError::invalid("a title cannot be blank"));
    }
    let conn = with_conn!(db);
    let series_id: Option<i64> =
        conn.query_row("SELECT series_id FROM title_ideas WHERE id = ?1", [id], |r| {
            r.get(0)
        })
        .optional()?
        .ok_or_else(|| AppError::not_found(format!("title idea {id}")))?;

    // The same title twice in one bank is always a mistake.
    let dup: i64 = match series_id {
        Some(sid) => conn.query_row(
            "SELECT COUNT(*) FROM title_ideas
              WHERE series_id = ?1 AND body = ?2 COLLATE NOCASE AND id <> ?3",
            params![sid, text, id],
            |r| r.get(0),
        )?,
        None => conn.query_row(
            "SELECT COUNT(*) FROM title_ideas
              WHERE series_id IS NULL AND body = ?1 COLLATE NOCASE AND id <> ?2",
            params![text, id],
            |r| r.get(0),
        )?,
    };
    if dup > 0 {
        return Err(AppError::conflict("that title is already in this bank"));
    }

    conn.execute("UPDATE title_ideas SET body = ?2 WHERE id = ?1", params![id, text])?;
    Ok(())
}

#[tauri::command]
pub fn delete_title_idea(db: State<Db>, id: i64) -> Result<()> {
    let conn = with_conn!(db);
    conn.execute("DELETE FROM title_ideas WHERE id = ?1", [id])?;
    Ok(())
}

/// Mark an idea used (optionally linking the content that took it), or free it again.
pub fn set_idea_used(conn: &Connection, id: i64, content_id: Option<i64>) -> Result<()> {
    conn.execute(
        "UPDATE title_ideas SET used_at = ?2, used_by_content_id = ?3 WHERE id = ?1",
        params![id, now_iso(), content_id],
    )?;
    Ok(())
}

#[tauri::command]
pub fn set_title_idea_used(db: State<Db>, id: i64, used: bool) -> Result<()> {
    let conn = with_conn!(db);
    if used {
        set_idea_used(&conn, id, None)
    } else {
        conn.execute(
            "UPDATE title_ideas SET used_at = NULL, used_by_content_id = NULL WHERE id = ?1",
            [id],
        )?;
        Ok(())
    }
}

/// Release every idea claimed by the given content ids (used before deletion).
pub fn release_ideas_for(conn: &Connection, content_ids: &[i64]) -> Result<()> {
    for id in content_ids {
        conn.execute(
            "UPDATE title_ideas SET used_at = NULL, used_by_content_id = NULL
              WHERE used_by_content_id = ?1",
            [id],
        )?;
    }
    Ok(())
}
