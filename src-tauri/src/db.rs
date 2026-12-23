use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use rusqlite::Connection;

use crate::error::Result;

/// Application-wide database handle held in Tauri state.
///
/// The connection is swappable because a channel switch points the whole app
/// at a different file. Until a channel is opened it holds a scratch in-memory
/// database and `open` is false, so every command fails loudly rather than
/// quietly writing somewhere nobody will look.
pub struct Db {
    pub conn: Mutex<Connection>,
    pub path: Mutex<PathBuf>,
    open: AtomicBool,
    /// Which channel the live connection belongs to.
    pub channel: Mutex<Option<String>>,
}

impl Db {
    /// A closed handle — no channel chosen yet.
    pub fn closed() -> Result<Self> {
        Ok(Db {
            conn: Mutex::new(Connection::open_in_memory()?),
            path: Mutex::new(PathBuf::new()),
            open: AtomicBool::new(false),
            channel: Mutex::new(None),
        })
    }

    pub fn is_open(&self) -> bool {
        self.open.load(Ordering::SeqCst)
    }

    /// Point the app at a channel's database, closing whatever was open.
    pub fn attach(&self, channel_id: &str, path: &Path) -> Result<()> {
        let next = open_connection(path)?;
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| crate::error::AppError::invalid("database lock poisoned"))?;
        let old = std::mem::replace(&mut *guard, next);
        let _ = old.close();
        *self
            .path
            .lock()
            .map_err(|_| crate::error::AppError::invalid("database lock poisoned"))? =
            path.to_path_buf();
        *self
            .channel
            .lock()
            .map_err(|_| crate::error::AppError::invalid("database lock poisoned"))? =
            Some(channel_id.to_string());
        self.open.store(true, Ordering::SeqCst);
        Ok(())
    }

    /// Let go of the current channel — the picker is showing again.
    pub fn detach(&self) -> Result<()> {
        self.open.store(false, Ordering::SeqCst);
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| crate::error::AppError::invalid("database lock poisoned"))?;
        let old = std::mem::replace(&mut *guard, Connection::open_in_memory()?);
        let _ = old.close();
        *self
            .channel
            .lock()
            .map_err(|_| crate::error::AppError::invalid("database lock poisoned"))? = None;
        Ok(())
    }

    /// The file the live connection is bound to.
    pub fn file(&self) -> Result<PathBuf> {
        Ok(self
            .path
            .lock()
            .map_err(|_| crate::error::AppError::invalid("database lock poisoned"))?
            .clone())
    }
}

/// Open a database file with the app's pragmas and bring its schema up to
/// date. Restoring a backup goes through here too — an old backup must be
/// migrated on the way in, or the app would run against a stale schema.
pub fn open_connection(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    migrate(&conn)?;
    Ok(conn)
}

/// A migrated, seeded in-memory database for tests.
#[cfg(test)]
pub fn test_conn() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    migrate(&conn)?;
    Ok(conn)
}

/// Convenience macro-free accessor used by every command module. Refuses to
/// hand out a connection when no channel is open.
#[macro_export]
macro_rules! with_conn {
    ($db:expr) => {{
        if !$db.is_open() {
            return Err($crate::error::AppError::invalid(
                "no channel is open — pick one first",
            ));
        }
        $db.conn
            .lock()
            .map_err(|_| $crate::error::AppError::invalid("database lock poisoned"))?
    }};
}

