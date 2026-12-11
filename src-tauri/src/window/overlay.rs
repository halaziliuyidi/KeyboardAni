use crate::config::{resolve_language, AppSettings, BASE_WINDOW_HEIGHT, BASE_WINDOW_WIDTH};
use std::sync::Mutex;
use tauri::{
    AppHandle, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

/// Disable WebView2 browser chrome features (default context menu, F3/F5/Ctrl+F/Ctrl+R/Ctrl+P,
/// zoom controls, status bar, and DevTools in release builds) so the app behaves like a native GUI.
#[cfg(windows)]
pub fn harden_webview(win: &WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;

    let _ = win.with_webview(|webview| unsafe {
        if let Ok(core) = webview.controller().CoreWebView2() {
            if let Ok(settings) = core.Settings() {
                let _ = settings.SetAreDefaultContextMenusEnabled(false);
                let _ = settings.SetIsStatusBarEnabled(false);
                let _ = settings.SetIsZoomControlEnabled(false);
                #[cfg(not(debug_assertions))]
                {
                    let _ = settings.SetAreDevToolsEnabled(false);
                }
                if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
                    let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
                }
            }
        }
    });
}

#[cfg(not(windows))]
pub fn harden_webview(_win: &WebviewWindow) {}

pub fn harden_all_webviews(app: &AppHandle) {
    for label in ["main", "settings"] {
        if let Some(win) = app.get_webview_window(label) {
            harden_webview(&win);
        }
    }
}

#[derive(Debug, Default)]
pub struct OverlayState {
    pub click_through_locked: bool,
    pub alt_override: bool,
    pub hover_interactive: bool,
    pub always_on_top: bool,
    last_applied_ignore: Option<bool>,
}

impl OverlayState {
    pub fn new(click_through_locked: bool, always_on_top: bool) -> Self {
        Self {
            click_through_locked,
            alt_override: false,
            hover_interactive: true,
            always_on_top,
            last_applied_ignore: None,
        }
    }
}

pub struct SharedOverlayState(pub Mutex<OverlayState>);

pub fn apply_click_through_state(app: &AppHandle) {
    let Some(shared) = app.try_state::<SharedOverlayState>() else {
        return;
    };
    let should_ignore = {
        let mut guard = match shared.0.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let ignore = if guard.click_through_locked {
            !guard.alt_override
        } else {
            !guard.hover_interactive
        };
        if guard.last_applied_ignore == Some(ignore) {
            return;
        }
        guard.last_applied_ignore = Some(ignore);
        ignore
    };

    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(should_ignore);
    }
}

pub fn set_alt_override(app: &AppHandle, pressed: bool) {
    if let Some(shared) = app.try_state::<SharedOverlayState>() {
        if let Ok(mut guard) = shared.0.lock() {
            if guard.alt_override == pressed {
                return;
            }
            guard.alt_override = pressed;
        }
        apply_click_through_state(app);
    }
}

pub fn set_hover_interactive(app: &AppHandle, interactive: bool) {
    if let Some(shared) = app.try_state::<SharedOverlayState>() {
        if let Ok(mut guard) = shared.0.lock() {
            if guard.hover_interactive == interactive {
                return;
            }
            guard.hover_interactive = interactive;
        }
        apply_click_through_state(app);
    }
}

pub fn preview_window_scale(app: &AppHandle, scale: f64) {
    let clamped = scale.clamp(0.5, 1.6);
    if let Some(win) = app.get_webview_window("main") {
        let width = (BASE_WINDOW_WIDTH * clamped).round();
        let height = (BASE_WINDOW_HEIGHT * clamped).round();
        let _ = win.set_size(LogicalSize::new(width, height));
    }
}

pub fn apply_window_settings(app: &AppHandle, settings: &AppSettings) {
    if let Some(shared) = app.try_state::<SharedOverlayState>() {
        if let Ok(mut guard) = shared.0.lock() {
            guard.click_through_locked = settings.click_through_locked;
            guard.always_on_top = settings.always_on_top;
        }
    }

    if let Some(win) = app.get_webview_window("main") {
        let width = (BASE_WINDOW_WIDTH * settings.scale).round();
        let height = (BASE_WINDOW_HEIGHT * settings.scale).round();
        let _ = win.set_size(LogicalSize::new(width, height));
        let _ = win.set_always_on_top(settings.always_on_top);
    }

    if let Some(swin) = app.get_webview_window("settings") {
        let title = if resolve_language(&settings.language) == "zh" {
            "KeyMouse Desktop Sprite 设置"
        } else {
            "KeyMouse Desktop Sprite - Settings"
        };
        let _ = swin.set_title(title);
    }

    apply_click_through_state(app);
}

pub fn position_window_default_or_saved(app: &AppHandle, settings: &AppSettings) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };

    if let (Some(x), Some(y)) = (settings.window_x, settings.window_y) {
        // Basic sanity bounds so off-screen coordinates don't hide the widget forever
        if x > -4000 && x < 8000 && y > -2000 && y < 4000 {
            let _ = win.set_position(PhysicalPosition::new(x, y));
            return;
        }
    }

    if let Ok(Some(monitor)) = win.current_monitor() {
        let m_size = monitor.size();
        let m_pos = monitor.position();
        let scale_factor = monitor.scale_factor();
        let win_w = (BASE_WINDOW_WIDTH * settings.scale * scale_factor) as i32;
        let win_h = (BASE_WINDOW_HEIGHT * settings.scale * scale_factor) as i32;
        let margin = (24.0 * scale_factor) as i32;
        let x = m_pos.x + (m_size.width as i32) - win_w - margin;
        let y = m_pos.y + (m_size.height as i32) - win_h - (54.0 * scale_factor) as i32;
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

pub fn open_or_focus_settings_window(app: &AppHandle) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("settings") {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let builder = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("KeyMouse Desktop Sprite - Settings")
        .inner_size(480.0, 620.0)
        .min_inner_size(420.0, 500.0)
        .resizable(true)
        .always_on_top(true)
        .background_color(tauri::window::Color(245, 247, 251, 255))
        .center();

    let win = builder
        .build()
        .map_err(|e| format!("failed to build settings window: {e}"))?;

    harden_webview(&win);
    let _ = win.show();
    let _ = win.set_focus();
    Ok(())
}

#[cfg(windows)]
pub fn start_topmost_watchdog(app: AppHandle) {
    use std::time::Duration;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };

    std::thread::Builder::new()
        .name("topmost-watchdog".into())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_millis(1500));

            let should_guard = app
                .try_state::<SharedOverlayState>()
                .and_then(|s| s.0.lock().ok().map(|g| g.always_on_top))
                .unwrap_or(false);

            if !should_guard {
                continue;
            }

            // Pause watchdog while settings window is visible so it doesn't cover settings
            if let Some(swin) = app.get_webview_window("settings") {
                if swin.is_visible().unwrap_or(false) {
                    continue;
                }
            }

            if let Some(win) = app.get_webview_window("main") {
                if win.is_visible().unwrap_or(false) {
                    if let Ok(hwnd) = win.hwnd() {
                        unsafe {
                            let _ = SetWindowPos(
                                HWND(hwnd.0),
                                HWND_TOPMOST,
                                0,
                                0,
                                0,
                                0,
                                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                            );
                        }
                    }
                }
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn start_topmost_watchdog(_app: AppHandle) {}
