use crate::config::{save_settings, AppSettings};
use crate::window::overlay::{
    apply_window_settings, open_or_focus_settings_window, position_window_default_or_saved,
};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub struct SharedSettings(pub Mutex<AppSettings>);

fn build_tray_menu(app: &AppHandle, lang: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let is_zh = lang == "zh";
    let toggle_show = MenuItem::with_id(
        app,
        "toggle_show",
        if is_zh { "显示 / 隐藏挂件" } else { "Show / Hide Widget" },
        true,
        None::<&str>,
    )?;
    let toggle_lock = MenuItem::with_id(
        app,
        "toggle_lock",
        if is_zh {
            "切换鼠标穿透锁定 (按住Alt可临时操作)"
        } else {
            "Toggle Click-Through Lock (Hold Alt)"
        },
        true,
        None::<&str>,
    )?;
    let toggle_privacy = MenuItem::with_id(
        app,
        "toggle_privacy",
        if is_zh { "切换隐私模式" } else { "Toggle Privacy Mode" },
        true,
        None::<&str>,
    )?;
    let open_settings = MenuItem::with_id(
        app,
        "open_settings",
        if is_zh { "打开设置..." } else { "Settings..." },
        true,
        None::<&str>,
    )?;
    let reset_pos = MenuItem::with_id(
        app,
        "reset_pos",
        if is_zh { "重置窗口位置" } else { "Reset Window Position" },
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(
        app,
        "quit",
        if is_zh {
            "退出 KeyMouse Desktop Sprite"
        } else {
            "Quit KeyMouse Desktop Sprite"
        },
        true,
        None::<&str>,
    )?;

    Menu::with_items(
        app,
        &[
            &toggle_show,
            &toggle_lock,
            &toggle_privacy,
            &open_settings,
            &reset_pos,
            &sep,
            &quit,
        ],
    )
}

pub fn update_tray_language(app: &AppHandle, lang: &str) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        if let Ok(menu) = build_tray_menu(app, lang) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

pub fn setup_tray(app: &AppHandle, initial_lang: &str) -> tauri::Result<()> {
    let menu = build_tray_menu(app, initial_lang)?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("KeyMouse Desktop Sprite")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_show" => {
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(true) {
                        let _ = win.hide();
                    } else {
                        let _ = win.show();
                    }
                }
            }
            "toggle_lock" => {
                if let Some(state) = app.try_state::<SharedSettings>() {
                    if let Ok(mut settings) = state.0.lock() {
                        settings.click_through_locked = !settings.click_through_locked;
                        let cloned = settings.clone();
                        drop(settings);
                        let _ = save_settings(&cloned);
                        apply_window_settings(app, &cloned);
                        let _ = app.emit("settings-changed", cloned);
                    }
                }
            }
            "toggle_privacy" => {
                if let Some(state) = app.try_state::<SharedSettings>() {
                    if let Ok(mut settings) = state.0.lock() {
                        settings.privacy_mode = !settings.privacy_mode;
                        let cloned = settings.clone();
                        drop(settings);
                        let _ = save_settings(&cloned);
                        let _ = app.emit("settings-changed", cloned);
                    }
                }
            }
            "open_settings" => {
                let _ = open_or_focus_settings_window(app);
            }
            "reset_pos" => {
                if let Some(state) = app.try_state::<SharedSettings>() {
                    if let Ok(mut settings) = state.0.lock() {
                        settings.window_x = None;
                        settings.window_y = None;
                        let cloned = settings.clone();
                        drop(settings);
                        let _ = save_settings(&cloned);
                        position_window_default_or_saved(app, &cloned);
                        let _ = app.emit("settings-changed", cloned);
                    }
                }
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(true) {
                        let _ = win.hide();
                    } else {
                        let _ = win.show();
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}