const MIGRATIONS: &[&str] = &[
    // ---- v1: full baseline schema -------------------------------------
    r#"
CREATE TABLE settings (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);

CREATE TABLE phases (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT    NOT NULL,
    description     TEXT    NOT NULL DEFAULT '',
    start_date      TEXT    NOT NULL,
    end_date        TEXT    NOT NULL,
    status          TEXT    NOT NULL DEFAULT 'upcoming',
    shorts_per_day  INTEGER NOT NULL DEFAULT 0,
    videos_per_day  INTEGER NOT NULL DEFAULT 0,
    color           TEXT    NOT NULL DEFAULT '#6366f1',
    notes           TEXT    NOT NULL DEFAULT '',
    sort_order      INTEGER NOT NULL DEFAULT 0,
    archived        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL,
    updated_at      TEXT    NOT NULL,
    CHECK (status IN ('upcoming','active','completed','paused'))
);
CREATE INDEX idx_phases_status ON phases(status);
CREATE INDEX idx_phases_dates  ON phases(start_date, end_date);

-- Upload times belonging to a phase. days_mask is a 7-bit weekday bitmask
-- where bit 0 = Monday ... bit 6 = Sunday (127 = every day).
CREATE TABLE phase_slots (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    phase_id     INTEGER NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
    content_type TEXT    NOT NULL,
    slot_time    TEXT    NOT NULL,
    days_mask    INTEGER NOT NULL DEFAULT 127,
    sort_order   INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL,
    CHECK (content_type IN ('short','video'))
);
CREATE INDEX idx_slots_phase ON phase_slots(phase_id);

CREATE TABLE playlists (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT    NOT NULL,
    description  TEXT    NOT NULL DEFAULT '',
    notes        TEXT    NOT NULL DEFAULT '',
    youtube_url  TEXT    NOT NULL DEFAULT '',
    color        TEXT    NOT NULL DEFAULT '#0ea5e9',
    sort_order   INTEGER NOT NULL DEFAULT 0,
    archived     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL
);

CREATE TABLE templates (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    kind         TEXT    NOT NULL,
    body         TEXT    NOT NULL DEFAULT '',
    content_type TEXT,
    is_default   INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL,
    CHECK (kind IN ('title','description','tags','content')),
    CHECK (content_type IS NULL OR content_type IN ('short','video'))
);
CREATE INDEX idx_templates_kind ON templates(kind);

CREATE TABLE content (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    content_number  INTEGER NOT NULL,
    content_type    TEXT    NOT NULL,
    title           TEXT    NOT NULL DEFAULT '',
    description     TEXT    NOT NULL DEFAULT '',
    tags            TEXT    NOT NULL DEFAULT '',
    phase_id        INTEGER REFERENCES phases(id)    ON DELETE SET NULL,
    playlist_id     INTEGER REFERENCES playlists(id) ON DELETE SET NULL,
    status          TEXT    NOT NULL DEFAULT 'planned',
    youtube_state   TEXT    NOT NULL DEFAULT 'not_uploaded',
    planned_date    TEXT,
    planned_time    TEXT,
    uploaded_at     TEXT,
    video_url       TEXT    NOT NULL DEFAULT '',
    notes           TEXT    NOT NULL DEFAULT '',
    series          TEXT    NOT NULL DEFAULT '',
    series_number   INTEGER,
    archived        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL,
    updated_at      TEXT    NOT NULL,
    CHECK (content_type IN ('short','video')),
    CHECK (status IN ('idea','planned','pending','in_progress','ready',
                      'scheduled','uploaded','published','cancelled','skipped')),
    CHECK (youtube_state IN ('not_uploaded','uploaded','scheduled','public','unlisted','private'))
);
CREATE UNIQUE INDEX idx_content_number  ON content(content_type, content_number);
CREATE INDEX        idx_content_phase   ON content(phase_id);
CREATE INDEX        idx_content_status  ON content(status);
CREATE INDEX        idx_content_date    ON content(planned_date);
CREATE INDEX        idx_content_playlist ON content(playlist_id);
CREATE UNIQUE INDEX idx_content_series  ON content(series, series_number)
    WHERE series <> '' AND series_number IS NOT NULL;

CREATE TABLE activity_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    entity      TEXT NOT NULL,
    entity_id   INTEGER,
    action      TEXT NOT NULL,
    detail      TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL
);
CREATE INDEX idx_activity_created ON activity_log(created_at DESC);
"#,
    // ---- v2: series as a first-class entity, slots keyed by series,
    //          and a per-series bank of title ideas ---------------------
    r#"
