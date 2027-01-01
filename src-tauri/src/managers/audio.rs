use crate::audio_toolkit::{
    audio::RecordedTake, list_input_devices, vad::SmoothedVad, AudioRecorder, SileroVad,
};
use crate::helpers::clamshell;
use crate::settings::{get_settings, AppSettings};
use crate::utils;
use log::{debug, error};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::Manager;

const STREAM_IDLE_TIMEOUT: Duration = Duration::from_secs(30);

fn set_mute(mute: bool) {
    #[cfg(all(target_os = "macos", feature = "mac-app-store"))]
    let _ = mute;

    // Expected behavior:
    // - Windows: works on most systems using standard audio drivers.
    // - Linux: works on many systems (PipeWire, PulseAudio, ALSA),
    //   but some distros may lack the tools used.
    // - macOS: works on most standard setups via AppleScript.
    // If unsupported, fails silently.

    #[cfg(target_os = "windows")]
    {
        unsafe {
            use windows::Win32::{
                Media::Audio::{
                    eMultimedia, eRender, Endpoints::IAudioEndpointVolume, IMMDeviceEnumerator,
                    MMDeviceEnumerator,
                },
                System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
            };

            macro_rules! unwrap_or_return {
                ($expr:expr) => {
                    match $expr {
                        Ok(val) => val,
                        Err(_) => return,
                    }
                };
            }

            // Initialize the COM library for this thread.
            // If already initialized (e.g., by another library like Tauri), this does nothing.
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);

            let all_devices: IMMDeviceEnumerator =
                unwrap_or_return!(CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL));
            let default_device =
                unwrap_or_return!(all_devices.GetDefaultAudioEndpoint(eRender, eMultimedia));
            let volume_interface = unwrap_or_return!(
                default_device.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
            );

            let _ = volume_interface.SetMute(mute, std::ptr::null());
        }
    }

    #[cfg(target_os = "linux")]
    {
        use std::process::Command;

        let mute_val = if mute { "1" } else { "0" };
        let amixer_state = if mute { "mute" } else { "unmute" };

        // Try multiple backends to increase compatibility
        // 1. PipeWire (wpctl)
        if Command::new("wpctl")
            .args(["set-mute", "@DEFAULT_AUDIO_SINK@", mute_val])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
        {
            return;
        }

        // 2. PulseAudio (pactl)
        if Command::new("pactl")
            .args(["set-sink-mute", "@DEFAULT_SINK@", mute_val])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
        {
            return;
        }

        // 3. ALSA (amixer)
        let _ = Command::new("amixer")
            .args(["set", "Master", amixer_state])
            .output();
    }

    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    {
        use std::process::Command;
        let script = format!(
            "set volume output muted {}",
            if mute { "true" } else { "false" }
        );
        let _ = Command::new("osascript").args(["-e", &script]).output();
    }
}

/* ──────────────────────────────────────────────────────────────── */

#[derive(Clone, Debug)]
pub enum RecordingState {
    Idle,
    Recording { binding_id: String },
    Stopping,
}

#[derive(Clone, Debug)]
pub enum MicrophoneMode {
    AlwaysOn,
    OnDemand,
}

/* ──────────────────────────────────────────────────────────────── */

fn create_audio_recorder(
    vad_path: &str,
    app_handle: &tauri::AppHandle,
) -> Result<AudioRecorder, anyhow::Error> {
    let silero = SileroVad::new(vad_path, 0.3)
        .map_err(|e| anyhow::anyhow!("Failed to create SileroVad: {}", e))?;
    let smoothed_vad = SmoothedVad::new(Box::new(silero), 15, 15, 2);

    // Recorder with VAD plus a spectrum-level callback that forwards updates to
    // the frontend.
    let recorder = AudioRecorder::new()
        .map_err(|e| anyhow::anyhow!("Failed to create AudioRecorder: {}", e))?
        .with_vad(Box::new(smoothed_vad))
        .with_recovery_vad(Box::new(SmoothedVad::new(
            Box::new(SileroVad::new(vad_path, 0.3)?),
            15,
            15,
            2,
        )))
        .with_level_callback({
            let app_handle = app_handle.clone();
            move |levels| {
                utils::emit_levels(&app_handle, &levels);
            }
        });

    Ok(recorder)
}

