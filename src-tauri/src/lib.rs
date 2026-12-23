mod channels;
mod commands;
mod db;
mod error;
mod models;
mod reminders;
#[cfg(test)]
mod tests;
mod util;

use tauri::Manager;

use crate::channels::Channels;
use crate::db::Db;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            std::fs::create_dir_all(&dir)?;

            let channels = Channels::new(dir.clone());
            // First run after channels arrived: adopt the single database this
            // app used to keep so nobody has to go looking for their work.
            let registry = if channels.registry_path().exists() {
                channels.read()?
            } else {
                channels::adopt_existing(&channels)?
            };

            // Nothing is open until a channel is chosen; the last one used is
            // reopened straight away so the picker only appears when it must.
            let database = Db::closed()?;
            if let Some(id) = registry.last_opened.as_ref() {
                if registry.channels.iter().any(|c| &c.id == id) {
                    let _ = database.attach(id, &channels.db_path(id));
                }
            }

            app.manage(database);
            app.manage(channels);
            reminders::start(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // phases
            commands::phases::list_phases,
            commands::phases::get_phase_cmd,
            commands::phases::create_phase,
            commands::phases::update_phase,
            commands::phases::set_phase_archived,
            commands::phases::delete_phase,
            commands::phases::reorder_phases,
            commands::phases::sync_phase_statuses,
            // content
            commands::content::list_content,
            commands::content::get_content_cmd,
            commands::content::create_content,
            commands::content::create_content_batch,
            commands::content::update_content,
            commands::content::delete_content,
            commands::content::duplicate_content,
            commands::content::bulk_update_content,
            commands::content::renumber_content,
            commands::content::next_content_number,
            commands::content::today_content,
            commands::content::calendar_range,
            // series and title bank
            commands::series::list_series,
            commands::series::create_series,
            commands::series::update_series,
            commands::series::set_series_archived,
            commands::series::delete_series,
            commands::series::next_series_number,
            commands::series::list_title_ideas,
            commands::series::add_title_idea,
            commands::series::add_title_ideas,
            commands::series::add_used_title_idea,
            commands::series::update_title_idea,
            commands::series::delete_title_idea,
            commands::series::set_title_idea_used,
            // playlists
            commands::playlists::list_playlists,
            commands::playlists::create_playlist,
            commands::playlists::update_playlist,
            commands::playlists::set_playlist_archived,
            commands::playlists::delete_playlist,
            commands::playlists::reorder_playlists,
            // templates
            commands::templates::list_templates,
            commands::templates::create_template,
            commands::templates::update_template,
            commands::templates::delete_template,
            // schedule
            commands::schedule::generate_schedule,
            commands::schedule::phase_free_slots,
            commands::schedule::clear_generated,
            // stats
            commands::stats::dashboard_stats,
            commands::stats::report_bundle,
            commands::stats::phase_status_counts,
            // settings
            commands::settings::get_settings,
            commands::settings::set_setting,
            commands::settings::set_settings,
            commands::settings::has_password,
            commands::settings::verify_password,
            commands::settings::set_password,
            commands::settings::database_path,
            commands::settings::recent_activity,
            // channels
            commands::channels::list_channels,
            commands::channels::current_channel,
            commands::channels::create_channel,
            commands::channels::update_channel,
            commands::channels::delete_channel,
            commands::channels::open_channel,
            commands::channels::close_channel,
            // export
            commands::export::export_data,
            commands::export::export_all_json,
            commands::export::write_text_file,
            commands::export::write_binary_file,
            commands::demo::clear_all_data,
            // backup
            commands::backup::list_backups,
            commands::backup::create_backup,
            commands::backup::restore_backup,
            commands::backup::delete_backup,
            commands::backup::auto_backup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
