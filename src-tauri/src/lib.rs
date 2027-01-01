mod actions;
mod app_context;
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
mod apple_intelligence;
mod audio_feedback;
pub mod audio_toolkit;
mod calendar;
mod call_watch;
pub mod cli;
mod clipboard;
mod commands;
mod dictation;
mod dictionary;
mod helpers;
mod input;
mod learning;
mod live_preview;
mod llm_client;
mod managers;
mod mcp;
mod meeting_orb;
mod overlay;
pub mod portable;
#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
mod review;
mod settings;
mod share;
mod shortcut;
mod signal_handle;
mod text_context;
mod transcription_coordinator;
mod tray;
mod tray_i18n;
mod utils;
mod workspace;

pub use cli::CliArgs;

#[cfg(target_os = "macos")]
pub fn serve_whisper_worker() -> i32 {
    i32::from(managers::transcription::whisper_worker::serve().is_err())
}
#[cfg(debug_assertions)]
use specta_typescript::{BigIntExportBehavior, Typescript};
use tauri_specta::{collect_commands, collect_events, Builder};

use env_filter::Builder as EnvFilterBuilder;
use managers::audio::AudioRecordingManager;
use managers::history::HistoryManager;
use managers::model::ModelManager;
use managers::transcription::TranscriptionManager;
#[cfg(unix)]
use signal_hook::consts::{SIGUSR1, SIGUSR2};
#[cfg(unix)]
use signal_hook::iterator::Signals;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;
use tauri::image::Image;
pub use transcription_coordinator::TranscriptionCoordinator;

use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Listener, Manager};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_log::{Builder as LogBuilder, RotationStrategy, Target, TargetKind};

use crate::settings::get_settings;

// Global atomic to store the file log level filter
// We use u8 to store the log::LevelFilter as a number
pub static FILE_LOG_LEVEL: AtomicU8 = AtomicU8::new(log::LevelFilter::Debug as u8);

fn level_filter_from_u8(value: u8) -> log::LevelFilter {
    match value {
        0 => log::LevelFilter::Off,
        1 => log::LevelFilter::Error,
        2 => log::LevelFilter::Warn,
        3 => log::LevelFilter::Info,
        4 => log::LevelFilter::Debug,
        5 => log::LevelFilter::Trace,
        _ => log::LevelFilter::Trace,
    }
}

fn build_console_filter() -> env_filter::Filter {
    let mut builder = EnvFilterBuilder::new();

    match std::env::var("RUST_LOG") {
        Ok(spec) if !spec.trim().is_empty() => {
            if let Err(err) = builder.try_parse(&spec) {
                log::warn!(
                    "Ignoring invalid RUST_LOG value '{}': {}. Falling back to info-level console logging",
                    spec,
                    err
                );
                builder.filter_level(log::LevelFilter::Info);
            }
        }
        _ => {
            builder.filter_level(log::LevelFilter::Info);
        }
    }

    builder.build()
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(main_window) = app.get_webview_window("main") {
        if let Err(e) = main_window.unminimize() {
            log::error!("Failed to unminimize window: {}", e);
        }
        // First, ensure the window is visible
        if let Err(e) = main_window.show() {
            log::error!("Failed to show window: {}", e);
        }
        // Then, bring it to the front and give it focus
        if let Err(e) = main_window.set_focus() {
            log::error!("Failed to focus window: {}", e);
        }
        // Optional: On macOS, ensure the app becomes active if it was an accessory
        #[cfg(target_os = "macos")]
        {
            if let Err(e) = app.set_activation_policy(tauri::ActivationPolicy::Regular) {
                log::error!("Failed to set activation policy to Regular: {}", e);
            }
        }
    } else {
        let webview_labels = app.webview_windows().keys().cloned().collect::<Vec<_>>();
        log::error!(
            "Main window not found. Webview labels: {:?}",
            webview_labels
        );
    }
}

fn should_force_show_permissions_window(_app: &AppHandle) -> bool {
    #[cfg(target_os = "windows")]
    {
        if !get_settings(_app).has_completed_onboarding {
            return true;
        }

        let status = commands::audio::get_windows_microphone_permission_status();
        if status.overall_access == commands::audio::PermissionAccess::Denied {
            log::warn!(
                "Windows microphone permissions are denied; forcing main window visible for onboarding"
            );
            return true;
        }
    }

    false
}

