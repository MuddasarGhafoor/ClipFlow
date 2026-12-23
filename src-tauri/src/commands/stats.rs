use rusqlite::Connection;
use tauri::State;

use crate::commands::phases::{active_phase, list_phases_inner};
use crate::db::Db;
use crate::error::Result;
use crate::models::{
    Content, ContentFilter, DashboardStats, DayCount, DayStatusCount, GroupStat, ReportBundle,
    StatusCount, TypeProgress,
};
use crate::util::{fmt_date, now_iso, today, today_str};
use crate::with_conn;

fn status_counts(conn: &Connection, phase_id: Option<i64>) -> Result<Vec<StatusCount>> {
    let (sql, args): (&str, Vec<i64>) = match phase_id {
        Some(p) => (
            "SELECT status, COUNT(*) FROM content
              WHERE archived = 0 AND phase_id = ?1 GROUP BY status",
            vec![p],
        ),
        None => (
            "SELECT status, COUNT(*) FROM content WHERE archived = 0 GROUP BY status",
            vec![],
        ),
    };
    let mut stmt = conn.prepare(sql)?;
    let mut found: Vec<StatusCount> = stmt
        .query_map(rusqlite::params_from_iter(args), |r| {
            Ok(StatusCount {
                status: r.get(0)?,
                count: r.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    // Always report every status so charts keep a stable shape.
    for s in crate::commands::ALL_STATUSES {
        if !found.iter().any(|f| f.status == s) {
            found.push(StatusCount {
                status: s.to_string(),
                count: 0,
            });
        }
    }
    found.sort_by_key(|s| {
        crate::commands::ALL_STATUSES
            .iter()
            .position(|a| *a == s.status)
            .unwrap_or(usize::MAX)
    });
    Ok(found)
}

fn type_progress(conn: &Connection) -> Result<Vec<TypeProgress>> {
    let mut out = Vec::new();
    for ct in ["short", "video"] {
        let planned: i64 = conn.query_row(
            "SELECT COUNT(*) FROM content WHERE archived = 0 AND content_type = ?1
               AND status <> 'cancelled'",
            [ct],
            |r| r.get(0),
        )?;
        let done: i64 = conn.query_row(
            "SELECT COUNT(*) FROM content
              WHERE archived = 0 AND content_type = ?1 AND status IN ('scheduled','published')",
            [ct],
            |r| r.get(0),
        )?;
        out.push(TypeProgress {
            content_type: ct.to_string(),
            planned,
            done,
            remaining: (planned - done).max(0),
        });
    }
    Ok(out)
}

fn daily_counts(conn: &Connection, from: &str, to: &str) -> Result<Vec<DayCount>> {
    let mut stmt = conn.prepare(
        "SELECT planned_date,
                COUNT(*),
                SUM(CASE WHEN status IN ('scheduled','published') THEN 1 ELSE 0 END)
           FROM content
          WHERE archived = 0 AND planned_date BETWEEN ?1 AND ?2
          GROUP BY planned_date ORDER BY planned_date",
    )?;
    let rows = stmt.query_map([from, to], |r| {
        Ok(DayCount {
            date: r.get(0)?,
            total: r.get(1)?,
            done: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Every day in the window, split by status — what the reports chart draws.
/// Days with nothing planned still appear, so the axis stays even.
fn daily_status_counts(conn: &Connection, from: &str, to: &str) -> Result<Vec<DayStatusCount>> {
    let mut stmt = conn.prepare(
        "SELECT planned_date, status, COUNT(*)
           FROM content
          WHERE archived = 0 AND planned_date BETWEEN ?1 AND ?2
          GROUP BY planned_date, status",
    )?;
    let rows = stmt
        .query_map([from, to], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;

    let start = crate::util::parse_date(from)?;
    let end = crate::util::parse_date(to)?;
    let mut out: Vec<DayStatusCount> = Vec::new();
    let mut cursor = start;
    while cursor <= end {
        let date = fmt_date(cursor);
        let mut day = DayStatusCount {
            date: date.clone(),
            ..Default::default()
        };
        for (_, status, count) in rows.iter().filter(|(d, _, _)| *d == date) {
            match status.as_str() {
                "ready" => day.ready = *count,
                "scheduled" => day.scheduled = *count,
                "published" => day.published = *count,
                "cancelled" => day.cancelled = *count,
                _ => day.pending = *count,
            }
        }
        out.push(day);
        match cursor.succ_opt() {
            Some(next) => cursor = next,
            None => break,
        }
    }
    Ok(out)
}

/// Playlists and series report the same shape, so one section of the report
/// can draw either.
fn group_stats(conn: &Connection, table: &str) -> Result<Vec<GroupStat>> {
    let (name_col, key) = match table {
        "series" => ("name", "series_id"),
        _ => ("title", "playlist_id"),
    };
    let sql = format!(
        "SELECT g.id, g.{name_col}, g.color,
                (SELECT COUNT(*) FROM content c WHERE c.{key} = g.id AND c.archived = 0),
                (SELECT COUNT(*) FROM content c WHERE c.{key} = g.id AND c.archived = 0
                   AND c.status IN ('scheduled','published'))
           FROM {table} g ORDER BY g.sort_order, g.{name_col} COLLATE NOCASE"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| {
        Ok(GroupStat {
            id: r.get(0)?,
            title: r.get(1)?,
            color: r.get(2)?,
            total: r.get(3)?,
            done: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

fn fetch(conn: &Connection, filter: ContentFilter) -> Result<Vec<Content>> {
    Ok(crate::commands::content::query_content(conn, &filter)?.items)
}

#[tauri::command]
pub fn dashboard_stats(db: State<Db>) -> Result<DashboardStats> {
    let conn = with_conn!(db);
    let today_s = today_str();

    let total_content: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0",
        [],
        |r| r.get(0),
    )?;
    let total_done: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND status IN ('scheduled','published')",
        [],
        |r| r.get(0),
    )?;
    let total_pending: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND status IN ('pending','ready')",
        [],
        |r| r.get(0),
    )?;
    let today_total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND planned_date = ?1",
        [&today_s],
        |r| r.get(0),
    )?;
    let today_done: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND planned_date = ?1
           AND status IN ('scheduled','published')",
        [&today_s],
        |r| r.get(0),
    )?;
    let overdue: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND planned_date < ?1
           AND status IN ('pending','ready')",
        [&today_s],
        |r| r.get(0),
    )?;

    let horizon = fmt_date(today() + chrono::Duration::days(29));
    let next_30_days = daily_counts(&conn, &today_s, &horizon)?;

    let today_items = fetch(
        &conn,
        ContentFilter {
            date_from: Some(today_s.clone()),
            date_to: Some(today_s.clone()),
            ..Default::default()
        },
    )?;
    let upcoming = fetch(
        &conn,
        ContentFilter {
            date_from: Some(fmt_date(today() + chrono::Duration::days(1))),
            date_to: Some(horizon.clone()),
            statuses: Some(
                crate::commands::OPEN_STATUSES
                    .iter()
                    .map(|s| s.to_string())
                    .collect(),
            ),
            limit: Some(20),
            ..Default::default()
        },
    )?;

    Ok(DashboardStats {
        active_phase: active_phase(&conn)?,
        total_content,
        total_done,
        total_pending,
        today_total,
        today_done,
        overdue,
        status_counts: status_counts(&conn, None)?,
        type_progress: type_progress(&conn)?,
        next_30_days,
        today: today_items,
        upcoming,
    })
}

#[tauri::command]
pub fn report_bundle(
    db: State<Db>,
    from: Option<String>,
    to: Option<String>,
) -> Result<ReportBundle> {
    let conn = with_conn!(db);
    report_bundle_inner(&conn, from, to)
}

pub fn report_bundle_inner(
    conn: &Connection,
    from: Option<String>,
    to: Option<String>,
) -> Result<ReportBundle> {
    // The window is the month behind and the month ahead unless a caller asks
    // for something narrower — the screen itself no longer offers a picker.
    let from = from.unwrap_or_else(|| fmt_date(today() - chrono::Duration::days(29)));
    let to = to.unwrap_or_else(|| fmt_date(today() + chrono::Duration::days(29)));
    let today_s = today_str();

    let total_content: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0",
        [],
        |r| r.get(0),
    )?;
    let total_done: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND status IN ('scheduled','published')",
        [],
        |r| r.get(0),
    )?;
    let total_remaining: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND status IN ('pending','ready')",
        [],
        |r| r.get(0),
    )?;
    let overdue: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 0 AND planned_date < ?1
           AND status IN ('pending','ready')",
        [&today_s],
        |r| r.get(0),
    )?;
    let archived: i64 = conn.query_row(
        "SELECT COUNT(*) FROM content WHERE archived = 1",
        [],
        |r| r.get(0),
    )?;

    Ok(ReportBundle {
        generated_at: now_iso(),
        from: from.clone(),
        to: to.clone(),
        total_content,
        total_done,
        // Cancelled items will never be uploaded, so they are not left to do.
        total_remaining,
        overdue,
        archived,
        status_counts: status_counts(conn, None)?,
        type_progress: type_progress(conn)?,
        phases: list_phases_inner(conn, true)?,
        playlists: group_stats(conn, "playlists")?,
        series: group_stats(conn, "series")?,
        daily: daily_status_counts(conn, &from, &to)?,
    })
}

#[tauri::command]
pub fn phase_status_counts(db: State<Db>, phase_id: i64) -> Result<Vec<StatusCount>> {
    let conn = with_conn!(db);
    status_counts(&conn, Some(phase_id))
}
