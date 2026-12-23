use rusqlite::{params, Connection, OptionalExtension, Row};
use tauri::State;

use crate::commands::log;
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::{Playlist, PlaylistInput};
use crate::util::now_iso;
use crate::with_conn;

const SELECT_PLAYLIST: &str = "SELECT pl.*,
        (SELECT COUNT(*) FROM content c
          WHERE c.playlist_id = pl.id AND c.archived = 0) AS content_count,
        (SELECT COUNT(*) FROM content c
          WHERE c.playlist_id = pl.id AND c.archived = 0
            AND c.status IN ('scheduled','published')) AS uploaded_count
   FROM playlists pl";

fn map_playlist(row: &Row) -> rusqlite::Result<Playlist> {
    Ok(Playlist {
        id: row.get("id")?,
        title: row.get("title")?,
        description: row.get("description")?,
        notes: row.get("notes")?,
        youtube_url: row.get("youtube_url")?,
        color: row.get("color")?,
        sort_order: row.get("sort_order")?,
        archived: row.get::<_, i64>("archived")? != 0,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
        content_count: row.get("content_count")?,
        uploaded_count: row.get("uploaded_count")?,
    })
}

pub fn get_playlist(conn: &Connection, id: i64) -> Result<Playlist> {
    conn.query_row(
        &format!("{SELECT_PLAYLIST} WHERE pl.id = ?1"),
        [id],
        map_playlist,
    )
    .optional()?
    .ok_or_else(|| AppError::not_found(format!("playlist {id}")))
}

#[tauri::command]
pub fn list_playlists(db: State<Db>, include_archived: Option<bool>) -> Result<Vec<Playlist>> {
    let conn = with_conn!(db);
    list_playlists_inner(&conn, include_archived.unwrap_or(false))
}

pub fn list_playlists_inner(conn: &Connection, include_archived: bool) -> Result<Vec<Playlist>> {
    let sql = if include_archived {
        format!("{SELECT_PLAYLIST} ORDER BY pl.sort_order, pl.title COLLATE NOCASE")
    } else {
        format!("{SELECT_PLAYLIST} WHERE pl.archived = 0 ORDER BY pl.sort_order, pl.title COLLATE NOCASE")
    };
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map([], map_playlist)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

#[tauri::command]
pub fn create_playlist(db: State<Db>, input: PlaylistInput) -> Result<Playlist> {
    if input.title.trim().is_empty() {
        return Err(AppError::invalid("playlist title is required"));
    }
    let conn = with_conn!(db);
    let next_order: i64 = conn.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM playlists",
        [],
        |r| r.get(0),
    )?;
    let now = now_iso();
    conn.execute(
        "INSERT INTO playlists (title, description, notes, color, sort_order,
                                archived, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,0,?6,?6)",
        params![
            input.title.trim(),
            input.description,
            input.notes,
            input.color,
            next_order,
            now
        ],
    )?;
    let id = conn.last_insert_rowid();
    log(&conn, "playlist", Some(id), "create", &input.title);
    get_playlist(&conn, id)
}

#[tauri::command]
pub fn update_playlist(db: State<Db>, id: i64, input: PlaylistInput) -> Result<Playlist> {
    if input.title.trim().is_empty() {
        return Err(AppError::invalid("playlist title is required"));
    }
    let conn = with_conn!(db);
    let changed = conn.execute(
        "UPDATE playlists SET title=?2, description=?3, notes=?4, color=?5,
                updated_at=?6
          WHERE id=?1",
        params![
            id,
            input.title.trim(),
            input.description,
            input.notes,
            input.color,
            now_iso()
        ],
    )?;
    if changed == 0 {
        return Err(AppError::not_found(format!("playlist {id}")));
    }
    log(&conn, "playlist", Some(id), "update", &input.title);
    get_playlist(&conn, id)
}

#[tauri::command]
pub fn set_playlist_archived(db: State<Db>, id: i64, archived: bool) -> Result<Playlist> {
    let conn = with_conn!(db);
    conn.execute(
        "UPDATE playlists SET archived=?2, updated_at=?3 WHERE id=?1",
        params![id, archived as i64, now_iso()],
    )?;
    get_playlist(&conn, id)
}

#[tauri::command]
pub fn delete_playlist(db: State<Db>, id: i64) -> Result<()> {
    let conn = with_conn!(db);
    let changed = conn.execute("DELETE FROM playlists WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::not_found(format!("playlist {id}")));
    }
    log(&conn, "playlist", Some(id), "delete", "");
    Ok(())
}

#[tauri::command]
pub fn reorder_playlists(db: State<Db>, ids: Vec<i64>) -> Result<()> {
    let mut conn = with_conn!(db);
    let tx = conn.transaction()?;
    for (idx, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE playlists SET sort_order=?2 WHERE id=?1",
            params![id, idx as i64],
        )?;
    }
    tx.commit()?;
    Ok(())
}
