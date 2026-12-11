use serde::Serialize;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevelEvent {
    pub level: f32,
    pub bass: f32,
    pub treble: f32,
    pub left: f32,
    pub right: f32,
    pub active: bool,
}

#[cfg(windows)]
pub fn start_audio_loopback_listener(app: AppHandle) {
    use std::ffi::c_void;
    use std::time::{Duration, Instant};
    use tauri::Emitter;
    use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceEnumerator,
        MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    const WAVE_FORMAT_PCM: u16 = 1;
    const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
    const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;

    fn read_device_id(device: &IMMDevice) -> Option<String> {
        unsafe {
            let pwstr = device.GetId().ok()?;
            let s = pwstr.to_string().ok();
            CoTaskMemFree(Some(pwstr.0 as *const c_void));
            s
        }
    }

    fn emit_level(app: &AppHandle, ev: AudioLevelEvent) {
        let _ = app.emit("audio-level", ev);
    }

    fn run_loopback_session(app: &AppHandle, enumerator: &IMMDeviceEnumerator) -> Result<(), ()> {
        unsafe {
            let device = enumerator
                .GetDefaultAudioEndpoint(eRender, eConsole)
                .map_err(|_| ())?;
            let active_id = read_device_id(&device);

            // Try full WASAPI loopback capture for bass/treble/stereo separation
            let audio_client: Result<IAudioClient, _> = device.Activate(CLSCTX_ALL, None);
            if let Ok(client) = audio_client {
                if let Ok(fmt_ptr) = client.GetMixFormat() {
                    let fmt: WAVEFORMATEX = *fmt_ptr;
                    let channels = fmt.nChannels.max(1) as usize;
                    let sample_rate = fmt.nSamplesPerSec.max(8000) as f32;
                    let bits = fmt.wBitsPerSample;
                    let format_tag = fmt.wFormatTag;

                    // Determine if sample payload is 32-bit float (standard Windows WASAPI mix format)
                    let is_float = format_tag == WAVE_FORMAT_IEEE_FLOAT
                        || (format_tag == WAVE_FORMAT_EXTENSIBLE && bits == 32);
                    let is_pcm16 = format_tag == WAVE_FORMAT_PCM && bits == 16;

                    let init_res = client.Initialize(
                        AUDCLNT_SHAREMODE_SHARED,
                        AUDCLNT_STREAMFLAGS_LOOPBACK,
                        500_000, // 50ms buffer in 100ns units
                        0,
                        fmt_ptr,
                        None,
                    );
                    CoTaskMemFree(Some(fmt_ptr as *const c_void));

                    if init_res.is_ok() && (is_float || is_pcm16) {
                        if let Ok(capture) = client.GetService::<IAudioCaptureClient>() {
                            if client.Start().is_ok() {
                                // 1-pole low-pass around ~170Hz to separate bass punch from treble/mid
                                let rc = 1.0 / (2.0 * std::f32::consts::PI * 170.0);
                                let dt = 1.0 / sample_rate;
                                let lp_alpha = (dt / (rc + dt)).clamp(0.001, 0.5);

                                let mut lp_state = 0.0f32;
                                let mut smooth_level = 0.0f32;
                                let mut smooth_bass = 0.0f32;
                                let mut smooth_treble = 0.0f32;
                                let mut smooth_left = 0.0f32;
                                let mut smooth_right = 0.0f32;
                                let mut was_active = false;
                                let mut last_dev_check = Instant::now();

                                loop {
                                    std::thread::sleep(Duration::from_millis(30));

                                    // Reconnect automatically if Windows default audio device changed
                                    if last_dev_check.elapsed() >= Duration::from_secs(2) {
                                        last_dev_check = Instant::now();
                                        if let Ok(curr_dev) =
                                            enumerator.GetDefaultAudioEndpoint(eRender, eConsole)
                                        {
                                            if read_device_id(&curr_dev) != active_id {
                                                let _ = client.Stop();
                                                return Ok(());
                                            }
                                        }
                                    }

                                    let mut sum_l = 0.0f32;
                                    let mut sum_r = 0.0f32;
                                    let mut sum_bass = 0.0f32;
                                    let mut sum_treble = 0.0f32;
                                    let mut total_frames = 0usize;

                                    loop {
                                        let packet_len = match capture.GetNextPacketSize() {
                                            Ok(n) => n,
                                            Err(_) => {
                                                let _ = client.Stop();
                                                return Err(());
                                            }
                                        };
                                        if packet_len == 0 {
                                            break;
                                        }

                                        let mut data_ptr = std::ptr::null_mut();
                                        let mut num_frames = 0u32;
                                        let mut flags = 0u32;

                                        if capture
                                            .GetBuffer(
                                                &mut data_ptr,
                                                &mut num_frames,
                                                &mut flags,
                                                None,
                                                None,
                                            )
                                            .is_err()
                                        {
                                            let _ = client.Stop();
                                            return Err(());
                                        }

                                        let silent =
                                            (flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32) != 0;
                                        if !silent && !data_ptr.is_null() && num_frames > 0 {
                                            let frames = num_frames as usize;
                                            if is_float {
                                                let slice = std::slice::from_raw_parts(
                                                    data_ptr as *const f32,
                                                    frames * channels,
                                                );
                                                for f in 0..frames {
                                                    let base = f * channels;
                                                    let l = slice[base];
                                                    let r = if channels > 1 {
                                                        slice[base + 1]
                                                    } else {
                                                        l
                                                    };
                                                    let mono = 0.5 * (l + r);
                                                    lp_state += lp_alpha * (mono - lp_state);
                                                    let hi = mono - lp_state;

                                                    sum_l += l * l;
                                                    sum_r += r * r;
                                                    sum_bass += lp_state * lp_state;
                                                    sum_treble += hi * hi;
                                                }
                                            } else if is_pcm16 {
                                                let slice = std::slice::from_raw_parts(
                                                    data_ptr as *const i16,
                                                    frames * channels,
                                                );
                                                for f in 0..frames {
                                                    let base = f * channels;
                                                    let l = slice[base] as f32 / 32768.0;
                                                    let r = if channels > 1 {
                                                        slice[base + 1] as f32 / 32768.0
                                                    } else {
                                                        l
                                                    };
                                                    let mono = 0.5 * (l + r);
                                                    lp_state += lp_alpha * (mono - lp_state);
                                                    let hi = mono - lp_state;

                                                    sum_l += l * l;
                                                    sum_r += r * r;
                                                    sum_bass += lp_state * lp_state;
                                                    sum_treble += hi * hi;
                                                }
                                            }
                                            total_frames += frames;
                                        }

                                        let _ = capture.ReleaseBuffer(num_frames);
                                    }

                                    let (raw_l, raw_r, raw_bass, raw_treble) = if total_frames > 0 {
                                        let inv = 1.0 / total_frames as f32;
                                        let rms_l = (sum_l * inv).sqrt();
                                        let rms_r = (sum_r * inv).sqrt();
                                        let rms_b = (sum_bass * inv).sqrt();
                                        let rms_t = (sum_treble * inv).sqrt();
                                        // Perceptual boost so normal desktop listening volume drives lively visuals
                                        (
                                            (rms_l * 3.8).powf(0.75).clamp(0.0, 1.0),
                                            (rms_r * 3.8).powf(0.75).clamp(0.0, 1.0),
                                            (rms_b * 4.6).powf(0.78).clamp(0.0, 1.0),
                                            (rms_t * 4.8).powf(0.78).clamp(0.0, 1.0),
                                        )
                                    } else {
                                        (0.0, 0.0, 0.0, 0.0)
                                    };

                                    let raw_level = 0.5 * (raw_l + raw_r);
                                    let attack = 0.58;
                                    let release = 0.24;
                                    let blend = |cur: f32, target: f32| {
                                        let k = if target > cur { attack } else { release };
                                        cur + (target - cur) * k
                                    };

                                    smooth_level = blend(smooth_level, raw_level);
                                    smooth_bass = blend(smooth_bass, raw_bass);
                                    smooth_treble = blend(smooth_treble, raw_treble);
                                    smooth_left = blend(smooth_left, raw_l);
                                    smooth_right = blend(smooth_right, raw_r);

                                    let active = smooth_level > 0.025 || smooth_bass > 0.03;
                                    if active || was_active {
                                        emit_level(
                                            app,
                                            AudioLevelEvent {
                                                level: if active { smooth_level } else { 0.0 },
                                                bass: if active { smooth_bass } else { 0.0 },
                                                treble: if active { smooth_treble } else { 0.0 },
                                                left: if active { smooth_left } else { 0.0 },
                                                right: if active { smooth_right } else { 0.0 },
                                                active,
                                            },
                                        );
                                        was_active = active;
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Fallback: IAudioMeterInformation peak meter (works even if loopback stream is blocked)
            let meter: IAudioMeterInformation = device.Activate(CLSCTX_ALL, None).map_err(|_| ())?;
            let mut was_active = false;
            let mut last_dev_check = Instant::now();
            loop {
                std::thread::sleep(Duration::from_millis(33));
                if last_dev_check.elapsed() >= Duration::from_secs(2) {
                    last_dev_check = Instant::now();
                    if let Ok(curr_dev) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) {
                        if read_device_id(&curr_dev) != active_id {
                            return Ok(());
                        }
                    }
                }
                let peak = meter.GetPeakValue().map_err(|_| ())?.clamp(0.0, 1.0);
                let active = peak > 0.02;
                if active || was_active {
                    let v = if active { peak } else { 0.0 };
                    emit_level(
                        app,
                        AudioLevelEvent {
                            level: v,
                            bass: v,
                            treble: v * 0.85,
                            left: v,
                            right: v,
                            active,
                        },
                    );
                    was_active = active;
                }
            }
        }
    }

    std::thread::Builder::new()
        .name("audio-loopback-listener".into())
        .spawn(move || unsafe {
            let _com_ok = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            loop {
                if let Ok(enumerator) =
                    CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
                {
                    let _ = run_loopback_session(&app, &enumerator);
                }
                std::thread::sleep(Duration::from_secs(2));
            }
            #[allow(unreachable_code)]
            if _com_ok {
                CoUninitialize();
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn start_audio_loopback_listener(_app: AppHandle) {}
