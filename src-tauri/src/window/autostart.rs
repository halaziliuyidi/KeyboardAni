#[cfg(windows)]
pub fn sync_auto_start(enabled: bool) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_FILE_NOT_FOUND;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };

    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Run\0"
        .encode_utf16()
        .collect();
    let value_name: Vec<u16> = "KeyboardAni\0".encode_utf16().collect();

    unsafe {
        let mut hkey = HKEY::default();
        let open_err = RegOpenKeyExW(
            HKEY_CURRENT_USER,
            PCWSTR(subkey.as_ptr()),
            0,
            KEY_SET_VALUE,
            &mut hkey,
        );
        if open_err.is_err() {
            return Err(format!("无法打开开机自启注册表项: {:?}", open_err));
        }

        let result = if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("无法获取当前程序路径: {e}"))?;
            let quoted = format!("\"{}\"\0", exe.to_string_lossy());
            let wide: Vec<u16> = quoted.encode_utf16().collect();
            let bytes = std::slice::from_raw_parts(
                wide.as_ptr() as *const u8,
                wide.len() * std::mem::size_of::<u16>(),
            );
            let set_err = RegSetValueExW(
                hkey,
                PCWSTR(value_name.as_ptr()),
                0,
                REG_SZ,
                Some(bytes),
            );
            if set_err.is_err() {
                Err(format!("写入开机自启注册表失败: {:?}", set_err))
            } else {
                Ok(())
            }
        } else {
            let del_err = RegDeleteValueW(hkey, PCWSTR(value_name.as_ptr()));
            if del_err.is_ok() || del_err == ERROR_FILE_NOT_FOUND {
                Ok(())
            } else {
                Err(format!("移除开机自启注册表失败: {:?}", del_err))
            }
        };

        let _ = RegCloseKey(hkey);
        result
    }
}

#[cfg(not(windows))]
pub fn sync_auto_start(_enabled: bool) -> Result<(), String> {
    Ok(())
}