CREATE TABLE series (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    -- Prefix used in generated titles and descriptions, e.g. "Barricade #012".
    number_label TEXT    NOT NULL DEFAULT '',
    playlist_id  INTEGER REFERENCES playlists(id) ON DELETE SET NULL,
    description  TEXT    NOT NULL DEFAULT '',
    color        TEXT    NOT NULL DEFAULT '#8b5cf6',
    sort_order   INTEGER NOT NULL DEFAULT 0,
    archived     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL
);
CREATE UNIQUE INDEX idx_series_name ON series(name);

-- Carry any free-text series values over into the new table.
INSERT INTO series (name, number_label, created_at, updated_at)
SELECT DISTINCT series, series, datetime('now'), datetime('now')
  FROM content WHERE series <> '';

ALTER TABLE content ADD COLUMN series_id INTEGER REFERENCES series(id) ON DELETE SET NULL;
UPDATE content
   SET series_id = (SELECT s.id FROM series s WHERE s.name = content.series)
 WHERE series <> '';

DROP INDEX idx_content_series;
ALTER TABLE content DROP COLUMN series;

CREATE INDEX idx_content_series_id ON content(series_id);
CREATE UNIQUE INDEX idx_content_series_number ON content(series_id, series_number)
    WHERE series_id IS NOT NULL AND series_number IS NOT NULL;

ALTER TABLE phase_slots ADD COLUMN series_id INTEGER REFERENCES series(id) ON DELETE SET NULL;

CREATE TABLE title_ideas (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    series_id         INTEGER REFERENCES series(id) ON DELETE CASCADE,
    category          TEXT    NOT NULL DEFAULT '',
    body              TEXT    NOT NULL,
    used_at           TEXT,
    used_by_content_id INTEGER REFERENCES content(id) ON DELETE SET NULL,
    sort_order        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT    NOT NULL
);
CREATE INDEX idx_title_ideas_series ON title_ideas(series_id, used_at);
"#,
    // ---- v3: days that break the phase's normal cadence ---------------
    r#"
CREATE TABLE phase_day_overrides (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    phase_id   INTEGER NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
    day        TEXT    NOT NULL,
    shorts     INTEGER NOT NULL DEFAULT 0,
    videos     INTEGER NOT NULL DEFAULT 0,
    -- Optional comma separated HH:MM list picking which upload times run.
    times      TEXT    NOT NULL DEFAULT '',
    note       TEXT    NOT NULL DEFAULT '',
    created_at TEXT    NOT NULL
);
CREATE UNIQUE INDEX idx_day_override ON phase_day_overrides(phase_id, day);
"#,
    // ---- v4: templates become a plain bank -----------------------------
    // Three kinds only, and nothing but a name, a kind and a body. The
    // 'content' kind, the Short/Video pairing and the is_default flag are
    // all gone; how templates get applied is decided per item instead.
    r#"
CREATE TABLE templates_v4 (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    kind         TEXT    NOT NULL,
    body         TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL,
    CHECK (kind IN ('title','description','tags'))
);

-- 'content' templates have nowhere to go, so they are dropped. Everything
-- else keeps its id, name and body.
INSERT INTO templates_v4 (id, name, kind, body, created_at, updated_at)
SELECT id, name, kind, body, created_at, updated_at
  FROM templates
 WHERE kind IN ('title','description','tags');

DROP TABLE templates;
ALTER TABLE templates_v4 RENAME TO templates;
CREATE INDEX idx_templates_kind ON templates(kind);
"#,
    // ---- v5: templates are descriptions and tags only ------------------
    // Title banks belong to a series, not here. Any 'title' templates are
    // dropped: there is no series to attach them to without guessing.
    r#"
CREATE TABLE templates_v5 (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT    NOT NULL,
    kind         TEXT    NOT NULL,
    body         TEXT    NOT NULL DEFAULT '',
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL,
    CHECK (kind IN ('description','tags'))
);

INSERT INTO templates_v5 (id, name, kind, body, created_at, updated_at)
SELECT id, name, kind, body, created_at, updated_at
  FROM templates
 WHERE kind IN ('description','tags');