/// Installed speech engines can serve only as caption providers. Keep them
/// cold at notebook launch until there is recent evidence of voice typing.
const PRELOAD_RECENT_DICTATION_SECS: i64 = 7 * 24 * 60 * 60;

/// Loads the dictation engine in the background at launch, so the first
/// shortcut press after starting the app doesn't wait for it to load.
fn preload_dictation_engine(
    app_handle: &AppHandle,
    model_manager: &ModelManager,
    transcription_manager: &TranscriptionManager,
    history_manager: &HistoryManager,
) {
    let settings = get_settings(app_handle);
    if !settings.has_completed_onboarding
        || settings.model_unload_timeout == settings::ModelUnloadTimeout::Immediately
    {
        return;
    }
    let Some(model) = model_manager.get_model_info(&settings.selected_model) else {
        return;
    };
    if !model.is_downloaded {
        return;
    }

    let dictated_recently = {
        history_manager
            .get_latest_entry()
            .ok()
            .flatten()
            .is_some_and(|entry| {
                chrono::Utc::now().timestamp() - entry.timestamp <= PRELOAD_RECENT_DICTATION_SECS
            })
    };
    if !dictated_recently {
        return;
    }
    #[cfg(target_os = "macos")]
    if !workspace::allow_optional_inference() {
        return;
    }
    log::info!("Preloading dictation engine '{}'", model.id);
    let audio = app_handle
        .state::<Arc<AudioRecordingManager>>()
        .inner()
        .clone();
    std::thread::spawn(move || audio.prepare_detectors());
    transcription_manager.initiate_model_load();
}

