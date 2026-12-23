use rusqlite::types::ToSql;
use rusqlite::{params, Connection, OptionalExtension, Row};
use tauri::State;

use crate::commands::{log, validate_one_of, ALL_STATUSES};
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::{
    BulkContentItem, BulkPatch, CalendarDay, Content, ContentFilter, ContentInput, ContentPage,
};
use crate::util::{fmt_date, now_iso, parse_date, parse_time, render_template, split_tags, today_str};
use crate::with_conn;

pub const CONTENT_TYPES: [&str; 2] = ["short", "video"];

/// Position within a phase or playlist is not stored - it is counted in date
/// order each time, so moving an item never leaves a gap behind.
const SELECT_CONTENT: &str = "SELECT c.*,
        p.name  AS phase_name,
        pl.title AS playlist_title,
        s.name  AS series_name,
        CASE WHEN c.series_id IS NULL THEN NULL
             ELSE CASE WHEN TRIM(s.number_label) = '' THEN s.name ELSE s.number_label END
                  || CASE WHEN c.series_number IS NULL THEN ''
                          ELSE ' #' || printf('%03d', c.series_number) END
        END AS series_label,
        CASE WHEN c.phase_id IS NULL THEN NULL ELSE (
            SELECT COUNT(*) FROM content c2 WHERE c2.phase_id = c.phase_id
               AND (COALESCE(c2.planned_date,'9999'), COALESCE(c2.planned_time,'99'), c2.id)
                <= (COALESCE(c.planned_date,'9999'),  COALESCE(c.planned_time,'99'),  c.id)
        ) END AS phase_number,
        CASE WHEN c.playlist_id IS NULL THEN NULL ELSE (
            SELECT COUNT(*) FROM content c3 WHERE c3.playlist_id = c.playlist_id
               AND (COALESCE(c3.planned_date,'9999'), COALESCE(c3.planned_time,'99'), c3.id)
                <= (COALESCE(c.planned_date,'9999'),  COALESCE(c.planned_time,'99'),  c.id)
        ) END AS playlist_number
     FROM content c
     LEFT JOIN phases p     ON p.id  = c.phase_id
     LEFT JOIN playlists pl ON pl.id = c.playlist_id
     LEFT JOIN series s     ON s.id  = c.series_id";

pub fn map_content(row: &Row) -> rusqlite::Result<Content> {
    Ok(Content {
        id: row.get("id")?,
        content_number: row.get("content_number")?,
        content_type: row.get("content_type")?,
        title: row.get("title")?,
        description: row.get("description")?,
        tags: row.get("tags")?,
        phase_id: row.get("phase_id")?,
        playlist_id: row.get("playlist_id")?,
        status: row.get("status")?,
        planned_date: row.get("planned_date")?,
        planned_time: row.get("planned_time")?,
        uploaded_at: row.get("uploaded_at")?,
        video_url: row.get("video_url")?,
        notes: row.get("notes")?,
        series_id: row.get("series_id")?,
        series_number: row.get("series_number")?,
        archived: row.get::<_, i64>("archived")? != 0,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        phase_name: row.get("phase_name").ok(),
        playlist_title: row.get("playlist_title").ok(),
        series_name: row.get("series_name").ok(),
        series_label: row.get("series_label").ok(),
        phase_number: row.get("phase_number").ok(),
        playlist_number: row.get("playlist_number").ok(),
    })
}

// ------------------------------------------------------------- numbering

/// Next free number for a content type, honouring the configured start value
/// and never colliding with an existing number.
pub fn next_number(conn: &Connection, content_type: &str) -> Result<i64> {
    let key = if content_type == "video" {
        "videos_number_start"
    } else {
        "shorts_number_start"
    };
    let start: i64 = conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
            r.get::<_, String>(0)
        })
        .optional()?
        .and_then(|v| v.parse().ok())
        .unwrap_or(1);

    let max: Option<i64> = conn.query_row(
        "SELECT MAX(content_number) FROM content WHERE content_type = ?1",
        [content_type],
        |r| r.get(0),
    )?;
    Ok(match max {
        Some(m) if m >= start => m + 1,
        _ => start,
    })
}