DROP TABLE templates;
ALTER TABLE templates_v5 RENAME TO templates;
CREATE INDEX idx_templates_kind ON templates(kind);
"#,
    // ---- v6: a series is just a grouping ------------------------------
    // It no longer carries a default playlist. Generated content takes the
    // playlist chosen in the Generate dialog instead.
    r#"
ALTER TABLE series DROP COLUMN playlist_id;
"#,
    // ---- v7: title ideas are a flat list ------------------------------
    // Categories ("Curiosity", "Satisfying") added a layer nobody wanted;
    // sorting the bank covers what they were for.
    r#"
DROP INDEX IF EXISTS idx_title_ideas_series;
ALTER TABLE title_ideas DROP COLUMN category;
CREATE INDEX idx_title_ideas_series ON title_ideas(series_id, used_at);
"#,
    // ---- v8: five statuses, and no separate YouTube state -------------
    // Status now says everything: pending (not finished), ready (finished),
    // scheduled (on YouTube, private), published (live), cancelled. The
    // CHECK has to change, so the table is rebuilt.
    //
    // Foreign keys go off for the swap: title_ideas.used_by_content_id
    // references content, and dropping the old table with them on would
    // fire ON DELETE SET NULL and cut every idea loose from its item.
    r#"
PRAGMA foreign_keys = OFF;

CREATE TABLE content_v8 (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    content_number  INTEGER NOT NULL,
    content_type    TEXT    NOT NULL,
    title           TEXT    NOT NULL DEFAULT '',
    description     TEXT    NOT NULL DEFAULT '',
    tags            TEXT    NOT NULL DEFAULT '',
    phase_id        INTEGER REFERENCES phases(id)    ON DELETE SET NULL,
    playlist_id     INTEGER REFERENCES playlists(id) ON DELETE SET NULL,
    status          TEXT    NOT NULL DEFAULT 'pending',
    planned_date    TEXT,
    planned_time    TEXT,
    uploaded_at     TEXT,
    video_url       TEXT    NOT NULL DEFAULT '',
    notes           TEXT    NOT NULL DEFAULT '',
    series_id       INTEGER REFERENCES series(id) ON DELETE SET NULL,
    series_number   INTEGER,
    archived        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL,
    updated_at      TEXT    NOT NULL,
    CHECK (content_type IN ('short','video')),
    CHECK (status IN ('pending','ready','scheduled','published','cancelled'))
);

INSERT INTO content_v8
    (id, content_number, content_type, title, description, tags, phase_id,
     playlist_id, status, planned_date, planned_time, uploaded_at, video_url,
     notes, series_id, series_number, archived, created_at, updated_at)
SELECT id, content_number, content_type, title, description, tags, phase_id,
       playlist_id,
       CASE status
           WHEN 'ready'      THEN 'ready'
           WHEN 'scheduled'  THEN 'scheduled'
           WHEN 'uploaded'   THEN 'scheduled'
           WHEN 'published'  THEN 'published'
           WHEN 'cancelled'  THEN 'cancelled'
           WHEN 'skipped'    THEN 'cancelled'
           ELSE 'pending'
       END,
       planned_date, planned_time, uploaded_at, video_url, notes,
       series_id, series_number, archived, created_at, updated_at
  FROM content;

DROP TABLE content;
ALTER TABLE content_v8 RENAME TO content;

CREATE UNIQUE INDEX idx_content_number   ON content(content_type, content_number);
CREATE INDEX        idx_content_phase    ON content(phase_id);
CREATE INDEX        idx_content_status   ON content(status);
CREATE INDEX        idx_content_date     ON content(planned_date);
CREATE INDEX        idx_content_playlist ON content(playlist_id);
CREATE INDEX        idx_content_series_id ON content(series_id);
CREATE UNIQUE INDEX idx_content_series_number ON content(series_id, series_number)
    WHERE series_id IS NOT NULL AND series_number IS NOT NULL;

PRAGMA foreign_keys = ON;
"#,
    // ---- v9: remember what Generate made ------------------------------
    // "Clear generated" may only take back items nobody has touched, so the
    // mark goes on with generation and comes off with the first edit. Older
    // rows are marked when they arrived in one go and never changed since.
    r#"
