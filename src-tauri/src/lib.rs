mod agent;
mod agent_env;
mod backup;
mod database;
mod desktop;
mod fonts;
mod materials;
mod orb;
mod reminders;
mod timer;
mod updater;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        desktop::show_main_window(app);
    }));
    let app = builder
        .manage(desktop::DesktopState::default())
        .manage(orb::OrbState::default())
        .manage(timer::TimerStore::default())
        .manage(reminders::ReminderStore::default())
        .manage(agent::AgentState::default())
        .manage(materials::Media::default())
        .manage(updater::UpdateState::default())
        .register_asynchronous_uri_scheme_protocol("sgvideo", materials::stream)
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            desktop::setup_tray(app)?;
            #[cfg(windows)]
            {
                use tauri::Manager;
                if let Some(orb) = app.get_webview_window("orb") {
                    // Avoid the native border around a transparent undecorated window.
                    let _ = orb.set_shadow(false);
                }
            }
            timer::spawn_ticker(app.handle().clone());
            reminders::spawn_scheduler(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            agent::agent_api_set,
            agent::agent_respond,
            agent_env::agent_env_check,
            agent_env::agent_setup,
            agent_env::agent_selftest,
            backup::backup_write,
            backup::backup_list,
            backup::backup_read,
            database::get_database_url,
            database::execute_transaction,
            desktop::get_close_to_tray,
            desktop::set_close_to_tray,
            desktop::show_main_window_cmd,
            desktop::hide_popover_cmd,
            orb::orb_collapse_cmd,
            orb::orb_hide_cmd,
            desktop::open_data_directory,
            desktop::open_local_path_cmd,
            fonts::list_system_fonts,
            materials::delivery::delivery_stamp,
            materials::delivery::probe_material,
            materials::delivery::capture_delivery,
            materials::delivery::cancel_delivery,
            materials::delivery::backup::transfer_copies,
            materials::delivery::backup::unused_copies,
            materials::delivery::backup::clean_copies,
            materials::inspect_material,
            materials::material_content,
            materials::release_video,
            desktop::set_tray_labels,
            updater::set_popover_draft,
            updater::windows_update_matches,
            updater::install_update,
            updater::finish_windows_update,
            updater::restart_after_update,
            timer::timer_get,
            timer::timer_start,
            timer::timer_toggle,
            timer::timer_configure,
            timer::timer_finish,
            timer::timer_reset,
            timer::timer_log_distraction,
            timer::timer_take_completion,
            timer::timer_unconfirmed,
            timer::timer_confirm,
            timer::set_tray_context,
            reminders::reminders_set
        ])
        .on_window_event(desktop::handle_window_event)
        .build(tauri::generate_context!())
        .expect("failed to build Sandglass");

    app.run(desktop::handle_run_event);
}