fn number_taken(conn: &Connection, content_type: &str, number: i64, except: Option<i64>) -> Result<bool> {
    let taken: i64 = match except {
        Some(id) => conn.query_row(
            "SELECT COUNT(*) FROM content WHERE content_type=?1 AND content_number=?2 AND id<>?3",
            params![content_type, number, id],
            |r| r.get(0),
        )?,
        None => conn.query_row(
            "SELECT COUNT(*) FROM content WHERE content_type=?1 AND content_number=?2",
            params![content_type, number],
            |r| r.get(0),
        )?,
    };
    Ok(taken > 0)
}

// -------------------------------------------------------------- templates

/// Fill in the `{number}`, `{title}`, `{series}`, `{phase}` and `{type}` an
/// item's texts still carry. In a series the number is the one it has there.
/// Whatever the item does not have yet stays as it is, and is filled in by the
/// save that adds it.
#[allow(clippy::too_many_arguments)]
fn fill_in(
    conn: &Connection,
    title: &mut String,
    description: &mut String,
    tags: &mut String,
    content_type: &str,
    content_number: i64,
    series: Option<i64>,
    series_number: Option<i64>,
    phase: Option<i64>,
) -> Result<()> {
    if ![&*title, &*description, &*tags].iter().any(|t| t.contains('{')) {
        return Ok(());
    }
    let name = |table: &str, id: Option<i64>| -> Result<String> {
        let sql = format!("SELECT name FROM {table} WHERE id = ?1");
        Ok(conn
            .query_row(&sql, [id], |r| r.get(0))
            .optional()?
            .unwrap_or_default())
    };
    let kind = if content_type == "video" { "Video" } else { "Short" };
    let mut vars = vec![
        ("number", series_number.unwrap_or(content_number).to_string()),
        ("series", name("series", series)?),
        ("phase", name("phases", phase)?),
        ("type", kind.to_string()),
    ];
    *title = render_template(title, &vars);
    vars.push(("title", title.clone()));
    *description = render_template(description, &vars);
    *tags = render_template(tags, &vars);
    Ok(())
}

// ----------------------------------------------------------------- reads

fn build_filter(filter: &ContentFilter) -> (String, Vec<Box<dyn ToSql>>) {
    let mut where_parts: Vec<String> = Vec::new();
    let mut args: Vec<Box<dyn ToSql>> = Vec::new();

    if filter.only_archived {
        where_parts.push("c.archived = 1".into());
    } else if !filter.include_archived {
        where_parts.push("c.archived = 0".into());
    }

    // One box, every field: whatever is typed is matched against the item's
    // own text and against the names of everything it belongs to.
    if let Some(search) = filter.search.as_ref().filter(|s| !s.trim().is_empty()) {
        let like = format!("%{}%", search.trim());
        where_parts.push(String::from(
            "(c.title LIKE ?  OR c.description LIKE ? OR c.tags LIKE ?
              OR c.notes LIKE ? OR CAST(c.content_number AS TEXT) LIKE ?
              OR CAST(c.series_number AS TEXT) LIKE ?
              OR EXISTS (SELECT 1 FROM series s2
                          WHERE s2.id = c.series_id
                            AND (s2.name LIKE ? OR s2.number_label LIKE ?))
              OR EXISTS (SELECT 1 FROM playlists p2
                          WHERE p2.id = c.playlist_id AND p2.title LIKE ?)
              OR EXISTS (SELECT 1 FROM phases p3
                          WHERE p3.id = c.phase_id AND p3.name LIKE ?))",
        ));
        for _ in 0..10 {
            args.push(Box::new(like.clone()));
        }
    }
    if let Some(v) = filter.phase_id {
        if v < 0 {
            where_parts.push("c.phase_id IS NULL".into());
        } else {
            where_parts.push("c.phase_id = ?".into());
            args.push(Box::new(v));
        }
    }
    if let Some(v) = filter.playlist_id {
        if v < 0 {
            where_parts.push("c.playlist_id IS NULL".into());
        } else {
            where_parts.push("c.playlist_id = ?".into());
            args.push(Box::new(v));
        }
    }
    if let Some(v) = filter.content_type.as_ref().filter(|s| !s.is_empty()) {
        where_parts.push("c.content_type = ?".into());
        args.push(Box::new(v.clone()));
    }
    if let Some(list) = filter.statuses.as_ref().filter(|l| !l.is_empty()) {
        where_parts.push(format!(
            "c.status IN ({})",
            crate::commands::placeholders(list.len())
        ));
        for s in list {
            args.push(Box::new(s.clone()));
        }
    }
    if let Some(v) = filter.date_from.as_ref().filter(|s| !s.is_empty()) {
        where_parts.push("c.planned_date >= ?".into());
        args.push(Box::new(v.clone()));
    }
    if let Some(v) = filter.date_to.as_ref().filter(|s| !s.is_empty()) {
        where_parts.push("c.planned_date <= ?".into());
        args.push(Box::new(v.clone()));
    }
    if let Some(v) = filter.series_id {
        if v < 0 {
            where_parts.push("c.series_id IS NULL".into());
        } else {
            where_parts.push("c.series_id = ?".into());
            args.push(Box::new(v));
        }
    }

    let clause = if where_parts.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", where_parts.join(" AND "))
    };
    (clause, args)
}

