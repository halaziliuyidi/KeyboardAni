use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

pub const BASE_WINDOW_WIDTH: f64 = 540.0;
pub const BASE_WINDOW_HEIGHT: f64 = 390.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub scale: f64,
    pub opacity: f64,
    pub language: String,
    pub character_id: String,
    pub cat_coat: String,
    pub always_on_top: bool,
    pub auto_start: bool,
    pub click_through_locked: bool,
    pub prevent_head_look_down: bool,
    pub privacy_mode: bool,
    pub show_key_labels: bool,
    pub show_floating_key_chars: bool,
    pub keyboard_layout: String,
    pub keyboard_theme: String,
    pub mirror_desk: bool,
    pub desk_color: String,
    pub desk_mat_color: String,
    pub mouse_color: String,
    pub audio_reactive: bool,
    pub audio_sensitivity: f32,
    pub music_head_sway: f32,
    pub music_effect_scale: f32,
    pub music_effect_style: String,
    pub music_bloom_intensity: f32,
    pub music_rainbow_mode: bool,
    pub show_headphones: bool,
    pub fur_color_top: String,
    pub fur_color_bottom: String,
    pub headphone_color: String,
    pub music_particle_color: String,
    pub chroma_key: String,
    pub sleep_timeout_secs: u32,
    pub avatar_offset_y: f32,
    pub avatar_offset_z: f32,
    pub avatar_scale: f32,
    pub avatar_head_pitch: f32,
    pub window_x: Option<i32>,
    pub window_y: Option<i32>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            scale: 1.0,
            opacity: 1.0,
            language: "auto".to_string(),
            character_id: "plush_buddy".to_string(),
            cat_coat: "black".to_string(),
            always_on_top: true,
            auto_start: false,
            click_through_locked: false,
            prevent_head_look_down: true,
            privacy_mode: false,
            show_key_labels: true,
            show_floating_key_chars: true,
            keyboard_layout: "104".to_string(),
            keyboard_theme: "retro".to_string(),
            mirror_desk: false,
            desk_color: "#D4A36E".to_string(),
            desk_mat_color: "#3B435A".to_string(),
            mouse_color: "#F5F3EE".to_string(),
            audio_reactive: true,
            audio_sensitivity: 1.0,
            music_head_sway: 1.0,
            music_effect_scale: 1.0,
            music_effect_style: "back_halo".to_string(),
            music_bloom_intensity: 1.4,
            music_rainbow_mode: true,
            show_headphones: true,
            fur_color_top: "#F8F0E3".to_string(),
            fur_color_bottom: "#E4C09B".to_string(),
            headphone_color: "#1ED760".to_string(),
            music_particle_color: "#4CE8FF".to_string(),
            chroma_key: "none".to_string(),
            sleep_timeout_secs: 10,
            avatar_offset_y: 0.0,
            avatar_offset_z: 0.0,
            avatar_scale: 1.0,
            avatar_head_pitch: 8.0,
            window_x: None,
            window_y: None,
        }
    }
}

fn sanitize_hex_color(val: &mut String, fallback: &str) {
    let trimmed = val.trim();
    let valid = trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed[1..].chars().all(|c| c.is_ascii_hexdigit());
    if valid {
        *val = trimmed.to_ascii_uppercase();
    } else {
        *val = fallback.to_string();
    }
}

impl AppSettings {
    pub fn sanitize(&mut self) {
        self.scale = self.scale.clamp(0.5, 1.6);
        self.opacity = self.opacity.clamp(0.2, 1.0);
        self.audio_sensitivity = self.audio_sensitivity.clamp(0.3, 2.5);
        self.music_head_sway = self.music_head_sway.clamp(0.0, 2.5);
        self.music_effect_scale = self.music_effect_scale.clamp(0.6, 1.6);
        self.music_bloom_intensity = self.music_bloom_intensity.clamp(0.4, 2.2);
        self.sleep_timeout_secs = self.sleep_timeout_secs.clamp(3, 3600);
        self.avatar_offset_y = self.avatar_offset_y.clamp(-1.0, 1.0);
        self.avatar_offset_z = self.avatar_offset_z.clamp(-1.0, 1.0);
        self.avatar_scale = self.avatar_scale.clamp(0.4, 2.2);
        self.avatar_head_pitch = self.avatar_head_pitch.clamp(-15.0, 30.0);
        sanitize_hex_color(&mut self.desk_color, "#D4A36E");
        sanitize_hex_color(&mut self.desk_mat_color, "#3B435A");
        sanitize_hex_color(&mut self.mouse_color, "#F5F3EE");
        sanitize_hex_color(&mut self.fur_color_top, "#F8F0E3");
        sanitize_hex_color(&mut self.fur_color_bottom, "#E4C09B");
        sanitize_hex_color(&mut self.headphone_color, "#1ED760");
        sanitize_hex_color(&mut self.music_particle_color, "#4CE8FF");
        if !matches!(self.language.as_str(), "auto" | "zh" | "en") {
            self.language = "auto".to_string();
        }
        if !matches!(
            self.character_id.as_str(),
            "plush_buddy" | "plush_plug_cat" | "star_drifter" | "paw_cat"
        ) {
            self.character_id = "plush_buddy".to_string();
        }
        if !matches!(
            self.cat_coat.as_str(),
            "black" | "orange" | "snow" | "calico" | "silver" | "mackerel"
        ) {
            self.cat_coat = "black".to_string();
        }
        if !matches!(self.keyboard_layout.as_str(), "104" | "98" | "65") {
            self.keyboard_layout = "104".to_string();
        }
        if !matches!(
            self.keyboard_theme.as_str(),
            "retro" | "minimal" | "cyber" | "sakura"
        ) {
            self.keyboard_theme = "retro".to_string();
        }
        if !matches!(
            self.music_effect_style.as_str(),
            "back_halo" | "ear_waves" | "body_notes"
        ) {
            self.music_effect_style = "back_halo".to_string();
        }
        if !matches!(
            self.chroma_key.as_str(),
            "none" | "green" | "blue" | "magenta"
        ) {
            self.chroma_key = "none".to_string();
        }
    }
}

pub fn config_file_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    base.join("KeyboardAni").join("settings.json")
}

pub fn load_settings() -> AppSettings {
    let path = config_file_path();
    let mut settings = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<AppSettings>(&raw).ok())
        .unwrap_or_default();
    settings.sanitize();
    settings
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let path = config_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("failed to create config dir: {e}"))?;
    }
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("failed to serialize settings: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, json).map_err(|e| format!("failed to write temp settings: {e}"))?;
    fs::rename(&tmp_path, &path).map_err(|e| format!("failed to commit settings: {e}"))?;
    Ok(())
}

#[cfg(windows)]
pub fn detect_system_language() -> &'static str {
    use windows::Win32::Globalization::GetUserDefaultUILanguage;
    let lang_id = unsafe { GetUserDefaultUILanguage() };
    // Primary language ID 0x04 = LANG_CHINESE
    if (lang_id & 0x03FF) == 0x04 {
        "zh"
    } else {
        "en"
    }
}

#[cfg(not(windows))]
pub fn detect_system_language() -> &'static str {
    let env_lang = std::env::var("LC_ALL")
        .or_else(|_| std::env::var("LANG"))
        .unwrap_or_default()
        .to_ascii_lowercase();
    if env_lang.starts_with("zh") {
        "zh"
    } else {
        "en"
    }
}

pub fn resolve_language(pref: &str) -> &'static str {
    match pref {
        "zh" => "zh",
        "en" => "en",
        _ => detect_system_language(),
    }
}