fn initialize_core_logic(app_handle: &AppHandle) {
    // Note: Enigo (keyboard/mouse simulation) is NOT initialized here.
    // The frontend is responsible for calling the `initialize_enigo` command
    // after onboarding completes. This avoids triggering permission dialogs
    // on macOS before the user is ready.

    // Initialize the managers
    let recording_manager = Arc::new(
        AudioRecordingManager::new(app_handle).expect("Failed to initialize recording manager"),
    );
    let model_manager =
        Arc::new(ModelManager::new(app_handle).expect("Failed to initialize model manager"));
    managers::transcription::apply_accelerator_settings(app_handle);
    let transcription_manager = Arc::new(
        TranscriptionManager::new(app_handle, model_manager.clone())
            .expect("Failed to initialize transcription manager"),
    );
    workspace::snapshot::before_history(
        &portable::app_data_dir(app_handle).expect("Could not find the library"),
    )
    .expect("Could not prepare a verified library backup");
    let history_manager =
        Arc::new(HistoryManager::new(app_handle).expect("Failed to initialize history manager"));

    // Add managers to Tauri's managed state
    app_handle.manage(recording_manager.clone());
    app_handle.manage(model_manager.clone());
    app_handle.manage(transcription_manager.clone());
    app_handle.manage(history_manager.clone());
    let workspace = workspace::Workspace::new(app_handle).expect("Failed to initialize workspace");
    app_handle.manage(workspace.clone());
    learning::initialize(app_handle, &workspace.store);
    workspace.start_queue(app_handle.clone());

    preload_dictation_engine(
        app_handle,
        &model_manager,
        &transcription_manager,
        &history_manager,
    );

    // Note: Shortcuts are NOT initialized here.
    // The frontend is responsible for calling the `initialize_shortcuts` command
    // after permissions are confirmed (on macOS) or after onboarding completes.
    // This matches the pattern used for Enigo initialization.

    #[cfg(unix)]
    let signals = Signals::new([SIGUSR1, SIGUSR2]).unwrap();
    // Set up signal handlers for toggling transcription
    #[cfg(unix)]
    signal_handle::setup_signal_handler(app_handle.clone(), signals);

    // Apply macOS Accessory policy if starting hidden and tray is available.
    // If the tray icon is disabled, keep the dock icon so the user can reopen.
    #[cfg(target_os = "macos")]
    {
        let settings = settings::get_settings(app_handle);
        if settings.start_hidden && settings.show_tray_icon {
            let _ = app_handle.set_activation_policy(tauri::ActivationPolicy::Accessory);
        }
    }
    // Get the current theme to set the appropriate initial icon
    let initial_theme = tray::get_current_theme(app_handle);

    // Choose the appropriate initial icon based on theme
    let initial_icon_path = tray::get_icon_path(initial_theme, tray::TrayIconState::Idle);

    let tray = TrayIconBuilder::new()
        .icon(
            Image::from_path(
                app_handle
                    .path()
                    .resolve(initial_icon_path, tauri::path::BaseDirectory::Resource)
                    .unwrap(),
            )
            .unwrap(),
        )
        .show_menu_on_left_click(true)
        .icon_as_template(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "settings" => {
                show_main_window(app);
            }
            "check_updates" => {
                let settings = settings::get_settings(app);
                if settings.update_checks_enabled {
                    show_main_window(app);
                    let _ = app.emit("check-for-updates", ());
                }
            }
            "copy_last_transcript" => {
                tray::copy_last_transcript(app, false);
            }
            "copy_last_original" => {
                tray::copy_last_transcript(app, true);
            }
            // Menu handlers run on the main thread. Unloading waits for any in-flight
            // inference, so do it on a worker thread to keep the UI responsive.
            "unload_model" => {
                let app = app.clone();
                std::thread::spawn(move || {
                    let transcription_manager = app.state::<Arc<TranscriptionManager>>();
                    if !transcription_manager.is_model_loaded() {
                        log::warn!("No model is currently loaded.");
                        return;
                    }
                    match transcription_manager.unload_model() {
                        Ok(()) => log::info!("Model unloaded via tray."),
                        Err(e) => log::error!("Failed to unload model via tray: {}", e),
                    }
                });
            }
            "cancel" => {
                let app = app.clone();
                std::thread::spawn(move || crate::utils::cancel_current_operation(&app));
            }
            "meeting_stop" | "meeting_pause" => {
                let app = app.clone();
                let stop = event.id.as_ref() == "meeting_stop";
                std::thread::spawn(move || {
                    let ws = app.state::<Arc<workspace::Workspace>>().inner().clone();
                    let operation = if stop {
                        "stop"
                    } else if workspace::capture::status(&ws)
                        .map(|s| s.paused)
                        .unwrap_or(false)
                    {
                        "resume"
                    } else {
                        "pause"
                    };
                    if let Err(e) = workspace::capture::control(&app, &ws, operation) {
                        log::error!("Meeting control failed: {e}");
                    }
                });
            }
            "quit" => {
                let app = app.clone();
                std::thread::spawn(move || {
                    // Saving the meeting is best effort: a panic here (say, a
                    // poisoned lock) must not stop the app from quitting.
                    let saved = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        if let Some(ws) = app.try_state::<Arc<workspace::Workspace>>() {
                            // Don't hold up quitting for the last live lines.
                            workspace::capture::abandon_live_transcript(ws.inner());
                            let recording = ws
                                .recording
                                .lock()
                                .unwrap_or_else(|e| e.into_inner())
                                .is_some();
                            if recording {
                                let _ = workspace::capture::control(&app, ws.inner(), "stop");
                            }
                        }
                    }));
                    if saved.is_err() {
                        log::error!("Stopping the meeting on quit panicked; quitting anyway");
                    }
                    app.exit(0);
                });
            }
            _ => {}
        })
        .build(app_handle)
        .unwrap();
    app_handle.manage(tray);
    app_handle.manage(tray::TrayModel::default());

    // Initialize tray menu with idle state
    tray::refresh_tray(app_handle);

    // Apply show_tray_icon setting
    let settings = settings::get_settings(app_handle);
    if !settings.show_tray_icon {
        tray::set_tray_visibility(app_handle, false);
    }

    // Refresh tray menu when model state changes
    let app_handle_for_listener = app_handle.clone();
    app_handle.listen("model-state-changed", move |_| {
        tray::refresh_tray(&app_handle_for_listener);
    });

    // Get the autostart manager and configure based on user setting
    let autostart_manager = app_handle.autolaunch();
    let settings = settings::get_settings(app_handle);

    if settings.autostart_enabled {
        // Enable autostart if user has opted in
        let _ = autostart_manager.enable();
    } else {
        // Disable autostart if user has opted out
        let _ = autostart_manager.disable();
    }

    // Create the recording overlay window (hidden by default)
    utils::create_recording_overlay(app_handle);
    // And the meeting orb, shown while a meeting records
    meeting_orb::create(app_handle);
    // Offers to take notes when a call starts (macOS)
    call_watch::start(app_handle.clone());
    calendar::start(app_handle.clone());
}

