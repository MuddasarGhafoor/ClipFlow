use std::collections::HashSet;
use std::time::Duration;

use chrono::{Local, NaiveDateTime};
use rusqlite::{params, Connection};
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

use crate::commands::settings::get_value;
use crate::db::Db;
use crate::error::Result;
use crate::util::{fmt_date, parse_date, parse_time};

/// How often the open channel is looked at.
const EVERY: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Due {
    pub id: i64,
    pub name: String,
    pub at: NaiveDateTime,
}

/// Items not uploaded yet whose time comes within the reminder window. Late
/// ones are left to the "Overdue" count, bar the minute a check may be behind.
pub fn due_soon(conn: &Connection, now: NaiveDateTime) -> Result<Vec<Due>> {
    if get_value(conn, "notifications_enabled")?.as_deref() == Some("false") {
        return Ok(Vec::new());
    }
    let minutes = get_value(conn, "notify_upcoming_minutes")?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(60)
        .clamp(0, 7 * 24 * 60);
    let from = now - chrono::Duration::minutes(1);
    let until = now + chrono::Duration::minutes(minutes);
    // Titles stay out of the notification when the channel is locked away.
    let private = get_value(conn, "password_hash")?.is_some_and(|h| !h.is_empty());

    let mut stmt = conn.prepare(
        "SELECT id, content_type, content_number, title, planned_date, planned_time
           FROM content
          WHERE archived = 0 AND status IN ('pending','ready')
            AND planned_date BETWEEN ?1 AND ?2 AND planned_time IS NOT NULL
          ORDER BY planned_date, planned_time, id",
    )?;
    let rows = stmt.query_map(
        params![fmt_date(from.date()), fmt_date(until.date())],
        |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
            ))
        },
    )?;
    let mut out = Vec::new();
    for row in rows {
        let (id, kind, number, title, date, time) = row?;
        let (Ok(date), Ok(time)) = (parse_date(&date), parse_time(&time)) else {
            continue;
        };
        let at = date.and_time(time);
        if at < from || at > until {
            continue;
        }
        let name = if private || title.trim().is_empty() {
            let kind = if kind == "video" { "Video" } else { "Short" };
            format!("{kind} {number}")
        } else {
            title.trim().to_string()
        };
        out.push(Due { id, name, at });
    }
    Ok(out)
}

/// One notification for everything that came up, as a heading and a text.
pub fn wording(due: &[Due], now: NaiveDateTime) -> (String, String) {
    let when = |at: NaiveDateTime| {
        let time = at.format("%I:%M %p").to_string();
        let time = time.trim_start_matches('0');
        match (at.date() - now.date()).num_days() {
            0 => time.to_string(),
            1 => format!("tomorrow, {time}"),
            _ => format!("{}, {time}", at.format("%b %-d")),
        }
    };
    if let [one] = due {
        return (format!("Upload due {}", when(one.at)), one.name.clone());
    }
    let mut lines: Vec<String> = due
        .iter()
        .take(3)
        .map(|d| format!("{} - {}", when(d.at), d.name))
        .collect();
    if due.len() > 3 {
        lines.push(format!("and {} more", due.len() - 3));
    }
    (format!("{} uploads due soon", due.len()), lines.join("\n"))
}

/// Watch the open channel for as long as the app runs.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        // An item moved to another time earns a new reminder.
        let mut told: HashSet<(String, i64, NaiveDateTime)> = HashSet::new();
        loop {
            std::thread::sleep(EVERY);
            let now = Local::now().naive_local();
            let (channel, mut due) = {
                let db = app.state::<Db>();
                if !db.is_open() {
                    continue;
                }
                let Ok(conn) = db.conn.lock() else { return };
                let channel = db.channel.lock().ok().and_then(|c| c.clone());
                (channel.unwrap_or_default(), due_soon(&conn, now).unwrap_or_default())
            };
            told.retain(|(_, _, at)| *at >= now - chrono::Duration::minutes(5));
            due.retain(|d| told.insert((channel.clone(), d.id, d.at)));
            if due.is_empty() {
                continue;
            }
            let (title, body) = wording(&due, now);
            let _ = app.notification().builder().title(title).body(body).show();
        }
    });
}