ALTER TABLE content ADD COLUMN generated INTEGER NOT NULL DEFAULT 0;
UPDATE content SET generated = 1
 WHERE phase_id IS NOT NULL AND updated_at = created_at
   AND EXISTS (SELECT 1 FROM content o
                WHERE o.phase_id = content.phase_id
                  AND o.created_at = content.created_at AND o.id <> content.id);
"#,
    // ---- v10: which titles were typed on an item ----------------------
    // A bank title goes back when its item is renamed. One that only exists
    // because it was typed on that item is replaced instead, or every fixed
    // typo would be waiting in the bank as a free title.
    r#"
ALTER TABLE title_ideas ADD COLUMN typed INTEGER NOT NULL DEFAULT 0;
"#,
];

/// The schema this build writes. A file above it came from a newer ClipFlow.
pub fn schema_version() -> i64 {
    MIGRATIONS.len() as i64
}

fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    let current = version as usize;

    for (idx, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        conn.execute_batch(sql)?;
        conn.pragma_update(None, "user_version", (idx + 1) as i64)?;
    }

    if current == 0 {
        seed(conn)?;
    }
    Ok(())
}

#[cfg(test)]
mod migration_tests {
    use super::*;

    /// A database created before series existed must keep its content and have
    /// its free-text series values promoted into real series rows.
    #[test]
    fn upgrades_a_v1_database_without_losing_content() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1i64).unwrap();

        conn.execute_batch(
            "INSERT INTO content (content_number, content_type, title, series, series_number,
                                  created_at, updated_at)
             VALUES (1, 'short', 'Old one', 'Barricade', 1, '2026-08-01', '2026-08-01'),
                    (2, 'short', 'Old two', 'Barricade', 2, '2026-08-01', '2026-08-01'),
                    (3, 'short', 'No series', '',        NULL, '2026-08-01', '2026-08-01');",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let version: i64 = conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version as usize, MIGRATIONS.len());

        let content: i64 = conn
            .query_row("SELECT COUNT(*) FROM content", [], |r| r.get(0))
            .unwrap();
        assert_eq!(content, 3, "existing content must survive the upgrade");

        // One series row was created, and both its items point at it.
        let series: Vec<(i64, String)> = conn
            .prepare("SELECT id, name FROM series")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(series.len(), 1);
        assert_eq!(series[0].1, "Barricade");

        let linked: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM content WHERE series_id = ?1",
                [series[0].0],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(linked, 2);

        let orphan: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM content WHERE series_id IS NULL",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(orphan, 1);

        // Running migrate again is a no-op rather than an error.
        migrate(&conn).unwrap();
    }

    /// Ten statuses collapse to five, and the YouTube-state column goes.
    /// Rebuilding `content` must not disturb the title ideas pointing at it.
    #[test]
    fn collapsing_statuses_keeps_content_and_its_title_ideas() {
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1i64).unwrap();

        conn.execute_batch(
            "INSERT INTO content (id, content_number, content_type, title, status,
                                  youtube_state, created_at, updated_at)
             VALUES (1, 1, 'short', 'Idea',     'idea',        'not_uploaded', 'x', 'x'),
                    (2, 2, 'short', 'Planned',  'planned',     'not_uploaded', 'x', 'x'),
                    (3, 3, 'short', 'Working',  'in_progress', 'not_uploaded', 'x', 'x'),
                    (4, 4, 'short', 'Ready',    'ready',       'not_uploaded', 'x', 'x'),
                    (5, 5, 'short', 'Up',       'uploaded',    'uploaded',     'x', 'x'),
                    (6, 6, 'short', 'Live',     'published',   'public',       'x', 'x'),
                    (7, 7, 'short', 'Skipped',  'skipped',     'not_uploaded', 'x', 'x');",
        )
        .unwrap();

        migrate(&conn).unwrap();

        // A title idea claimed by content 6 must still point at it afterwards.
        conn.execute_batch(
            "INSERT INTO series (name, number_label, description, color, sort_order,
                                 archived, created_at, updated_at)
             VALUES ('Barricade', 'Barricade', '', '#000', 0, 0, 'x', 'x');
             INSERT INTO title_ideas (series_id, body, used_at, used_by_content_id,
                                      sort_order, created_at)
             VALUES (1, 'Taken title', 'x', 6, 0, 'x');",
        )
        .unwrap();

        let statuses: Vec<(i64, String)> = conn
            .prepare("SELECT id, status FROM content ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(
            statuses,
            vec![
                (1, "pending".to_string()),
                (2, "pending".to_string()),
                (3, "pending".to_string()),
                (4, "ready".to_string()),
                (5, "scheduled".to_string()),
                (6, "published".to_string()),
                (7, "cancelled".to_string()),
            ]
        );

        // The column is gone and the CHECK refuses anything outside the five.
        assert!(conn.prepare("SELECT youtube_state FROM content").is_err());
        assert!(conn
            .execute(
                "INSERT INTO content (content_number, content_type, status,
                                      created_at, updated_at)
                 VALUES (99, 'short', 'planned', 'x', 'x')",
                [],
            )
            .is_err());

        let linked: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM title_ideas WHERE used_by_content_id = 6",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(linked, 1, "title ideas must survive the table rebuild");
    }

    /// Templates end up as description and tags only, carrying nothing but a
    /// name, a kind and a body. 'content' and 'title' templates are dropped —
    /// the first has no home, the second belongs to a series' title bank.
    #[test]
    fn slimming_templates_keeps_descriptions_and_tags_only() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1i64).unwrap();

        conn.execute_batch(
            "INSERT INTO templates (name, kind, body, content_type, is_default,
                                    created_at, updated_at)
             VALUES ('Barricade titles', 'title',       'One\nTwo',   NULL,    0, 'x', 'x'),
                    ('Short desc',       'description', 'Ep {number}', 'short', 1, 'x', 'x'),
                    ('Tags',             'tags',        'a, b',       NULL,    1, 'x', 'x'),
                    ('Whole item',       'content',     'gone',       NULL,    0, 'x', 'x');",
        )
        .unwrap();

        migrate(&conn).unwrap();

        let kept: Vec<(String, String, String)> = conn
            .prepare("SELECT name, kind, body FROM templates ORDER BY name")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(kept.len(), 2, "only description and tags survive");
        assert_eq!(kept[0], ("Short desc".into(), "description".into(), "Ep {number}".into()));
        assert_eq!(kept[1], ("Tags".into(), "tags".into(), "a, b".into()));

        // The dropped columns really are gone.
        assert!(conn.prepare("SELECT is_default FROM templates").is_err());
        assert!(conn.prepare("SELECT content_type FROM templates").is_err());

        // And the table refuses a title outright.
        assert!(conn
            .execute(
                "INSERT INTO templates (name, kind, body, created_at, updated_at)
                 VALUES ('t', 'title', '', 'x', 'x')",
                [],
            )
            .is_err());
    }
}

fn seed(conn: &Connection) -> Result<()> {
    let now = crate::util::now_iso();

    let defaults: &[(&str, &str)] = &[
        ("theme", "light"),
        ("accent", "indigo"),
        ("density", "comfortable"),
        ("date_format", "yyyy-MM-dd"),
        ("time_format", "HH:mm"),
        ("default_content_type", "short"),
        ("default_status", "pending"),
        ("auto_lock_minutes", "0"),
        ("password_hash", ""),
        ("notifications_enabled", "true"),
        ("notify_upcoming_minutes", "60"),
        ("auto_backup_enabled", "true"),
        ("auto_backup_keep", "10"),
        ("backup_dir", ""),
        ("shorts_number_start", "1"),
        ("videos_number_start", "1"),
    ];
    for (k, v) in defaults {
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)",
            rusqlite::params![k, v, now],
        )?;
    }

    // No starter templates: the bank begins empty and you fill it yourself.
    Ok(())
}