fn order_clause(filter: &ContentFilter) -> String {
    let col = match filter.sort_by.as_deref().unwrap_or("planned") {
        "number" => "c.content_number",
        "title" => "c.title",
        "status" => "c.status",
        "type" => "c.content_type",
        "created" => "c.created_at",
        "updated" => "c.updated_at",
        _ => "c.planned_date",
    };
    let dir = match filter.sort_dir.as_deref().unwrap_or("asc") {
        "desc" => "DESC",
        _ => "ASC",
    };
    if col == "c.planned_date" {
        // NULL dates sort last in both directions; time breaks the tie.
        format!("ORDER BY c.planned_date IS NULL, c.planned_date {dir}, c.planned_time {dir}, c.content_number {dir}")
    } else {
        format!("ORDER BY {col} {dir}, c.id {dir}")
    }
}

pub fn query_content(conn: &Connection, filter: &ContentFilter) -> Result<ContentPage> {
    let (clause, args) = build_filter(filter);
    let arg_refs: Vec<&dyn ToSql> = args.iter().map(|b| b.as_ref()).collect();

    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM content c{clause}"),
        arg_refs.as_slice(),
        |r| r.get(0),
    )?;

    let limit = filter.limit.unwrap_or(500).clamp(1, 5000);
    let offset = filter.offset.unwrap_or(0).max(0);
    let sql = format!(
        "{SELECT_CONTENT}{clause} {} LIMIT {limit} OFFSET {offset}",
        order_clause(filter)
    );
    let mut stmt = conn.prepare(&sql)?;
    let items = stmt
        .query_map(arg_refs.as_slice(), map_content)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(ContentPage { items, total })
}

pub fn get_content(conn: &Connection, id: i64) -> Result<Content> {
    conn.query_row(
        &format!("{SELECT_CONTENT} WHERE c.id = ?1"),
        [id],
        map_content,
    )
    .optional()?
    .ok_or_else(|| AppError::not_found(format!("content {id}")))
}

// ---------------------------------------------------------------- writes

fn validate_common(input: &ContentInput) -> Result<()> {
    if let Some(t) = &input.content_type {
        validate_one_of(t, &CONTENT_TYPES, "content type")?;
    }
    if let Some(s) = &input.status {
        validate_one_of(s, &ALL_STATUSES, "status")?;
    }
    if let Some(Some(d)) = &input.planned_date {
        if !d.is_empty() {
            parse_date(d)?;
        }
    }
    if let Some(Some(t)) = &input.planned_time {
        if !t.is_empty() {
            parse_time(t)?;
        }
    }
    Ok(())
}

