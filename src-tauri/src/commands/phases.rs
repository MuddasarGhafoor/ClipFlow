use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension, Row};
use tauri::State;

use crate::commands::{log, validate_one_of};
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::{
    Phase, PhaseDayOverride, PhaseDayOverrideInput, PhaseInput, PhaseSlot, PhaseSlotInput,
};
use crate::util::{fmt_date, inclusive_days, now_iso, parse_date, parse_time, today};
use crate::with_conn;

/// A phase's status is never typed in: the dates decide it. Finished before
/// today is completed, starting after today is upcoming, and anything that
/// spans today is the active one.
pub fn derive_status(start: NaiveDate, end: NaiveDate) -> &'static str {
    let now = today();
    if end < now {
        "completed"
    } else if start > now {
        "upcoming"
    } else {
        "active"
    }
}

struct PhaseRow {
    id: i64,
    name: String,
    description: String,
    start_date: String,
    end_date: String,
    shorts_per_day: i64,
    videos_per_day: i64,
    color: String,
    notes: String,
    sort_order: i64,
    archived: bool,
    created_at: String,
    updated_at: String,
}

fn map_phase_row(row: &Row) -> rusqlite::Result<PhaseRow> {
    Ok(PhaseRow {
        id: row.get("id")?,
        name: row.get("name")?,
        description: row.get("description")?,
        start_date: row.get("start_date")?,
        end_date: row.get("end_date")?,
        shorts_per_day: row.get("shorts_per_day")?,
        videos_per_day: row.get("videos_per_day")?,
        color: row.get("color")?,
        notes: row.get("notes")?,
        sort_order: row.get("sort_order")?,
        archived: row.get::<_, i64>("archived")? != 0,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

pub fn load_slots(conn: &Connection, phase_id: i64) -> Result<Vec<PhaseSlot>> {
    let mut stmt = conn.prepare(
        "SELECT ps.id, ps.phase_id, ps.content_type, ps.slot_time, ps.days_mask,
                ps.sort_order, ps.series_id, s.name AS series_name
           FROM phase_slots ps
           LEFT JOIN series s ON s.id = ps.series_id
          WHERE ps.phase_id = ?1
          ORDER BY ps.slot_time, ps.sort_order",
    )?;
    let rows = stmt.query_map([phase_id], |row| {
        Ok(PhaseSlot {
            id: row.get(0)?,
            phase_id: row.get(1)?,
            content_type: row.get(2)?,
            slot_time: row.get(3)?,
            days_mask: row.get(4)?,
            sort_order: row.get(5)?,
            series_id: row.get(6)?,
            series_name: row.get(7)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn load_overrides(conn: &Connection, phase_id: i64) -> Result<Vec<PhaseDayOverride>> {
    let mut stmt = conn.prepare(
        "SELECT id, phase_id, day, shorts, videos, times, note
           FROM phase_day_overrides WHERE phase_id = ?1 ORDER BY day",
    )?;
    let rows = stmt.query_map([phase_id], |row| {
        Ok(PhaseDayOverride {
            id: row.get(0)?,
            phase_id: row.get(1)?,
            day: row.get(2)?,
            shorts: row.get(3)?,
            videos: row.get(4)?,
            times: row.get(5)?,
            note: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// How many items of each type the phase plans across its whole range.
/// Walks day by day through the same planner generation uses, so the totals
/// shown can never drift from what generation would actually create.
pub fn planned_counts(
    start: NaiveDate,
    end: NaiveDate,
    shorts_per_day: i64,
    videos_per_day: i64,
    slots: &[PhaseSlot],
    overrides: &[PhaseDayOverride],
) -> (i64, i64) {
    let (mut shorts, mut videos) = (0i64, 0i64);
    let mut cursor = start;
    while cursor <= end {
        let key = fmt_date(cursor);
        let over = overrides.iter().find(|o| o.day == key);
        for planned in crate::commands::schedule::day_plan(
            slots,
            over,
            cursor,
            shorts_per_day,
            videos_per_day,
        ) {
            if planned.content_type == "video" {
                videos += 1;
            } else {
                shorts += 1;
            }
        }
        match cursor.succ_opt() {
            Some(next) => cursor = next,
            None => break,
        }
    }
    (shorts, videos)
}

fn hydrate(conn: &Connection, r: PhaseRow) -> Result<Phase> {
    let slots = load_slots(conn, r.id)?;
    let overrides = load_overrides(conn, r.id)?;
    let start = parse_date(&r.start_date)?;
    let end = parse_date(&r.end_date)?;
    let duration_days = inclusive_days(start, end).max(0);

    let now = today();
    let days_elapsed = if now < start {
        0
    } else {
        inclusive_days(start, now.min(end)).clamp(0, duration_days)
    };
    let days_remaining = (duration_days - days_elapsed).max(0);

    let (planned_shorts, planned_videos) = planned_counts(
        start,
        end,
        r.shorts_per_day,
        r.videos_per_day,
        &slots,
        &overrides,
    );

    let content_total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE phase_id = ?1 AND archived = 0",
        [r.id],
        |row| row.get(0),
    )?;
    let content_done: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content
          WHERE phase_id = ?1 AND archived = 0 AND status IN ('scheduled','published')",
        [r.id],
        |row| row.get(0),
    )?;

    let planned_total = planned_shorts + planned_videos;
    let denom = if planned_total > 0 {
        planned_total
    } else {
        content_total
    };
    let progress_percent = if denom > 0 {
        (content_done as f64 / denom as f64 * 100.0).min(100.0)
    } else {
        0.0
    };

    Ok(Phase {
        id: r.id,
        name: r.name,
        description: r.description,
        // Whatever the row says, today's date has the last word.
        status: derive_status(start, end).to_string(),
        start_date: r.start_date,
        end_date: r.end_date,
        shorts_per_day: r.shorts_per_day,
        videos_per_day: r.videos_per_day,
        color: r.color,
        notes: r.notes,
        sort_order: r.sort_order,
        archived: r.archived,
        created_at: r.created_at,
        updated_at: r.updated_at,
        duration_days,
        days_elapsed,
        days_remaining,
        planned_shorts,
        planned_videos,
        planned_total,
        content_total,
        content_done,
        progress_percent,
        slots,
        overrides,
    })
}

pub fn get_phase(conn: &Connection, id: i64) -> Result<Phase> {
    let row = conn
        .query_row("SELECT * FROM phases WHERE id = ?1", [id], map_phase_row)
        .optional()?
        .ok_or_else(|| AppError::not_found(format!("phase {id}")))?;
    hydrate(conn, row)
}

pub fn list_phases_inner(conn: &Connection, include_archived: bool) -> Result<Vec<Phase>> {
    let sql = if include_archived {
        "SELECT * FROM phases ORDER BY sort_order, start_date, id"
    } else {
        "SELECT * FROM phases WHERE archived = 0 ORDER BY sort_order, start_date, id"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt
        .query_map([], map_phase_row)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    rows.into_iter().map(|r| hydrate(conn, r)).collect()
}

fn validate_input(input: &PhaseInput) -> Result<(NaiveDate, NaiveDate)> {
    if input.name.trim().is_empty() {
        return Err(AppError::invalid("phase name is required"));
    }
    let start = parse_date(&input.start_date)?;
    let end = parse_date(&input.end_date)?;
    if end < start {
        return Err(AppError::invalid("end date must not precede start date"));
    }
    if input.shorts_per_day < 0 || input.videos_per_day < 0 {
        return Err(AppError::invalid("per-day counts cannot be negative"));
    }
    for slot in &input.slots {
        validate_one_of(&slot.content_type, &["short", "video"], "slot content type")?;
        parse_time(&slot.slot_time)?;
        if slot.days_mask <= 0 || slot.days_mask > 127 {
            return Err(AppError::invalid("slot weekday mask must be 1..127"));
        }
    }
    Ok((start, end))
}

fn write_overrides(
    conn: &Connection,
    phase_id: i64,
    overrides: &[PhaseDayOverrideInput],
) -> Result<()> {
    conn.execute(
        "DELETE FROM phase_day_overrides WHERE phase_id = ?1",
        [phase_id],
    )?;
    let now = now_iso();
    for over in overrides {
        parse_date(&over.day)?;
        // Entries are "HH:MM" or "HH:MM=short"/"HH:MM=video" — the suffix is
        // how a one-off upload states a type the phase has no slot for.
        for entry in over.times.split(',').map(|t| t.trim()).filter(|t| !t.is_empty()) {
            let (time, kind) = match entry.split_once('=') {
                Some((t, k)) => (t.trim(), Some(k.trim())),
                None => (entry, None),
            };
            parse_time(time)?;
            if let Some(kind) = kind {
                crate::commands::validate_one_of(
                    kind,
                    &crate::commands::content::CONTENT_TYPES,
                    "content type",
                )?;
            }
        }
        if over.shorts < 0 || over.videos < 0 {
            return Err(AppError::invalid("exception day counts cannot be negative"));
        }
        conn.execute(
            "INSERT INTO phase_day_overrides (phase_id, day, shorts, videos, times, note, created_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7)
             ON CONFLICT(phase_id, day) DO UPDATE SET
                shorts = excluded.shorts, videos = excluded.videos,
                times  = excluded.times,  note   = excluded.note",
            params![
                phase_id,
                over.day,
                over.shorts,
                over.videos,
                over.times,
                over.note,
                now
            ],
        )?;
    }
    Ok(())
}

fn write_slots(conn: &Connection, phase_id: i64, slots: &[PhaseSlotInput]) -> Result<()> {
    conn.execute("DELETE FROM phase_slots WHERE phase_id = ?1", [phase_id])?;
    let now = now_iso();
    for (idx, slot) in slots.iter().enumerate() {
        let t = parse_time(&slot.slot_time)?;
        conn.execute(
            "INSERT INTO phase_slots
               (phase_id, content_type, slot_time, days_mask, sort_order, series_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                phase_id,
                slot.content_type,
                t.format(crate::util::TIME_FMT).to_string(),
                slot.days_mask,
                idx as i64,
                slot.series_id,
                now
            ],
        )?;
    }
    Ok(())
}

// ------------------------------------------------------------- commands

#[tauri::command]
pub fn list_phases(db: State<Db>, include_archived: Option<bool>) -> Result<Vec<Phase>> {
    let conn = with_conn!(db);
    list_phases_inner(&conn, include_archived.unwrap_or(false))
}

#[tauri::command]
pub fn get_phase_cmd(db: State<Db>, id: i64) -> Result<Phase> {
    let conn = with_conn!(db);
    get_phase(&conn, id)
}

#[tauri::command]
pub fn create_phase(db: State<Db>, input: PhaseInput) -> Result<Phase> {
    let mut conn = with_conn!(db);
    let id = create_phase_inner(&mut conn, &input)?;
    get_phase(&conn, id)
}

pub fn create_phase_inner(conn: &mut Connection, input: &PhaseInput) -> Result<i64> {
    let (start, end) = validate_input(input)?;
    let status = derive_status(start, end);
    let tx = conn.transaction()?;
    let now = now_iso();
    let next_order: i64 = tx.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM phases",
        [],
        |r| r.get(0),
    )?;
    tx.execute(
        "INSERT INTO phases
           (name, description, start_date, end_date, status, shorts_per_day, videos_per_day,
            color, notes, sort_order, archived, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,0,?11,?11)",
        params![
            input.name.trim(),
            input.description,
            input.start_date,
            input.end_date,
            status,
            input.shorts_per_day,
            input.videos_per_day,
            input.color,
            input.notes,
            next_order,
            now
        ],
    )?;
    let id = tx.last_insert_rowid();
    write_slots(&tx, id, &input.slots)?;
    write_overrides(&tx, id, &input.overrides)?;
    log(&tx, "phase", Some(id), "create", &input.name);
    tx.commit()?;
    Ok(id)
}

#[tauri::command]
pub fn update_phase(db: State<Db>, id: i64, input: PhaseInput) -> Result<Phase> {
    let mut conn = with_conn!(db);
    update_phase_inner(&mut conn, id, &input)?;
    get_phase(&conn, id)
}

pub fn update_phase_inner(conn: &mut Connection, id: i64, input: &PhaseInput) -> Result<()> {
    let (start, end) = validate_input(input)?;
    let status = derive_status(start, end);
    let tx = conn.transaction()?;
    let changed = tx.execute(
        "UPDATE phases SET name=?2, description=?3, start_date=?4, end_date=?5, status=?6,
                shorts_per_day=?7, videos_per_day=?8, color=?9, notes=?10, updated_at=?11
          WHERE id=?1",
        params![
            id,
            input.name.trim(),
            input.description,
            input.start_date,
            input.end_date,
            status,
            input.shorts_per_day,
            input.videos_per_day,
            input.color,
            input.notes,
            now_iso()
        ],
    )?;
    if changed == 0 {
        return Err(AppError::not_found(format!("phase {id}")));
    }
    write_slots(&tx, id, &input.slots)?;
    write_overrides(&tx, id, &input.overrides)?;
    log(&tx, "phase", Some(id), "update", &input.name);
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn set_phase_archived(db: State<Db>, id: i64, archived: bool) -> Result<Phase> {
    let conn = with_conn!(db);
    conn.execute(
        "UPDATE phases SET archived=?2, updated_at=?3 WHERE id=?1",
        params![id, archived as i64, now_iso()],
    )?;
    log(
        &conn,
        "phase",
        Some(id),
        if archived { "archive" } else { "restore" },
        "",
    );
    get_phase(&conn, id)
}

/// Delete a phase. Its content is detached (phase_id -> NULL) rather than lost.
#[tauri::command]
pub fn delete_phase(db: State<Db>, id: i64) -> Result<()> {
    let conn = with_conn!(db);
    let changed = conn.execute("DELETE FROM phases WHERE id = ?1", [id])?;
    if changed == 0 {
        return Err(AppError::not_found(format!("phase {id}")));
    }
    log(&conn, "phase", Some(id), "delete", "");
    Ok(())
}

#[tauri::command]
pub fn reorder_phases(db: State<Db>, ids: Vec<i64>) -> Result<()> {
    let mut conn = with_conn!(db);
    let tx = conn.transaction()?;
    for (idx, id) in ids.iter().enumerate() {
        tx.execute(
            "UPDATE phases SET sort_order=?2 WHERE id=?1",
            params![id, idx as i64],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// Write today's derived statuses back into the rows. Reading a phase already
/// derives its status, so this only keeps the stored column honest for the
/// sake of plain SQL — anything with a date is now decided by that date.
#[tauri::command]
pub fn sync_phase_statuses(db: State<Db>) -> Result<Vec<Phase>> {
    let conn = with_conn!(db);
    let today_s = fmt_date(today());
    conn.execute(
        "UPDATE phases SET status = CASE
              WHEN end_date   < ?1 THEN 'completed'
              WHEN start_date > ?1 THEN 'upcoming'
              ELSE 'active' END,
            updated_at = ?2
          WHERE status <> CASE
              WHEN end_date   < ?1 THEN 'completed'
              WHEN start_date > ?1 THEN 'upcoming'
              ELSE 'active' END",
        params![today_s, now_iso()],
    )?;
    list_phases_inner(&conn, false)
}

/// The phase today falls inside, if any. Dates decide, so the stored status
/// is not consulted at all.
pub fn active_phase(conn: &Connection) -> Result<Option<Phase>> {
    let today_s = fmt_date(today());
    let row = conn
        .query_row(
            "SELECT * FROM phases
              WHERE archived = 0 AND start_date <= ?1 AND end_date >= ?1
              ORDER BY start_date LIMIT 1",
            [&today_s],
            map_phase_row,
        )
        .optional()?;
    match row {
        Some(r) => Ok(Some(hydrate(conn, r)?)),
        None => Ok(None),
    }
}