/* ──────────────────────────────────────────────────────────────── */

#[derive(Clone)]
pub struct AudioRecordingManager {
    state: Arc<Mutex<RecordingState>>,
    mode: Arc<Mutex<MicrophoneMode>>,
    app_handle: tauri::AppHandle,

    recorder: Arc<Mutex<Option<AudioRecorder>>>,
    is_open: Arc<AtomicBool>,
    change_device: Arc<AtomicBool>,
    mute_generation: Arc<AtomicU64>,
    control: Arc<Mutex<()>>,
    did_mute: Arc<Mutex<bool>>,
    close_generation: Arc<AtomicU64>,
}

impl AudioRecordingManager {
    /* ---------- construction ------------------------------------------------ */

    pub fn new(app: &tauri::AppHandle) -> Result<Self, anyhow::Error> {
        let settings = get_settings(app);
        // A restored always-on preference must not prompt or break a cold launch.
        #[cfg(target_os = "macos")]
        let granted = settings.always_on_microphone
            && tauri::async_runtime::block_on(
                tauri_plugin_macos_permissions::check_microphone_permission(),
            );
        #[cfg(not(target_os = "macos"))]
        let granted = true;
        let mode = if granted && settings.always_on_microphone {
            MicrophoneMode::AlwaysOn
        } else {
            MicrophoneMode::OnDemand
        };

        let manager = Self {
            state: Arc::new(Mutex::new(RecordingState::Idle)),
            mode: Arc::new(Mutex::new(mode.clone())),
            app_handle: app.clone(),

            recorder: Arc::new(Mutex::new(None)),
            is_open: Arc::new(AtomicBool::new(false)),
            change_device: Arc::new(AtomicBool::new(false)),
            mute_generation: Arc::new(AtomicU64::new(0)),
            control: Arc::new(Mutex::new(())),
            did_mute: Arc::new(Mutex::new(false)),
            close_generation: Arc::new(AtomicU64::new(0)),
        };

        // Always-on?  Open immediately.
        if matches!(mode, MicrophoneMode::AlwaysOn) {
            if let Err(e) = manager.open_stream() {
                log::warn!("Could not warm up microphone: {e}");
                *manager.mode.lock().unwrap() = MicrophoneMode::OnDemand;
            }
        }

        Ok(manager)
    }

    /* ---------- helper methods --------------------------------------------- */

    fn get_effective_microphone_device(&self, settings: &AppSettings) -> Option<cpal::Device> {
        // Check if we're in clamshell mode and have a clamshell microphone configured
        let use_clamshell_mic = if let Ok(is_clamshell) = clamshell::is_clamshell() {
            is_clamshell && settings.clamshell_microphone.is_some()
        } else {
            false
        };

        let device_name = if use_clamshell_mic {
            settings.clamshell_microphone.as_ref().unwrap()
        } else {
            settings.selected_microphone.as_ref()?
        };

        // Find the device by name
        match list_input_devices() {
            Ok(devices) => devices
                .into_iter()
                .find(|d| d.name == *device_name)
                .map(|d| d.device),
            Err(e) => {
                debug!("Failed to list devices, using default: {}", e);
                None
            }
        }
    }

    fn schedule_lazy_close(&self) {
        let generation = self.close_generation.fetch_add(1, Ordering::SeqCst) + 1;
        let app = self.app_handle.clone();
        std::thread::spawn(move || {
            std::thread::sleep(STREAM_IDLE_TIMEOUT);
            let rm = app.state::<Arc<AudioRecordingManager>>();
            let _control = rm.control.lock().unwrap();
            if rm.close_generation.load(Ordering::SeqCst) == generation
                && !rm.is_recording()
                && matches!(*rm.mode.lock().unwrap(), MicrophoneMode::OnDemand)
            {
                rm.close_stream();
            }
        });
    }

