use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyInputEvent {
    pub code: String,
    pub pressed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MouseButtonEvent {
    pub button: String,
    pub pressed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MouseMoveEvent {
    pub dx: i32,
    pub dy: i32,
    pub nx: f32,
    pub ny: f32,
    pub wheel: i32,
    pub in_window: bool,
    pub win_x: f32,
    pub win_y: f32,
}

#[cfg(windows)]
pub fn start_raw_input_listener(app: AppHandle) {
    use crate::window::overlay::set_alt_override;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::sync::{Mutex, OnceLock};
    use std::time::{Duration, Instant};
    use tauri::{Emitter, Manager};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::Input::{
        GetRawInputData, RegisterRawInputDevices, HRAWINPUT, RAWINPUT, RAWINPUTDEVICE,
        RAWINPUTHEADER, RIDEV_INPUTSINK, RID_INPUT, RIM_TYPEKEYBOARD, RIM_TYPEMOUSE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetCursorPos, GetMessageW,
        GetSystemMetrics, GetWindowRect, RegisterClassW, TranslateMessage, HWND_MESSAGE, MSG,
        SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
        WINDOW_EX_STYLE, WINDOW_STYLE, WM_INPUT, WNDCLASSW,
    };

    const RI_KEY_BREAK_FLAG: u16 = 0x0001;
    const RI_KEY_E0_FLAG: u16 = 0x0002;
    const RI_KEY_E1_FLAG: u16 = 0x0004;

    const RI_MOUSE_LEFT_DOWN: u16 = 0x0001;
    const RI_MOUSE_LEFT_UP: u16 = 0x0002;
    const RI_MOUSE_RIGHT_DOWN: u16 = 0x0004;
    const RI_MOUSE_RIGHT_UP: u16 = 0x0008;
    const RI_MOUSE_MIDDLE_DOWN: u16 = 0x0010;
    const RI_MOUSE_MIDDLE_UP: u16 = 0x0020;
    const RI_MOUSE_X1_DOWN: u16 = 0x0040;
    const RI_MOUSE_X1_UP: u16 = 0x0080;
    const RI_MOUSE_X2_DOWN: u16 = 0x0100;
    const RI_MOUSE_X2_UP: u16 = 0x0200;
    const RI_MOUSE_WHEEL_FLAG: u16 = 0x0400;

    struct MouseCoalescer {
        dx: i32,
        dy: i32,
        wheel: i32,
        last_emit: Instant,
        alt_left: bool,
        alt_right: bool,
    }

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    static COALESCER: OnceLock<Mutex<MouseCoalescer>> = OnceLock::new();

    let _ = APP_HANDLE.set(app);
    let _ = COALESCER.set(Mutex::new(MouseCoalescer {
        dx: 0,
        dy: 0,
        wheel: 0,
        last_emit: Instant::now() - Duration::from_millis(50),
        alt_left: false,
        alt_right: false,
    }));

    fn cursor_metrics(app: &AppHandle) -> (f32, f32, bool, f32, f32) {
        unsafe {
            let mut pt = POINT::default();
            if GetCursorPos(&mut pt).is_err() {
                return (0.0, 0.0, false, 0.0, 0.0);
            }
            let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1);
            let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1);
            let nx = (((pt.x - vx) as f32 / vw as f32) * 2.0 - 1.0).clamp(-1.0, 1.0);
            let ny = (((pt.y - vy) as f32 / vh as f32) * 2.0 - 1.0).clamp(-1.0, 1.0);

            let mut in_window = false;
            let mut win_x = 0.0f32;
            let mut win_y = 0.0f32;

            if let Some(win) = app.get_webview_window("main") {
                if let Ok(raw_hwnd) = win.hwnd() {
                    let mut rect = RECT::default();
                    if GetWindowRect(HWND(raw_hwnd.0), &mut rect).is_ok() {
                        let w = (rect.right - rect.left).max(1);
                        let h = (rect.bottom - rect.top).max(1);
                        if pt.x >= rect.left
                            && pt.x <= rect.right
                            && pt.y >= rect.top
                            && pt.y <= rect.bottom
                        {
                            in_window = true;
                            win_x = (pt.x - rect.left) as f32 / w as f32;
                            win_y = (pt.y - rect.top) as f32 / h as f32;
                        }
                    }
                }
            }

            (nx, ny, in_window, win_x, win_y)
        }
    }

    fn map_scancode_to_web_code(make_code: u16, is_e0: bool, is_e1: bool) -> Option<&'static str> {
        if is_e1 {
            return Some("Pause");
        }
        if is_e0 {
            return match make_code {
                0x1C => Some("NumpadEnter"),
                0x1D => Some("ControlRight"),
                0x35 => Some("NumpadDivide"),
                0x37 => Some("PrintScreen"),
                0x38 => Some("AltRight"),
                0x47 => Some("Home"),
                0x48 => Some("ArrowUp"),
                0x49 => Some("PageUp"),
                0x4B => Some("ArrowLeft"),
                0x4D => Some("ArrowRight"),
                0x4F => Some("End"),
                0x50 => Some("ArrowDown"),
                0x51 => Some("PageDown"),
                0x52 => Some("Insert"),
                0x53 => Some("Delete"),
                0x5B => Some("MetaLeft"),
                0x5C => Some("MetaRight"),
                0x5D => Some("ContextMenu"),
                _ => None,
            };
        }

        match make_code {
            0x01 => Some("Escape"),
            0x02 => Some("Digit1"),
            0x03 => Some("Digit2"),
            0x04 => Some("Digit3"),
            0x05 => Some("Digit4"),
            0x06 => Some("Digit5"),
            0x07 => Some("Digit6"),
            0x08 => Some("Digit7"),
            0x09 => Some("Digit8"),
            0x0A => Some("Digit9"),
            0x0B => Some("Digit0"),
            0x0C => Some("Minus"),
            0x0D => Some("Equal"),
            0x0E => Some("Backspace"),
            0x0F => Some("Tab"),
            0x10 => Some("KeyQ"),
            0x11 => Some("KeyW"),
            0x12 => Some("KeyE"),
            0x13 => Some("KeyR"),
            0x14 => Some("KeyT"),
            0x15 => Some("KeyY"),
            0x16 => Some("KeyU"),
            0x17 => Some("KeyI"),
            0x18 => Some("KeyO"),
            0x19 => Some("KeyP"),
            0x1A => Some("BracketLeft"),
            0x1B => Some("BracketRight"),
            0x1C => Some("Enter"),
            0x1D => Some("ControlLeft"),
            0x1E => Some("KeyA"),
            0x1F => Some("KeyS"),
            0x20 => Some("KeyD"),
            0x21 => Some("KeyF"),
            0x22 => Some("KeyG"),
            0x23 => Some("KeyH"),
            0x24 => Some("KeyJ"),
            0x25 => Some("KeyK"),
            0x26 => Some("KeyL"),
            0x27 => Some("Semicolon"),
            0x28 => Some("Quote"),
            0x29 => Some("Backquote"),
            0x2A => Some("ShiftLeft"),
            0x2B => Some("Backslash"),
            0x2C => Some("KeyZ"),
            0x2D => Some("KeyX"),
            0x2E => Some("KeyC"),
            0x2F => Some("KeyV"),
            0x30 => Some("KeyB"),
            0x31 => Some("KeyN"),
            0x32 => Some("KeyM"),
            0x33 => Some("Comma"),
            0x34 => Some("Period"),
            0x35 => Some("Slash"),
            0x36 => Some("ShiftRight"),
            0x37 => Some("NumpadMultiply"),
            0x38 => Some("AltLeft"),
            0x39 => Some("Space"),
            0x3A => Some("CapsLock"),
            0x3B => Some("F1"),
            0x3C => Some("F2"),
            0x3D => Some("F3"),
            0x3E => Some("F4"),
            0x3F => Some("F5"),
            0x40 => Some("F6"),
            0x41 => Some("F7"),
            0x42 => Some("F8"),
            0x43 => Some("F9"),
            0x44 => Some("F10"),
            0x45 => Some("NumLock"),
            0x46 => Some("ScrollLock"),
            0x47 => Some("Numpad7"),
            0x48 => Some("Numpad8"),
            0x49 => Some("Numpad9"),
            0x4A => Some("NumpadSubtract"),
            0x4B => Some("Numpad4"),
            0x4C => Some("Numpad5"),
            0x4D => Some("Numpad6"),
            0x4E => Some("NumpadAdd"),
            0x4F => Some("Numpad1"),
            0x50 => Some("Numpad2"),
            0x51 => Some("Numpad3"),
            0x52 => Some("Numpad0"),
            0x53 => Some("NumpadDecimal"),
            0x57 => Some("F11"),
            0x58 => Some("F12"),
            _ => None,
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_INPUT {
            let mut size: u32 = 0;
            let header_size = size_of::<RAWINPUTHEADER>() as u32;
            let hraw = HRAWINPUT(lparam.0 as *mut c_void);
            if GetRawInputData(hraw, RID_INPUT, None, &mut size, header_size) == 0 && size > 0 {
                let mut buf = vec![0u8; size as usize];
                let read = GetRawInputData(
                    hraw,
                    RID_INPUT,
                    Some(buf.as_mut_ptr() as *mut c_void),
                    &mut size,
                    header_size,
                );
                if read != u32::MAX && (read as usize) >= size_of::<RAWINPUTHEADER>() {
                    let raw = &*(buf.as_ptr() as *const RAWINPUT);
                    if let Some(app) = APP_HANDLE.get() {
                        if raw.header.dwType == RIM_TYPEKEYBOARD.0 {
                            let kb = raw.data.keyboard;
                            let pressed = (kb.Flags & RI_KEY_BREAK_FLAG) == 0;
                            let is_e0 = (kb.Flags & RI_KEY_E0_FLAG) != 0;
                            let is_e1 = (kb.Flags & RI_KEY_E1_FLAG) != 0;

                            if let Some(code) = map_scancode_to_web_code(kb.MakeCode, is_e0, is_e1) {
                                // Track Alt for temporary click-through override
                                if code == "AltLeft" || code == "AltRight" {
                                    if let Some(lock) = COALESCER.get() {
                                        if let Ok(mut guard) = lock.lock() {
                                            if code == "AltLeft" {
                                                guard.alt_left = pressed;
                                            } else {
                                                guard.alt_right = pressed;
                                            }
                                            let any_alt = guard.alt_left || guard.alt_right;
                                            drop(guard);
                                            set_alt_override(app, any_alt);
                                        }
                                    }
                                }

                                let _ = app.emit(
                                    "raw-key",
                                    KeyInputEvent {
                                        code: code.to_string(),
                                        pressed,
                                    },
                                );
                            }
                        } else if raw.header.dwType == RIM_TYPEMOUSE.0 {
                            let mouse = raw.data.mouse;
                            let flags = mouse.Anonymous.Anonymous.usButtonFlags;
                            let data = mouse.Anonymous.Anonymous.usButtonData;

                            let button_events: &[(u16, &str, bool)] = &[
                                (RI_MOUSE_LEFT_DOWN, "left", true),
                                (RI_MOUSE_LEFT_UP, "left", false),
                                (RI_MOUSE_RIGHT_DOWN, "right", true),
                                (RI_MOUSE_RIGHT_UP, "right", false),
                                (RI_MOUSE_MIDDLE_DOWN, "middle", true),
                                (RI_MOUSE_MIDDLE_UP, "middle", false),
                                (RI_MOUSE_X1_DOWN, "x1", true),
                                (RI_MOUSE_X1_UP, "x1", false),
                                (RI_MOUSE_X2_DOWN, "x2", true),
                                (RI_MOUSE_X2_UP, "x2", false),
                            ];

                            for &(mask, name, pressed) in button_events {
                                if (flags & mask) != 0 {
                                    let _ = app.emit(
                                        "raw-mouse-button",
                                        MouseButtonEvent {
                                            button: name.to_string(),
                                            pressed,
                                        },
                                    );
                                }
                            }

                            let wheel_delta = if (flags & RI_MOUSE_WHEEL_FLAG) != 0 {
                                (data as i16) as i32
                            } else {
                                0
                            };

                            if mouse.lLastX != 0 || mouse.lLastY != 0 || wheel_delta != 0 {
                                if let Some(lock) = COALESCER.get() {
                                    if let Ok(mut guard) = lock.lock() {
                                        guard.dx += mouse.lLastX;
                                        guard.dy += mouse.lLastY;
                                        guard.wheel += wheel_delta;

                                        let now = Instant::now();
                                        let should_flush = wheel_delta != 0
                                            || now.duration_since(guard.last_emit)
                                                >= Duration::from_millis(16);

                                        if should_flush {
                                            let dx = guard.dx;
                                            let dy = guard.dy;
                                            let wheel = guard.wheel;
                                            guard.dx = 0;
                                            guard.dy = 0;
                                            guard.wheel = 0;
                                            guard.last_emit = now;
                                            drop(guard);

                                            let (nx, ny, in_window, win_x, win_y) =
                                                cursor_metrics(app);
                                            let _ = app.emit(
                                                "raw-mouse-move",
                                                MouseMoveEvent {
                                                    dx,
                                                    dy,
                                                    nx,
                                                    ny,
                                                    wheel,
                                                    in_window,
                                                    win_x,
                                                    win_y,
                                                },
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            return LRESULT(0);
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    std::thread::Builder::new()
        .name("raw-input-listener".into())
        .spawn(move || unsafe {
            let class_name: Vec<u16> = "KeyboardAniRawInputSink\0".encode_utf16().collect();
            let hinstance = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();

            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                hInstance: hinstance.into(),
                lpszClassName: PCWSTR(class_name.as_ptr()),
                ..Default::default()
            };
            RegisterClassW(&wc);

            let hwnd = match CreateWindowExW(
                WINDOW_EX_STYLE(0),
                PCWSTR(class_name.as_ptr()),
                PCWSTR::null(),
                WINDOW_STYLE(0),
                0,
                0,
                0,
                0,
                HWND_MESSAGE,
                None,
                hinstance,
                None,
            ) {
                Ok(h) => h,
                Err(_) => return,
            };

            let devices = [
                // Generic Desktop Controls -> Mouse
                RAWINPUTDEVICE {
                    usUsagePage: 0x01,
                    usUsage: 0x02,
                    dwFlags: RIDEV_INPUTSINK,
                    hwndTarget: hwnd,
                },
                // Generic Desktop Controls -> Keyboard
                RAWINPUTDEVICE {
                    usUsagePage: 0x01,
                    usUsage: 0x06,
                    dwFlags: RIDEV_INPUTSINK,
                    hwndTarget: hwnd,
                },
            ];

            if RegisterRawInputDevices(&devices, size_of::<RAWINPUTDEVICE>() as u32).is_err() {
                return;
            }

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, hwnd, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn start_raw_input_listener(_app: AppHandle) {}