#[tauri::command]
#[specta::specta]
fn trigger_update_check(app: AppHandle) -> Result<(), String> {
    #[cfg(not(feature = "self-updater"))]
    {
        let _ = app;
        return Ok(());
    }

    #[cfg(feature = "self-updater")]
    {
        let settings = settings::get_settings(&app);
        if !settings.update_checks_enabled {
            return Ok(());
        }
        app.emit("check-for-updates", ())
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

/// Serves the library over MCP on stdin/stdout (`--mcp`); returns the exit code.
pub fn serve_mcp() -> i32 {
    mcp::serve()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run(cli_args: CliArgs) {
    portable::init();

    // Parse console logging directives from RUST_LOG, falling back to info-level logging
    // when the variable is unset
    let console_filter = build_console_filter();

    let specta_builder = command_builder();

    // Finder starts bundled apps outside the source tree. Never write
    // developer files or require a writable working directory in those builds.
    #[cfg(debug_assertions)]
    if tauri::is_dev() {
        specta_builder
            .export(
                Typescript::default().bigint(BigIntExportBehavior::Number),
                concat!(env!("CARGO_MANIFEST_DIR"), "/../src/bindings.ts"),
            )
            .expect("Failed to export typescript bindings");
    }

    let invoke_handler = specta_builder.invoke_handler();

    let mut builder = tauri::Builder::default()
        .device_event_filter(tauri::DeviceEventFilter::Always)
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            LogBuilder::new()
                .level(log::LevelFilter::Trace) // Set to most verbose level globally
                .max_file_size(500_000)
                .rotation_strategy(RotationStrategy::KeepOne)
                .clear_targets()
                .targets([
                    // Console output respects RUST_LOG environment variable
                    Target::new(TargetKind::Stdout).filter({
                        let console_filter = console_filter.clone();
                        move |metadata| console_filter.enabled(metadata)
                    }),
                    // File logs respect the user's settings (stored in FILE_LOG_LEVEL atomic)
                    Target::new(if let Some(data_dir) = portable::data_dir() {
                        TargetKind::Folder {
                            path: data_dir.join("logs"),
                            file_name: Some("silkscribe".into()),
                        }
                    } else {
                        TargetKind::LogDir {
                            file_name: Some("silkscribe".into()),
                        }
                    })
                    .filter(|metadata| {
                        let file_level = FILE_LOG_LEVEL.load(Ordering::Relaxed);
                        metadata.level() <= level_filter_from_u8(file_level)
                    }),
                ])
                .build(),
        );

    #[cfg(target_os = "macos")]
    {
        builder = builder.plugin(tauri_nspanel::init());
    }

    builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|a| a == "--toggle-transcription") {
                signal_handle::send_transcription_input(app, "transcribe", "CLI");
            } else if args.iter().any(|a| a == "--toggle-post-process") {
                signal_handle::send_transcription_input(app, "transcribe_with_post_process", "CLI");
            } else if args.iter().any(|a| a == "--cancel") {
                crate::utils::cancel_current_operation(app);
            } else {
                show_main_window(app);
            }
        }))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init());

    #[cfg(feature = "self-updater")]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_macos_permissions::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .manage(cli_args.clone())
        .setup(move |app| {
            specta_builder.mount_events(app);

            let mut win_builder =
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("/".into()))
                    .title(app.config().product_name.as_deref().unwrap_or("SilkScribe"))
                    .inner_size(1360.0, 920.0)
                    .min_inner_size(820.0, 640.0)
                    .resizable(true)
                    .maximizable(true)
                    .visible(false);

            if let Some(data_dir) = portable::data_dir() {
                win_builder = win_builder.data_directory(data_dir.join("webview"));
            }

            // Listen before loading the webview so a fast cached paint cannot be missed.
            let (paint, painted) = std::sync::mpsc::sync_channel(1);
            let listener = app.once("silkscribe-painted", move |_| {
                let _ = paint.try_send(());
            });
            win_builder
                .background_color(tauri::window::Color(255, 247, 230, 255))
                .build()?;

            let mut settings = get_settings(app.handle());

            // CLI --debug flag overrides debug_mode and log level (runtime-only, not persisted)
            if cli_args.debug {
                settings.debug_mode = true;
                settings.log_level = settings::LogLevel::Trace;
            }

            let tauri_log_level: tauri_plugin_log::LogLevel = settings.log_level.into();
            let file_log_level: log::Level = tauri_log_level.into();
            // Store the file log level in the atomic for the filter to use
            FILE_LOG_LEVEL.store(file_log_level.to_level_filter() as u8, Ordering::Relaxed);
            let app_handle = app.handle().clone();
            app.manage(TranscriptionCoordinator::new(app_handle.clone()));

            initialize_core_logic(&app_handle);

            std::thread::spawn(|| {
                let _ = crate::managers::transcription::get_available_accelerators();
            });

            // Hide tray icon if --no-tray was passed
            if cli_args.no_tray {
                tray::set_tray_visibility(&app_handle, false);
            }

            // Show main window only if not starting hidden.
            // CLI --start-hidden flag overrides the setting.
            // If permission onboarding is required, always show the window.
            let should_hide = settings.start_hidden || cli_args.start_hidden;
            let should_force_show = should_force_show_permissions_window(&app_handle);

            // If start_hidden but tray is disabled, we must show the window
            // anyway. Without a tray icon, the dock is the only way back in.
            let tray_available = settings.show_tray_icon && !cli_args.no_tray;
            if should_force_show || !should_hide || !tray_available {
                std::thread::spawn(move || {
                    let _ = painted.recv_timeout(std::time::Duration::from_millis(1200));
                    app_handle.unlisten(listener);
                    show_main_window(&app_handle);
                });
            } else {
                app_handle.unlisten(listener);
            }

            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                if window.hide().is_ok() && window.label() == "main" {
                    let _ = window.emit("notebook-window-hidden", ());
                }

                let settings = get_settings(window.app_handle());
                let tray_visible =
                    settings.show_tray_icon && !window.app_handle().state::<CliArgs>().no_tray;

                #[cfg(target_os = "macos")]
                {
                    if tray_visible {
                        // Tray is available: hide the dock icon, app lives in the tray
                        let res = window
                            .app_handle()
                            .set_activation_policy(tauri::ActivationPolicy::Accessory);
                        if let Err(e) = res {
                            log::error!("Failed to set activation policy: {}", e);
                        }
                    }
                    // No tray: keep the dock icon visible so the user can reopen
                }
            }
            #[cfg(target_os = "macos")]
            tauri::WindowEvent::Focused(false) if window.label() == "main" => {
                meeting_orb::check_visibility(window.app_handle());
            }
            tauri::WindowEvent::ThemeChanged(theme) => {
                log::info!("Theme changed to: {:?}", theme);
                // Redraw the tray icon for the new theme, keeping the current state
                tray::refresh_tray(window.app_handle());
            }
            _ => {}
        })
        .invoke_handler(invoke_handler)
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if matches!(
                &event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                if let Some(manager) = app.try_state::<Arc<TranscriptionManager>>() {
                    manager.shutdown();
                }
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = &event {
                show_main_window(app);
            }
            let _ = (app, event); // suppress unused warnings on non-macOS
        });
}