pub fn insert_content(conn: &Connection, input: &ContentInput) -> Result<i64> {
    validate_common(input)?;
    let content_type = input.content_type.clone().unwrap_or_else(|| "short".into());

    let number = match input.content_number {
        Some(n) => {
            if n <= 0 {
                return Err(AppError::invalid("content number must be positive"));
            }
            if number_taken(conn, &content_type, n, None)? {
                return Err(AppError::conflict(format!(
                    "{content_type} #{n} already exists"
                )));
            }
            n
        }
        None => next_number(conn, &content_type)?,
    };

    let planned_date = input.planned_date.clone().flatten().filter(|s| !s.is_empty());
    let planned_time = input.planned_time.clone().flatten().filter(|s| !s.is_empty());
    let phase_id = input.phase_id.flatten();
    let series_id = input.series_id.flatten();
    let mut title = input.title.clone().unwrap_or_default();
    let mut description = input.description.clone().unwrap_or_default();
    let mut tags = input.tags.clone().unwrap_or_default();

    // A series item always gets the next free number in that series.
    let series_number = match input.series_number.flatten() {
        Some(n) => Some(n),
        None => match series_id {
            Some(sid) => Some(crate::commands::series::next_series_number_inner(conn, sid)?),
            None => None,
        },
    };

    // Taking an idea from the bank fills a blank title.
    if let Some(idea_id) = input.title_idea_id {
        if title.trim().is_empty() {
            let body: Option<String> = conn
                .query_row("SELECT body FROM title_ideas WHERE id = ?1", [idea_id], |r| {
                    r.get(0)
                })
                .optional()?;
            if let Some(b) = body {
                title = b;
            }
        }
    }

    fill_in(
        conn,
        &mut title,
        &mut description,
        &mut tags,
        &content_type,
        number,
        series_id,
        series_number,
        phase_id,
    )?;

    let now = now_iso();
    conn.execute(
        "INSERT INTO content
           (content_number, content_type, title, description, tags, phase_id, playlist_id,
            status, planned_date, planned_time, uploaded_at, video_url, notes,
            series_id, series_number, archived, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17)",
        params![
            number,
            content_type,
            title,
            description,
            crate::util::join_tags(&split_tags(&tags)),
            phase_id,
            input.playlist_id.flatten(),
            input.status.clone().unwrap_or_else(|| "pending".into()),
            planned_date,
            planned_time,
            input.uploaded_at.clone().flatten(),
            input.video_url.clone().unwrap_or_default(),
            input.notes.clone().unwrap_or_default(),
            series_id,
            series_number,
            input.archived.unwrap_or(false) as i64,
            now
        ],
    )?;
    let id = conn.last_insert_rowid();

    if let Some(idea_id) = input.title_idea_id {
        crate::commands::series::set_idea_used(conn, idea_id, Some(id))?;
    }
    Ok(id)
}

/// Generation made this item. The first edit takes the mark off again, which
/// is what keeps edited items safe from "Clear generated".
pub fn mark_generated(conn: &Connection, id: i64) -> Result<()> {
    conn.execute("UPDATE content SET generated = 1 WHERE id = ?1", [id])?;
    Ok(())
}

#[tauri::command]
pub fn list_content(db: State<Db>, filter: Option<ContentFilter>) -> Result<ContentPage> {
    let conn = with_conn!(db);
    query_content(&conn, &filter.unwrap_or_default())
}

#[tauri::command]
pub fn get_content_cmd(db: State<Db>, id: i64) -> Result<Content> {
    let conn = with_conn!(db);
    get_content(&conn, id)
}

#[tauri::command]
pub fn create_content(db: State<Db>, input: ContentInput) -> Result<Content> {
    let conn = with_conn!(db);
    let id = insert_content(&conn, &input)?;
    log(&conn, "content", Some(id), "create", "");
    get_content(&conn, id)
}

/// Create a whole batch in one transaction - what the phase's bulk form
/// submits. Numbering, series numbers and claimed title ideas all go through
/// the same path a single create does, so a batch is indistinguishable from
/// the items being added one at a time.
#[tauri::command]
pub fn create_content_batch(db: State<Db>, items: Vec<BulkContentItem>) -> Result<i64> {
    let mut conn = with_conn!(db);
    create_content_batch_inner(&mut conn, &items)
}