    pub fn mute_generation(&self) -> u64 {
        self.mute_generation.load(Ordering::SeqCst)
    }

    pub fn apply_mute_for(&self, generation: u64) {
        if !get_settings(&self.app_handle).mute_while_recording {
            return;
        }
        let mut did_mute = self.did_mute.lock().unwrap();
        if self.mute_generation() == generation
            && matches!(
                *self.state.lock().unwrap(),
                RecordingState::Recording { .. }
            )
            && !self
                .app_handle
                .try_state::<Arc<crate::workspace::Workspace>>()
                .is_some_and(|ws| ws.meeting_active.load(Ordering::SeqCst))
        {
            set_mute(true);
            *did_mute = true;
        }
    }

    pub fn remove_mute(&self) {
        self.mute_generation.fetch_add(1, Ordering::SeqCst);
        let mut did_mute = self.did_mute.lock().unwrap();
        if *did_mute {
            set_mute(false);
            *did_mute = false;
        }
    }

    /// Prepare detector sessions only. Never open an input or request access here.
    pub(crate) fn prepare_detectors(&self) {
        if let Ok(_guard) = self.control.try_lock() {
            if self.prepare_recorder().is_err() {
                log::debug!("Detector preparation deferred until the next take");
            }
        }
    }

    fn prepare_recorder(&self) -> anyhow::Result<()> {
        if self.recorder.lock().unwrap().is_none() {
            let vad_path = self.app_handle.path().resolve(
                "resources/models/silero_vad_v4.onnx",
                tauri::path::BaseDirectory::Resource,
            )?;
            let recorder = create_audio_recorder(
                vad_path
                    .to_str()
                    .ok_or_else(|| anyhow::anyhow!("VAD path is not valid UTF-8"))?,
                &self.app_handle,
            )?;
            *self.recorder.lock().unwrap() = Some(recorder);
        }
        Ok(())
    }

    /// All device changes are serialized on control. No state, mode, or mute
    /// guard is held across a device or worker wait. The callback never needs control.
    fn open_stream(&self) -> anyhow::Result<()> {
        if self.is_microphone_open() {
            return Ok(());
        }
        let settings = get_settings(&self.app_handle);
        let device = self.get_effective_microphone_device(&settings);
        self.prepare_recorder()?;
        let mut recorder = self.recorder.lock().unwrap().take().unwrap();
        let result = recorder
            .open(device)
            .map_err(|e| anyhow::anyhow!("Failed to open microphone: {e}"));
        *self.recorder.lock().unwrap() = Some(recorder);
        self.is_open.store(result.is_ok(), Ordering::Release);
        result
    }

    fn close_stream(&self) {
        self.is_open.store(false, Ordering::Release);
        let mut recorder = self.recorder.lock().unwrap().take();
        if let Some(r) = &mut recorder {
            if r.close().is_err() {
                // A tardy worker may still own detector state. The next take
                // must allocate a new one instead of accepting a stale reset.
                return;
            }
        }
        *self.recorder.lock().unwrap() = recorder;
    }

    pub fn update_mode(&self, new_mode: MicrophoneMode) -> anyhow::Result<()> {
        let _control = self.control.lock().unwrap();
        if !self.is_recording() {
            match new_mode {
                MicrophoneMode::AlwaysOn => self.open_stream()?,
                MicrophoneMode::OnDemand if self.is_microphone_open() => self.close_stream(),
                MicrophoneMode::OnDemand => {}
            }
        }
        *self.mode.lock().unwrap() = new_mode;
        self.close_generation.fetch_add(1, Ordering::SeqCst);
        Ok(())
    }

