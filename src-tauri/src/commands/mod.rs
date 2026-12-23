pub mod backup;
pub mod channels;
pub mod content;
pub mod demo;
pub mod export;
pub mod phases;
pub mod playlists;
pub mod schedule;
pub mod series;
pub mod settings;
pub mod stats;
pub mod templates;

use rusqlite::Connection;

use crate::error::Result;
use crate::util::now_iso;

/// Statuses that count as "done" for progress maths — both mean the item is
/// on YouTube, one privately and one publicly.
pub const DONE_STATUSES: [&str; 2] = ["scheduled", "published"];
/// Still to finish or upload.
pub const OPEN_STATUSES: [&str; 2] = ["pending", "ready"];

/// The whole workflow: pending (not finished), ready (finished and waiting),
/// scheduled (uploaded to YouTube as private), published (live), cancelled.
pub const ALL_STATUSES: [&str; 5] =
    ["pending", "ready", "scheduled", "published", "cancelled"];

pub fn log(conn: &Connection, entity: &str, id: Option<i64>, action: &str, detail: &str) {
    let _ = conn.execute(
        "INSERT INTO activity_log (entity, entity_id, action, detail, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        rusqlite::params![entity, id, action, detail, now_iso()],
    );
}

/// Build a `?,?,?` placeholder list of the given length.
pub fn placeholders(n: usize) -> String {
    std::iter::repeat("?")
        .take(n)
        .collect::<Vec<_>>()
        .join(",")
}

pub fn validate_one_of(value: &str, allowed: &[&str], field: &str) -> Result<()> {
    if allowed.contains(&value) {
        Ok(())
    } else {
        Err(crate::error::AppError::invalid(format!(
            "invalid {field}: '{value}'"
        )))
    }
}