fn command_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            shortcut::change_binding,
            shortcut::reset_binding,
            shortcut::change_ptt_setting,
            shortcut::change_tap_to_lock_setting,
            shortcut::change_live_text_preview_setting,
            shortcut::change_audio_feedback_setting,
            shortcut::change_audio_feedback_volume_setting,
            shortcut::change_sound_theme_setting,
            shortcut::change_start_hidden_setting,
            shortcut::change_autostart_setting,
            shortcut::change_translate_to_english_setting,
            shortcut::change_selected_language_setting,
            shortcut::change_overlay_position_setting,
            shortcut::change_overlay_appearance_setting,
            shortcut::change_debug_mode_setting,
            shortcut::change_word_correction_threshold_setting,
            shortcut::change_paste_method_setting,
            shortcut::get_available_typing_tools,
            shortcut::change_typing_tool_setting,
            shortcut::change_external_script_path_setting,
            shortcut::change_clipboard_handling_setting,
            shortcut::change_auto_submit_setting,
            shortcut::change_auto_submit_key_setting,
            shortcut::change_post_process_enabled_setting,
            shortcut::change_experimental_enabled_setting,
            shortcut::change_post_process_base_url_setting,
            shortcut::change_post_process_api_key_setting,
            shortcut::change_post_process_model_setting,
            shortcut::set_post_process_provider,
            shortcut::fetch_post_process_models,
            shortcut::add_post_process_prompt,
            shortcut::update_post_process_prompt,
            shortcut::delete_post_process_prompt,
            shortcut::set_post_process_selected_prompt,
            shortcut::update_custom_words,
            dictionary::update_replacements,
            dictionary::update_snippets,
            dictionary::add_to_dictionary,
            dictionary::import_dictionary,
            dictionary::export_dictionary,
            learning::dictionary_review,
            learning::begin_dictionary_edit,
            learning::settle_dictionary_edit,
            calendar::calendar_status,
            calendar::calendar_notifications,
            calendar::calendar_manage,
            calendar::calendar_agenda,
            calendar::calendar_prompt,
            calendar::connect_calendar,
            calendar::disconnect_calendar,
            calendar::change_calendar_reminders_setting,
            calendar::upcoming_meetings,
            calendar::current_calendar_meeting,
            calendar::open_calendar_privacy,
            shortcut::suspend_binding,
            shortcut::resume_binding,
            shortcut::change_mute_while_recording_setting,
            shortcut::change_append_trailing_space_setting,
            shortcut::change_app_language_setting,
            shortcut::change_preview_languages_setting,
            shortcut::change_mcp_enabled_setting,
            shortcut::mcp_launch_command,
            shortcut::change_field_profile,
            shortcut::change_theme_setting,
            shortcut::change_update_checks_setting,
            shortcut::change_keyboard_implementation_setting,
            shortcut::get_keyboard_implementation,
            shortcut::change_show_tray_icon_setting,
            shortcut::change_lazy_stream_close_setting,
            shortcut::change_extra_recording_buffer_setting,
            shortcut::change_paste_delay_setting,
            shortcut::change_ai_cleanup_on_main_setting,
            shortcut::dismiss_ai_cleanup_card,
            shortcut::change_meeting_consent_reminder_setting,
            shortcut::change_per_app_styles_setting,
            shortcut::change_nearby_text_context_setting,
            shortcut::change_share_context_with_cloud_setting,
            shortcut::change_app_style_setting,
            shortcut::change_app_category_override,
            commands::history::recent_dictation_apps,
            shortcut::enable_on_device_cleanup,
            shortcut::change_whisper_accelerator_setting,
            shortcut::change_ort_accelerator_setting,
            shortcut::change_whisper_gpu_device,
            shortcut::get_available_accelerators,
            shortcut::native_keys::start_native_keys_recording,
            shortcut::native_keys::stop_native_keys_recording,
            trigger_update_check,
            commands::cancel_operation,
            commands::is_portable,
            commands::get_app_dir_path,
            commands::get_app_settings,
            commands::get_default_settings,
            commands::complete_onboarding,
            commands::get_log_dir_path,
            commands::set_log_level,
            commands::open_recordings_folder,
            commands::open_log_dir,
            commands::open_app_data_dir,
            commands::check_apple_intelligence_available,
            commands::open_voice_privacy,
            commands::open_computer_audio_privacy,
            commands::initialize_enigo,
            commands::initialize_shortcuts,
            commands::models::get_available_models,
            commands::models::get_model_info,
            commands::models::get_model_download_preflight,
            commands::models::download_model,
            commands::models::delete_model,
            commands::models::cancel_download,
            commands::models::set_active_model,
            commands::models::get_current_model,
            commands::models::get_transcription_model_status,
            commands::models::is_model_loading,
            commands::models::has_any_models_available,
            commands::models::has_any_models_or_downloads,
            commands::audio::update_microphone_mode,
            commands::audio::get_microphone_mode,
            commands::audio::get_available_microphones,
            commands::audio::set_selected_microphone,
            commands::audio::get_selected_microphone,
            commands::audio::get_available_output_devices,
            commands::audio::set_selected_output_device,
            commands::audio::get_selected_output_device,
            commands::audio::play_test_sound,
            commands::audio::check_custom_sounds,
            commands::audio::get_windows_microphone_permission_status,
            commands::audio::open_microphone_privacy_settings,
            commands::audio::set_clamshell_microphone,
            commands::audio::get_clamshell_microphone,
            commands::audio::is_recording,
            commands::transcription::set_adaptive_models,
            commands::transcription::set_model_unload_timeout,
            commands::transcription::get_model_load_status,
            commands::transcription::unload_model_manually,
            audio_feedback::workspace_cue,
            workspace::screen::workspace_screen,
            workspace::privacy::workspace_privacy,
            workspace::commands::workspace_list,
            workspace::commands::workspace_assess,
            workspace::commands::workspace_cancel_download,
            workspace::commands::workspace_remove_pack,
            workspace::commands::workspace_storage,
            workspace::commands::workspace_configure_job,
            workspace::commands::workspace_resolve_notes,
            workspace::commands::workspace_playback,
            workspace::commands::workspace_get,
            workspace::commands::workspace_get_draft,
            workspace::commands::workspace_save_draft,
            workspace::commands::workspace_discard_draft,
            workspace::commands::workspace_import,
            workspace::commands::workspace_import_batches,
            workspace::commands::workspace_discard_import_batch,
            workspace::commands::workspace_cancel_import,
            workspace::commands::workspace_discard_partial_import,
            workspace::commands::workspace_inspect_files,
            workspace::commands::workspace_edit,
            workspace::commands::workspace_set_meeting_date,
            workspace::commands::workspace_cancel,
            workspace::commands::workspace_retry,
            workspace::versions::workspace_transcript_version,
            workspace::versions::workspace_note_replacement,
            workspace::commands::workspace_ask,
            workspace::commands::workspace_private_question,
            workspace::commands::workspace_cancel_ask,
            workspace::commands::workspace_delete,
            workspace::commands::workspace_export,
            workspace::commands::workspace_export_preview,
            workspace::commands::workspace_packs,
            workspace::commands::workspace_install_pack,
            workspace::commands::workspace_verify_pack,
            workspace::commands::workspace_runtime_ready,
            workspace::commands::workspace_recording_status,
            workspace::commands::workspace_recording_start,
            workspace::commands::workspace_recording_control,
            workspace::commands::workspace_capture_devices,
            workspace::commands::workspace_live_transcript,
            workspace::commands::workspace_user_notes,
            workspace::commands::workspace_save_user_notes,
            workspace::commands::workspace_record_heads_up,
            workspace::commands::workspace_run_recipe,
            workspace::blocks::workspace_note_blocks,
            workspace::private_images::workspace_note_images,
            workspace::personal::workspace_prepare,
            workspace::personal::workspace_library,
            workspace::personal::workspace_move_to_folder,
            workspace::personal::meeting_series::workspace_meeting_series,
            workspace::personal::workspace_trash,
            workspace::personal::workspace_labels,
            workspace::commands::workspace_set_folder,
            workspace::commands::workspace_folders,
            share::share_text,
            meeting_orb::meeting_orb_snapshot,
            meeting_orb::meeting_orb_set_expanded,
            meeting_orb::meeting_orb_drag,
            meeting_orb::meeting_orb_open_document,
            meeting_orb::meeting_orb_copy,
            meeting_orb::meeting_orb_answer_prompt,
            call_watch::workspace_call_apps,
            shortcut::change_suggest_meeting_notes_setting,
            commands::history::get_dictation_summary,
            commands::history::get_history_entries,
            commands::history::search_history_entries,
            commands::history::toggle_history_entry_saved,
            commands::history::get_audio_file_path,
            commands::history::delete_history_entry,
            commands::history::retry_history_entry_transcription,
            commands::history::update_history_limit,
            commands::history::update_recording_retention_period,
            helpers::clamshell::is_laptop,
        ])
        .events(collect_events![managers::history::HistoryUpdatePayload,])
}

#[test]
fn export_workspace_bindings() {
    command_builder()
        .export(
            Typescript::default().bigint(BigIntExportBehavior::Number),
            "../src/bindings.ts",
        )
        .unwrap();
}