    pub fn try_start_recording(&self, binding_id: &str) -> bool {
        let _control = self.control.lock().unwrap();
        if self.is_recording() {
            return false;
        }
        // Reserve the private interval before opening a device, including its
        // startup latency. A failed start must release the reservation too.
        crate::workspace::capture::set_mic_gate(true);
        crate::audio_feedback::stop_workspace_cue();
        self.close_generation.fetch_add(1, Ordering::SeqCst);
        self.mute_generation.fetch_add(1, Ordering::SeqCst);
        let result = self.open_stream().and_then(|()| {
            let recorder = self.recorder.lock().unwrap().take().unwrap();
            let result = recorder.start().map_err(anyhow::Error::msg);
            *self.recorder.lock().unwrap() = Some(recorder);
            result
        });
        if let Err(e) = result {
            crate::workspace::capture::set_mic_gate(false);
            self.close_stream();
            error!("Microphone startup failed: {e}");
            return false;
        }
        *self.state.lock().unwrap() = RecordingState::Recording {
            binding_id: binding_id.to_string(),
        };
        true
    }

    pub fn update_selected_device(&self) -> anyhow::Result<()> {
        let _control = self.control.lock().unwrap();
        if self.is_recording() {
            self.change_device.store(true, Ordering::Release);
        } else if self.is_microphone_open() {
            self.close_generation.fetch_add(1, Ordering::SeqCst);
            self.close_stream();
            if matches!(*self.mode.lock().unwrap(), MicrophoneMode::AlwaysOn) {
                self.open_stream()?;
            }
        }
        Ok(())
    }

    fn finish_stream(&self, interrupted: bool) {
        crate::workspace::capture::set_mic_gate(false);
        self.remove_mute();
        let changed = self.change_device.swap(false, Ordering::AcqRel);
        let on_demand = matches!(*self.mode.lock().unwrap(), MicrophoneMode::OnDemand);
        if interrupted || changed {
            self.close_stream();
            if changed && !on_demand && !interrupted {
                if let Err(e) = self.open_stream() {
                    error!("Could not switch microphone: {e}");
                }
            }
        } else if on_demand {
            if get_settings(&self.app_handle).lazy_stream_close {
                self.schedule_lazy_close();
            } else {
                self.close_stream();
            }
        }
        *self.state.lock().unwrap() = RecordingState::Idle;
    }

    pub fn stop_take(&self, binding_id: &str) -> Result<RecordedTake, String> {
        let _control = self.control.lock().unwrap();
        if !matches!(&*self.state.lock().unwrap(), RecordingState::Recording {binding_id: active} if active == binding_id)
        {
            return Err("This recording is no longer active.".into());
        }
        *self.state.lock().unwrap() = RecordingState::Stopping;
        let tail = get_settings(&self.app_handle).extra_recording_buffer_ms;
        if tail > 0 {
            std::thread::sleep(Duration::from_millis(tail));
        }
        let recorder = self.recorder.lock().unwrap().take();
        let result = recorder
            .as_ref()
            .ok_or_else(|| "Microphone unavailable.".to_owned())
            .and_then(AudioRecorder::stop_take);
        *self.recorder.lock().unwrap() = recorder;
        self.finish_stream(result.is_err());
        let mut take = result?;
        take.pad_for_recognition();
        Ok(take)
    }

    pub fn snapshot(&self, max_samples: usize) -> Option<(usize, Vec<f32>)> {
        if !matches!(
            *self.state.lock().unwrap(),
            RecordingState::Recording { .. }
        ) {
            return None;
        }
        self.recorder
            .try_lock()
            .ok()?
            .as_ref()?
            .snapshot(max_samples)
    }

    pub fn is_microphone_open(&self) -> bool {
        self.is_open.load(Ordering::Acquire)
    }

    pub fn is_recording(&self) -> bool {
        !matches!(*self.state.lock().unwrap(), RecordingState::Idle)
    }

    pub fn cancel_recording(&self) {
        let _control = self.control.lock().unwrap();
        if self.is_recording() {
            *self.state.lock().unwrap() = RecordingState::Stopping;
            if let Some(recorder) = self.recorder.lock().unwrap().as_ref() {
                recorder.cancel();
            }
            self.finish_stream(false);
        }
    }
}