/// The body of [`create_content_batch`], reachable without a Tauri `State`.
pub fn create_content_batch_inner(
    conn: &mut Connection,
    items: &[BulkContentItem],
) -> Result<i64> {
    if items.is_empty() {
        return Ok(0);
    }
    let tx = conn.transaction()?;
    let mut created = 0i64;

    for item in items {
        let mut input = ContentInput {
            content_type: Some(item.content_type.clone()),
            title: Some(item.title.clone()),
            description: Some(item.description.clone()),
            tags: Some(item.tags.clone()),
            phase_id: Some(item.phase_id),
            playlist_id: Some(item.playlist_id),
            series_id: Some(item.series_id),
            status: Some(item.status.clone()),
            planned_date: Some(item.planned_date.clone()),
            planned_time: Some(item.planned_time.clone()),
            title_idea_id: item.title_idea_id,
            ..Default::default()
        };

        // A row left blank still deserves a name: the series label when it has
        // one, otherwise the type and its number.
        if input.title.as_deref().unwrap_or("").trim().is_empty() && item.title_idea_id.is_none() {
            let number = next_number(&tx, &item.content_type)?;
            input.title = Some(match item.series_id {
                Some(sid) => {
                    let next = crate::commands::series::next_series_number_inner(&tx, sid)?;
                    crate::commands::series::series_label(&tx, sid, Some(next))?
                }
                None => {
                    let label = if item.content_type == "video" { "Video" } else { "Short" };
                    format!("{label} #{number:03}")
                }
            });
        }

        let id = insert_content(&tx, &input)?;
        mark_generated(&tx, id)?;
        created += 1;
    }

    log(&tx, "content", None, "create_batch", &format!("{created} item(s)"));
    tx.commit()?;
    Ok(created)
}

#[tauri::command]
pub fn update_content(db: State<Db>, id: i64, input: ContentInput) -> Result<Content> {
    let conn = with_conn!(db);
    update_content_inner(&conn, id, &input)
}

/// The body of [`update_content`], split out so tests can reach it without a
/// Tauri `State`. Every field is optional: anything omitted keeps its value.
pub fn update_content_inner(conn: &Connection, id: i64, input: &ContentInput) -> Result<Content> {
    let tx = conn.unchecked_transaction()?;
    apply_update(&tx, id, input)?;
    log(&tx, "content", Some(id), "update", "");
    tx.commit()?;
    get_content(conn, id)
}

/// The edit itself, for the caller to wrap in a transaction.
fn apply_update(conn: &Connection, id: i64, input: &ContentInput) -> Result<()> {
    validate_common(input)?;
    let existing = get_content(conn, id)?;

    let content_type = input
        .content_type
        .clone()
        .unwrap_or_else(|| existing.content_type.clone());
    if let Some(n) = input.content_number {
        if n <= 0 {
            return Err(AppError::invalid("content number must be positive"));
        }
        if number_taken(conn, &content_type, n, Some(id))? {
            return Err(AppError::conflict(format!(
                "{content_type} #{n} already exists"
            )));
        }
    }
    // Shorts and videos count separately, so changing sides takes the next
    // free number there instead of colliding with whoever holds this one.
    let content_number = match input.content_number {
        Some(n) => n,
        None if content_type != existing.content_type => next_number(conn, &content_type)?,
        None => existing.content_number,
    };

    macro_rules! opt {
        ($field:expr, $fallback:expr) => {
            $field.clone().unwrap_or_else(|| $fallback)
        };
    }

    let mut tags_raw = opt!(input.tags, existing.tags.clone());
    let status = opt!(input.status, existing.status.clone());

    // Moving an item into a series (or into a different one) earns it a number there.
    let series_id = match input.series_id {
        Some(v) => v,
        None => existing.series_id,
    };
    let series_number = match input.series_number {
        Some(v) => v,
        None if series_id != existing.series_id => match series_id {
            Some(sid) => Some(crate::commands::series::next_series_number_inner(conn, sid)?),
            None => None,
        },
        None => existing.series_number,
    };
    // Stamp upload time the first time an item reaches a done status.
    let uploaded_at = match &input.uploaded_at {
        Some(v) => v.clone(),
        None => {
            let becoming_done = crate::commands::DONE_STATUSES.contains(&status.as_str())
                && !crate::commands::DONE_STATUSES.contains(&existing.status.as_str());
            if becoming_done && existing.uploaded_at.is_none() {
                Some(now_iso())
            } else if crate::commands::OPEN_STATUSES.contains(&status.as_str()) {
                // Set back to pending or ready: it was not uploaded after all.
                None
            } else {
                existing.uploaded_at.clone()
            }
        }
    };

    let phase_id = match input.phase_id {
        Some(v) => v,
        None => existing.phase_id,
    };
    let mut title = opt!(input.title, existing.title.clone());
    let mut description = opt!(input.description, existing.description.clone());
    fill_in(
        conn,
        &mut title,
        &mut description,
        &mut tags_raw,
        &content_type,
        content_number,
        series_id,
        series_number,
        phase_id,
    )?;

    conn.execute(
        "UPDATE content SET
            content_number = ?2, content_type = ?3, title = ?4, description = ?5, tags = ?6,
            phase_id = ?7, playlist_id = ?8, status = ?9,
            planned_date = ?10, planned_time = ?11, uploaded_at = ?12, video_url = ?13,
            notes = ?14, series_id = ?15, series_number = ?16, archived = ?17, updated_at = ?18,
            generated = 0
          WHERE id = ?1",
        params![
            id,
            content_number,
            content_type,
            title,
            description,
            crate::util::join_tags(&split_tags(&tags_raw)),
            phase_id,
            match input.playlist_id {
                Some(v) => v,
                None => existing.playlist_id,
            },
            status,
            match &input.planned_date {
                Some(v) => v.clone().filter(|s| !s.is_empty()),
                None => existing.planned_date.clone(),
            },
            match &input.planned_time {
                Some(v) => v.clone().filter(|s| !s.is_empty()),
                None => existing.planned_time.clone(),
            },
            uploaded_at,
            opt!(input.video_url, existing.video_url.clone()),
            opt!(input.notes, existing.notes.clone()),
            series_id,
            series_number,
            input.archived.unwrap_or(existing.archived) as i64,
            now_iso()
        ],
    )?;
    if title != existing.title
        || series_id != existing.series_id
        || input.title_idea_id.is_some()
    {
        let claimed = input.title_idea_id;
        crate::commands::series::release_outdated_ideas(conn, id, series_id, &title, claimed)?;
    }
    if let Some(idea_id) = input.title_idea_id {
        crate::commands::series::set_idea_used(conn, idea_id, Some(id))?;
    }
    Ok(())
}

