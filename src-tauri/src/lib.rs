mod audio;
mod config;
mod input;
mod tray;
mod window;

use audio::loopback::start_audio_loopback_listener;
use config::{
    detect_system_language, load_settings, resolve_language, save_settings, AppSettings,
};
use input::raw_input::start_raw_input_listener;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};
use tray::{setup_tray, update_tray_language, SharedSettings};
use window::autostart::sync_auto_start;
use window::overlay::{
    apply_window_settings, harden_all_webviews, open_or_focus_settings_window,
    position_window_default_or_saved, preview_window_scale as apply_preview_window_scale,
    set_hover_interactive, start_topmost_watchdog, OverlayState, SharedOverlayState,
};

#[tauri::command]
fn get_settings(state: State<SharedSettings>) -> AppSettings {
    state.0.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn get_system_language() -> String {
    detect_system_language().to_string()
}

#[tauri::command]
fn preview_window_scale(app: AppHandle, scale: f64) {
    apply_preview_window_scale(&app, scale);
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("only http/https URLs are allowed".to_string());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("failed to open url: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<SharedSettings>,
    mut next: AppSettings,
) -> Result<AppSettings, String> {
    next.sanitize();
    let (auto_start_changed, lang_changed) = {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "settings lock poisoned".to_string())?;
        let auto_changed = guard.auto_start != next.auto_start;
        let resolved_changed =
            resolve_language(&guard.language) != resolve_language(&next.language);
        if next.window_x.is_none() {
            next.window_x = guard.window_x;
        }
        if next.window_y.is_none() {
            next.window_y = guard.window_y;
        }
        *guard = next.clone();
        (auto_changed, resolved_changed)
    };
    if auto_start_changed {
        sync_auto_start(next.auto_start)?;
    }
    save_settings(&next)?;
    apply_window_settings(&app, &next);
    if lang_changed {
        update_tray_language(&app, resolve_language(&next.language));
    }
    let _ = app.emit("settings-changed", &next);
    Ok(next)
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn set_window_hover_interactive(app: AppHandle, interactive: bool) {
    set_hover_interactive(&app, interactive);
}

#[tauri::command]
async fn open_settings(app: AppHandle) -> Result<(), String> {
    open_or_focus_settings_window(&app)
}

#[tauri::command]
fn save_window_position(state: State<SharedSettings>, x: i32, y: i32) -> Result<(), String> {
    let cloned = {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "settings lock poisoned".to_string())?;
        guard.window_x = Some(x);
        guard.window_y = Some(y);
        guard.clone()
    };
    save_settings(&cloned)
}

#[tauri::command]
fn reset_window_position(app: AppHandle, state: State<SharedSettings>) -> Result<(), String> {
    let cloned = {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "settings lock poisoned".to_string())?;
        guard.window_x = None;
        guard.window_y = None;
        guard.clone()
    };
    save_settings(&cloned)?;
    position_window_default_or_saved(&app, &cloned);
    let _ = app.emit("settings-changed", &cloned);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_settings = load_settings();

    tauri::Builder::default()
        .manage(SharedSettings(Mutex::new(initial_settings.clone())))
        .manage(SharedOverlayState(Mutex::new(OverlayState::new(
            initial_settings.click_through_locked,
            initial_settings.always_on_top,
        ))))
        .invoke_handler(tauri::generate_handler![
            get_settings,
            get_app_version,
            get_system_language,
            preview_window_scale,
            open_external_url,
            update_settings,
            set_window_hover_interactive,
            open_settings,
            save_window_position,
            reset_window_position,
            quit_app,
        ])
        .on_window_event(|window, event| {
            if window.label() == "settings" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            // Keep Windows HKCU Run entry synced with current executable path if enabled
            if initial_settings.auto_start {
                let _ = sync_auto_start(true);
            }
            let initial_lang = resolve_language(&initial_settings.language);
            setup_tray(&handle, initial_lang)?;
            harden_all_webviews(&handle);
            apply_window_settings(&handle, &initial_settings);
            position_window_default_or_saved(&handle, &initial_settings);
            start_raw_input_listener(handle.clone());
            start_audio_loopback_listener(handle.clone());
            start_topmost_watchdog(handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running KeyboardAni");
}
