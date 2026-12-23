use tauri::State;

use crate::channels::{new_id, peek, stored_password, Channel, ChannelCard, Channels};
use crate::db::Db;
use crate::commands::settings::password_matches;
use crate::error::{AppError, Result};
use crate::util::now_iso;

/// Every channel with the numbers its card shows.
#[tauri::command]
pub fn list_channels(channels: State<Channels>) -> Result<Vec<ChannelCard>> {
    let registry = channels.read()?;
    let last = registry.last_opened.clone();
    Ok(registry
        .channels
        .into_iter()
        .map(|c| {
            let path = channels.db_path(&c.id);
            let (content_count, phase_count, size_bytes) = peek(&path);
            ChannelCard {
                last_opened: last.as_deref() == Some(c.id.as_str()),
                // Unreadable counts as locked: better one question too many.
                locked: !matches!(stored_password(&path), Ok(None)),
                channel: c,
                content_count,
                phase_count,
                size_bytes,
            }
        })
        .collect())
}

/// The channel the app is inside right now, if any.
#[tauri::command]
pub fn current_channel(db: State<Db>, channels: State<Channels>) -> Result<Option<Channel>> {
    let id = db
        .channel
        .lock()
        .map_err(|_| AppError::invalid("database lock poisoned"))?
        .clone();
    match id {
        Some(id) => Ok(channels.find(&id).ok()),
        None => Ok(None),
    }
}

#[tauri::command]
pub fn create_channel(
    channels: State<Channels>,
    name: String,
    description: String,
    color: String,
) -> Result<Channel> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::invalid("a channel needs a name"));
    }
    let mut registry = channels.read()?;
    let channel = Channel {
        id: new_id(&registry.channels),
        name,
        description: description.trim().to_string(),
        color: if color.trim().is_empty() {
            "#6366f1".to_string()
        } else {
            color
        },
        created_at: now_iso(),
    };
    // Create the database up front, so a new channel is usable immediately
    // and a failure here happens before anything is registered.
    std::fs::create_dir_all(channels.dir_for(&channel.id))?;
    let conn = crate::db::open_connection(&channels.db_path(&channel.id))?;
    let _ = conn.close();

    registry.channels.push(channel.clone());
    channels.write(&registry)?;
    Ok(channel)
}

#[tauri::command]
pub fn update_channel(
    channels: State<Channels>,
    id: String,
    name: String,
    description: String,
    color: String,
) -> Result<Channel> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::invalid("a channel needs a name"));
    }
    let mut registry = channels.read()?;
    let channel = registry
        .channels
        .iter_mut()
        .find(|c| c.id == id)
        .ok_or_else(|| AppError::not_found(format!("channel {id}")))?;
    channel.name = name;
    channel.description = description.trim().to_string();
    channel.color = color;
    let updated = channel.clone();
    channels.write(&registry)?;
    Ok(updated)
}

/// Delete a channel and everything in it - database, backups, the lot. A
/// channel with a password only goes when that password is given.
#[tauri::command]
pub fn delete_channel(
    db: State<Db>,
    channels: State<Channels>,
    id: String,
    password: Option<String>,
) -> Result<()> {
    delete_channel_inner(&db, &channels, &id, password.as_deref())
}

pub fn delete_channel_inner(
    db: &Db,
    channels: &Channels,
    id: &str,
    password: Option<&str>,
) -> Result<()> {
    let mut registry = channels.read()?;
    if !registry.channels.iter().any(|c| c.id == id) {
        return Err(AppError::not_found(format!("channel {id}")));
    }
    if let Some(stored) = stored_password(&channels.db_path(id))? {
        if !password.is_some_and(|p| password_matches(&stored, p)) {
            return Err(AppError::invalid("Incorrect password"));
        }
    }

    // Never delete the folder out from under a live connection.
    let live = db
        .channel
        .lock()
        .map_err(|_| AppError::invalid("database lock poisoned"))?
        .clone();
    if live.as_deref() == Some(id) {
        db.detach()?;
    }

    registry.channels.retain(|c| c.id != id);
    if registry.last_opened.as_deref() == Some(id) {
        registry.last_opened = None;
    }
    channels.write(&registry)?;
    let _ = std::fs::remove_dir_all(channels.dir_for(id));
    Ok(())
}

/// Point the whole app at this channel's database.
#[tauri::command]
pub fn open_channel(db: State<Db>, channels: State<Channels>, id: String) -> Result<Channel> {
    let channel = channels.find(&id)?;
    std::fs::create_dir_all(channels.dir_for(&id))?;
    db.attach(&id, &channels.db_path(&id))?;

    let mut registry = channels.read()?;
    registry.last_opened = Some(id);
    channels.write(&registry)?;
    Ok(channel)
}

/// Leave the current channel and go back to the picker.
#[tauri::command]
pub fn close_channel(db: State<Db>) -> Result<()> {
    db.detach()
}