#[tauri::command]
pub fn delete_content(db: State<Db>, ids: Vec<i64>) -> Result<i64> {
    let mut conn = with_conn!(db);
    let tx = conn.transaction()?;
    // Hand any claimed title ideas back to the bank before the rows disappear.
    crate::commands::series::release_ideas_for(&tx, &ids)?;
    let mut n = 0;
    for id in &ids {
        n += tx.execute("DELETE FROM content WHERE id = ?1", [id])? as i64;
    }
    log(&tx, "content", None, "delete", &format!("{n} item(s)"));
    tx.commit()?;
    Ok(n)
}

#[tauri::command]
pub fn duplicate_content(db: State<Db>, ids: Vec<i64>) -> Result<Vec<Content>> {
    let conn = with_conn!(db);
    duplicate_content_inner(&conn, &ids)
}

/// Copies start as pending and without a slot, because the original already
/// sits in its own.
pub fn duplicate_content_inner(conn: &Connection, ids: &[i64]) -> Result<Vec<Content>> {
    let tx = conn.unchecked_transaction()?;
    let mut out = Vec::new();
    for id in ids {
        let src = get_content(&tx, *id)?;
        let input = ContentInput {
            content_type: Some(src.content_type),
            title: Some(src.title),
            description: Some(src.description),
            tags: Some(src.tags),
            phase_id: Some(src.phase_id),
            playlist_id: Some(src.playlist_id),
            status: Some("pending".into()),
            notes: Some(src.notes),
            series_id: Some(src.series_id),
            ..Default::default()
        };
        let new_id = insert_content(&tx, &input)?;
        out.push(get_content(&tx, new_id)?);
    }
    log(&tx, "content", None, "duplicate", &format!("{}", out.len()));
    tx.commit()?;
    Ok(out)
}

#[tauri::command]
pub fn bulk_update_content(db: State<Db>, ids: Vec<i64>, patch: BulkPatch) -> Result<i64> {
    let conn = with_conn!(db);
    bulk_update_content_inner(&conn, &ids, &patch)
}

