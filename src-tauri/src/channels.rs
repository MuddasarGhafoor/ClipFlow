use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, Result};

/// One YouTube channel, and the database that holds everything about it.
/// Channels never share data: each one is its own SQLite file under
/// `channels/<id>/`, so deleting a channel is deleting a folder.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_color")]
    pub color: String,
    #[serde(default)]
    pub created_at: String,
}

fn default_color() -> String {
    "#6366f1".to_string()
}

/// A channel plus what the picker shows on its card - read straight off the
/// channel's own database, so the numbers are never a stale copy.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelCard {
    #[serde(flatten)]
    pub channel: Channel,
    pub content_count: i64,
    pub phase_count: i64,
    pub size_bytes: u64,
    pub last_opened: bool,
    /// A password guards this channel.
    pub locked: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registry {
    #[serde(default)]
    pub channels: Vec<Channel>,
    #[serde(default)]
    pub last_opened: Option<String>,
}

/// The app-data root, and the registry file inside it. Held in Tauri state so
/// commands can find channels without re-resolving paths.
pub struct Channels {
    pub root: PathBuf,
    lock: Mutex<()>,
}

impl Channels {
    pub fn new(root: PathBuf) -> Self {
        Channels {
            root,
            lock: Mutex::new(()),
        }
    }

    pub fn registry_path(&self) -> PathBuf {
        self.root.join("channels.json")
    }

    pub fn dir_for(&self, id: &str) -> PathBuf {
        self.root.join("channels").join(id)
    }

    pub fn db_path(&self, id: &str) -> PathBuf {
        self.dir_for(id).join("clipflow.db")
    }

    pub fn read(&self) -> Result<Registry> {
        let path = self.registry_path();
        if !path.exists() {
            return Ok(Registry::default());
        }
        let raw = std::fs::read_to_string(&path)?;
        serde_json::from_str(&raw)
            .map_err(|e| AppError::invalid(format!("channels.json is unreadable: {e}")))
    }

    pub fn write(&self, registry: &Registry) -> Result<()> {
        let _guard = self
            .lock
            .lock()
            .map_err(|_| AppError::invalid("channel registry lock poisoned"))?;
        std::fs::create_dir_all(&self.root)?;
        let json = serde_json::to_string_pretty(registry)
            .map_err(|e| AppError::invalid(format!("could not write channels.json: {e}")))?;
        // Written beside and swapped in, so a crash never leaves half a file.
        let draft = self.root.join("channels.json.tmp");
        std::fs::write(&draft, json)?;
        std::fs::rename(&draft, self.registry_path())?;
        Ok(())
    }

    pub fn find(&self, id: &str) -> Result<Channel> {
        self.read()?
            .channels
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| AppError::not_found(format!("channel {id}")))
    }
}

/// Ids are timestamps plus a counter: sortable, filename-safe, and unique
/// without pulling in a uuid crate for something only ever seen in a path.
pub fn new_id(existing: &[Channel]) -> String {
    let stamp = chrono::Local::now().format("%Y%m%d%H%M%S").to_string();
    let mut id = format!("ch-{stamp}");
    let mut n = 1;
    while existing.iter().any(|c| c.id == id) {
        id = format!("ch-{stamp}-{n}");
        n += 1;
    }
    id
}

/// Counts for a channel card, read without migrating: a database from an
/// older build still shows its numbers instead of an error.
pub fn peek(path: &Path) -> (i64, i64, u64) {
    let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let Ok(conn) = rusqlite::Connection::open(path) else {
        return (0, 0, size);
    };
    let count = |sql: &str| -> i64 { conn.query_row(sql, [], |r| r.get(0)).unwrap_or(0) };
    (
        count("SELECT COUNT(*) FROM content"),
        count("SELECT COUNT(*) FROM phases"),
        size,
    )
}

/// The channel's stored password hash, or nothing when it has none. Unlike the
/// counts this must not guess: a database that cannot be read is an error, not
/// an unlocked channel.
pub fn stored_password(path: &Path) -> Result<Option<String>> {
    if !path.exists() {
        return Ok(None);
    }
    let conn = rusqlite::Connection::open(path)?;
    let hash = crate::commands::settings::get_value(&conn, "password_hash")?;
    Ok(hash.filter(|h| !h.is_empty()))
}

/// First run after the update: the single database this app used to keep
/// becomes the first channel. The original is renamed rather than deleted, so
/// there is always a way back.
pub fn adopt_existing(channels: &Channels) -> Result<Registry> {
    let mut registry = Registry::default();
    let legacy = channels.root.join("clipflow.db");
    if !legacy.exists() {
        channels.write(&registry)?;
        return Ok(registry);
    }

    let id = new_id(&registry.channels);
    let target = channels.db_path(&id);
    std::fs::create_dir_all(channels.dir_for(&id))?;

    // VACUUM INTO writes one clean file, folding in any -wal left behind.
    let conn = rusqlite::Connection::open(&legacy)?;
    conn.execute("VACUUM INTO ?1", [target.to_string_lossy().to_string()])?;
    drop(conn);

    // Keep the old files as a safety net, out of the way of a second adoption.
    let keep = channels.root.join("clipflow-pre-channels.db");
    let _ = std::fs::rename(&legacy, &keep);
    for suffix in ["-wal", "-shm"] {
        let side = PathBuf::from(format!("{}{suffix}", legacy.to_string_lossy()));
        let _ = std::fs::remove_file(side);
    }

    registry.channels.push(Channel {
        id: id.clone(),
        name: "My Channel".to_string(),
        description: "Everything ClipFlow held before channels existed.".to_string(),
        color: default_color(),
        created_at: crate::util::now_iso(),
    });
    registry.last_opened = Some(id);
    channels.write(&registry)?;
    Ok(registry)
}