/// The same edit on many items, all of them or none.
pub fn bulk_update_content_inner(
    conn: &Connection,
    ids: &[i64],
    patch: &BulkPatch,
) -> Result<i64> {
    let tx = conn.unchecked_transaction()?;
    for id in ids {
        let mut planned_date = patch.planned_date.clone();
        if let Some(days) = patch.shift_days {
            let from = match planned_date {
                Some(date) => date,
                None => get_content(&tx, *id)?.planned_date,
            };
            planned_date = Some(match from.filter(|d| !d.is_empty()) {
                Some(date) => {
                    let moved = chrono::Duration::try_days(days)
                        .and_then(|d| parse_date(&date).ok()?.checked_add_signed(d))
                        .ok_or_else(|| AppError::invalid("that is too many days"))?;
                    Some(fmt_date(moved))
                }
                None => None,
            });
        }
        let input = ContentInput {
            status: patch.status.clone(),
            phase_id: patch.phase_id,
            playlist_id: patch.playlist_id,
            series_id: patch.series_id,
            planned_date,
            planned_time: patch.planned_time.clone(),
            archived: patch.archived,
            ..Default::default()
        };
        apply_update(&tx, *id, &input)?;
    }
    log(&tx, "content", None, "bulk_update", &format!("{} item(s)", ids.len()));
    tx.commit()?;
    Ok(ids.len() as i64)
}

#[tauri::command]
pub fn renumber_content(db: State<Db>, content_type: String) -> Result<i64> {
    validate_one_of(&content_type, &CONTENT_TYPES, "content type")?;
    let mut conn = with_conn!(db);
    let base: i64 = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            [if content_type == "video" {
                "videos_number_start"
            } else {
                "shorts_number_start"
            }],
            |r| r.get::<_, String>(0),
        )
        .optional()?
        .and_then(|v| v.parse().ok())
        .unwrap_or(1);

    let tx = conn.transaction()?;
    let ids: Vec<i64> = {
        let mut stmt = tx.prepare(
            "SELECT id FROM content WHERE content_type = ?1
              ORDER BY planned_date IS NULL, planned_date, planned_time, content_number, id",
        )?;
        let collected = stmt
            .query_map([&content_type], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        collected
    };
    // Two passes so the unique index never sees a collision mid-flight.
    for (idx, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE content SET content_number = ?2 WHERE id = ?1",
            params![id, -(idx as i64 + 1)],
        )?;
    }
    for (idx, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE content SET content_number = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, base + idx as i64, now_iso()],
        )?;
    }
    let n = ids.len() as i64;
    log(&tx, "content", None, "renumber", &content_type);
    tx.commit()?;
    Ok(n)
}

#[tauri::command]
pub fn next_content_number(db: State<Db>, content_type: String) -> Result<i64> {
    validate_one_of(&content_type, &CONTENT_TYPES, "content type")?;
    let conn = with_conn!(db);
    next_number(&conn, &content_type)
}

#[tauri::command]
pub fn today_content(db: State<Db>) -> Result<Vec<Content>> {
    let conn = with_conn!(db);
    let filter = ContentFilter {
        date_from: Some(today_str()),
        date_to: Some(today_str()),
        sort_by: Some("planned".into()),
        ..Default::default()
    };
    Ok(query_content(&conn, &filter)?.items)
}

#[tauri::command]
pub fn calendar_range(db: State<Db>, from: String, to: String) -> Result<Vec<CalendarDay>> {
    let conn = with_conn!(db);
    let start = parse_date(&from)?;
    let end = parse_date(&to)?;
    if end < start {
        return Err(AppError::invalid("calendar range is inverted"));
    }
    let filter = ContentFilter {
        date_from: Some(from.clone()),
        date_to: Some(to.clone()),
        limit: Some(5000),
        ..Default::default()
    };
    let items = query_content(&conn, &filter)?.items;

    let mut days: Vec<CalendarDay> = Vec::new();
    let mut cursor = start;
    while cursor <= end {
        let date = crate::util::fmt_date(cursor);
        let day_items = items
            .iter()
            .filter(|c| c.planned_date.as_deref() == Some(date.as_str()))
            .cloned()
            .collect();
        days.push(CalendarDay {
            date,
            items: day_items,
        });
        match cursor.succ_opt() {
            Some(next) => cursor = next,
            None => break,
        }
    }
    Ok(days)
}

