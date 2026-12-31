use crate::settings::SoundTheme;
use crate::settings::{self, AppSettings};
use base64::{engine::general_purpose::STANDARD, Engine};
use cpal::traits::{DeviceTrait, HostTrait};
use log::{debug, error, warn};
use rodio::{buffer::SamplesBuffer, OutputStream, OutputStreamBuilder, Sink};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SoundType {
    /// Recording has started and the microphone is live.
    Start,
    /// Recording stopped; the transcription pipeline has taken the audio.
    Transcribing,
    /// Text was produced and delivered. The one cue the user is waiting on.
    Done,
    /// Something went wrong — transcription failed, or the paste did.
    Error,
    /// The user backed out before anything was transcribed.
    Cancel,
}

impl SoundType {
    /// Filename stem for this cue in the current (five-cue) scheme.
    fn cue(self) -> &'static str {
        match self {
            SoundType::Start => "start",
            SoundType::Transcribing => "transcribing",
            SoundType::Done => "done",
            SoundType::Error => "error",
            SoundType::Cancel => "cancel",
        }
    }

    /// Filename stem in the original two-cue scheme, for themes that predate
    /// the full set. `Transcribing` fires at exactly the moment the old `stop`
    /// sound did, so it maps cleanly; the remaining cues have no equivalent and
    /// fall through to the Silk set instead.
    fn legacy_cue(self) -> Option<&'static str> {
        match self {
            SoundType::Start => Some("start"),
            SoundType::Transcribing => Some("stop"),
            SoundType::Done | SoundType::Error | SoundType::Cancel => None,
        }
    }
}

/// Locate the audio file for a cue.
///
/// Resolution order, first hit wins:
///   1. the selected theme's file for this cue (`marimba_done.wav`)
///   2. the selected theme's legacy file, if the cue has one (`marimba_stop.wav`)
///   3. the Silk file for this cue (`silk_done.wav`)
///
/// This is what lets Marimba and Pop keep working while shipping only the two
/// WAVs they always had: the three new cues borrow Silk's.
fn resolve_sound_path(
    app: &AppHandle,
    settings: &AppSettings,
    sound_type: SoundType,
) -> Option<PathBuf> {
    let theme = settings.sound_theme;

    let mut candidates: Vec<(String, tauri::path::BaseDirectory)> = Vec::new();
    let base_dir = theme_base_dir(theme);

    candidates.push((theme.sound_file(sound_type.cue()), base_dir));
    if let Some(legacy) = sound_type.legacy_cue() {
        candidates.push((theme.sound_file(legacy), base_dir));
    }
    if theme != SoundTheme::Silk {
        candidates.push((
            SoundTheme::Silk.sound_file(sound_type.cue()),
            tauri::path::BaseDirectory::Resource,
        ));
    }

    for (file, dir) in candidates {
        if let Some(path) = resolve_candidate(app, &file, dir) {
            return Some(path);
        }
    }

    debug!(
        "No sound file found for cue '{}' in theme '{}'",
        sound_type.cue(),
        theme.as_str()
    );
    None
}

fn resolve_candidate(
    app: &AppHandle,
    file: &str,
    base_dir: tauri::path::BaseDirectory,
) -> Option<PathBuf> {
    let path = match base_dir {
        // Custom sounds live beside the app data, which the portable build
        // relocates; go through the helper that knows about that.
        tauri::path::BaseDirectory::AppData => crate::portable::resolve_app_data(app, file).ok()?,
        other => app.path().resolve(file, other).ok()?,
    };

    path.is_file().then_some(path)
}

fn theme_base_dir(theme: SoundTheme) -> tauri::path::BaseDirectory {
    match theme {
        SoundTheme::Custom => tauri::path::BaseDirectory::AppData,
        _ => tauri::path::BaseDirectory::Resource,
    }
}

/// Play a cue without blocking the caller. Used everywhere the pipeline must
/// keep moving — notably the `Done` cue, which must never delay the paste.
pub fn play_feedback_sound(app: &AppHandle, sound_type: SoundType) {
    let settings = settings::get_settings(app);
    if !settings.audio_feedback {
        return;
    }
    if let Some(path) = resolve_sound_path(app, &settings, sound_type) {
        play_sound_async(app, path);
    }
}

/// Play a cue and wait for it to finish. Used at recording start so the
/// microphone mute can be applied only once the sound has stopped.
pub fn play_feedback_sound_blocking(app: &AppHandle, sound_type: SoundType) {
    let settings = settings::get_settings(app);
    if !settings.audio_feedback {
        return;
    }
    if let Some(path) = resolve_sound_path(app, &settings, sound_type) {
        play_sound_blocking(app, &path);
    }
}

pub fn play_test_sound(app: &AppHandle, sound_type: SoundType) {
    let settings = settings::get_settings(app);
    if let Some(path) = resolve_sound_path(app, &settings, sound_type) {
        play_sound_blocking(app, &path);
    }
}

fn play_sound_async(app: &AppHandle, path: PathBuf) {
    let app_handle = app.clone();
    thread::spawn(move || {
        if let Err(e) = play_sound_at_path(&app_handle, path.as_path()) {
            error!("Failed to play sound '{}': {}", path.display(), e);
        }
    });
}

fn play_sound_blocking(app: &AppHandle, path: &Path) {
    if let Err(e) = play_sound_at_path(app, path) {
        error!("Failed to play sound '{}': {}", path.display(), e);
    }
}

fn play_sound_at_path(app: &AppHandle, path: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let settings = settings::get_settings(app);
    let volume = settings.audio_feedback_volume;
    let selected_device = settings.selected_output_device.clone();
    play_audio_file(path, selected_device, volume)
}

fn play_audio_file(
    path: &std::path::Path,
    selected_device: Option<String>,
    volume: f32,
) -> Result<(), Box<dyn std::error::Error>> {
    let stream_handle = open_output(selected_device.as_deref(), true)?;
    let mixer = stream_handle.mixer();

    let file = File::open(path)?;
    let buf_reader = BufReader::new(file);

    let sink = rodio::play(mixer, buf_reader)?;
    sink.set_volume(volume);
    sink.sleep_until_end();

    Ok(())
}

fn output_name(device: Option<&str>) -> Option<&str> {
    device.filter(|name| !name.is_empty() && !name.eq_ignore_ascii_case("default"))
}

fn open_output(
    device: Option<&str>,
    allow_fallback: bool,
) -> Result<OutputStream, Box<dyn std::error::Error>> {
    if let Some(name) = output_name(device) {
        let host = crate::audio_toolkit::get_cpal_host();
        for output in host.output_devices()? {
            if output.description().is_ok_and(|info| info.name() == name) {
                return Ok(OutputStreamBuilder::from_device(output)?.open_stream()?);
            }
        }
        if !allow_fallback {
            return Err("Selected output unavailable".into());
        }
        warn!("Selected device unavailable, using default device");
    }
    Ok(OutputStreamBuilder::from_default_device()?.open_stream()?)
}

#[derive(Default)]
struct CueState {
    generation: u64,
    playing: Option<Arc<Sink>>,
}

impl CueState {
    fn stop(&mut self) -> u64 {
        self.generation = self.generation.wrapping_add(1);
        if let Some(sink) = self.playing.take() {
            sink.stop();
        }
        self.generation
    }
}

static WORKSPACE_CUE: Mutex<CueState> = Mutex::new(CueState {
    generation: 0,
    playing: None,
});

/// Invalidate requests still opening a device as well as the active sound.
/// Never hold this lock while inspecting capture state or opening a stream.
pub fn stop_workspace_cue() {
    WORKSPACE_CUE.lock().unwrap().stop();
}

fn capture_active(app: &AppHandle) -> bool {
    app.try_state::<Arc<crate::workspace::Workspace>>()
        .is_some_and(|ws| ws.recording.try_lock().map_or(true, |slot| slot.is_some()))
        || app
            .try_state::<Arc<crate::managers::audio::AudioRecordingManager>>()
            .is_some_and(|audio| audio.is_recording())
}

fn cue_volume(enabled: bool, volume: f32, capturing: bool) -> Option<f32> {
    (enabled && !capturing && volume.is_finite() && volume > 0.).then_some(volume.min(1.))
}

/// Stereo 24 kHz PCM16LE. Bound even malformed IPC payloads to two seconds.
fn decode_cue(pcm: &str) -> Option<SamplesBuffer> {
    if pcm.is_empty() || pcm.len() > 256_000 {
        return None;
    }
    let bytes = STANDARD.decode(pcm).ok()?;
    if !bytes.len().is_multiple_of(4) {
        return None;
    }
    let data: Vec<_> = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|b| i16::from_le_bytes(*b) as f32 / 32768.)
        .collect();
    Some(SamplesBuffer::new(2, 24_000, data))
}

fn play_cue(app: &AppHandle, generation: u64, pcm: &str) {
    let settings = settings::get_settings(app);
    let Some(volume) = cue_volume(
        settings.audio_feedback,
        settings.audio_feedback_volume,
        capture_active(app),
    ) else {
        return;
    };
    let Some(buffer) = decode_cue(pcm) else {
        return;
    };
    let Ok(stream) = open_output(settings.selected_output_device.as_deref(), false) else {
        return;
    };
    let sink = Arc::new(Sink::connect_new(stream.mixer()));
    {
        let mut state = WORKSPACE_CUE.lock().unwrap();
        if state.generation != generation {
            return;
        }
        sink.set_volume(volume);
        state.playing = Some(sink.clone());
        sink.append(buffer);
    }
    sink.sleep_until_end();
    let mut state = WORKSPACE_CUE.lock().unwrap();
    if state.generation == generation {
        state.playing = None;
    }
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_cue(app: AppHandle, pcm: Option<String>) {
    let generation = WORKSPACE_CUE.lock().unwrap().stop();
    if let Some(pcm) = pcm {
        let _ =
            tauri::async_runtime::spawn_blocking(move || play_cue(&app, generation, &pcm)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rodio::Source;

    #[test]
    fn cue_route_and_gain_respect_settings_and_capture() {
        assert_eq!(output_name(None), None);
        assert_eq!(output_name(Some("Default")), None);
        assert_eq!(output_name(Some("default")), None);
        assert_eq!(output_name(Some("Headset")), Some("Headset"));
        assert_eq!(cue_volume(false, 0.3, false), None);
        assert_eq!(cue_volume(true, 0.3, true), None);
        assert_eq!(cue_volume(true, 0., false), None);
        assert_eq!(cue_volume(true, f32::NAN, false), None);
        assert_eq!(cue_volume(true, 0.35, false), Some(0.35));
        assert_eq!(cue_volume(true, 1.5, false), Some(1.));
    }

    #[test]
    fn cue_decoder_limits_duration_and_preserves_channel_order() {
        let pcm = STANDARD.encode([0, 64, 0, 192]);
        let audio = decode_cue(&pcm).unwrap();
        assert_eq!(audio.channels(), 2);
        assert_eq!(audio.sample_rate(), 24_000);
        assert_eq!(audio.collect::<Vec<_>>(), vec![0.5, -0.5]);
        for invalid in ["", "?", "AAA=", &"A".repeat(256_004)] {
            assert!(decode_cue(invalid).is_none());
        }
    }

    #[test]
    fn cancellation_invalidates_pending_open_and_releases_sink() {
        let (sink, _queue) = Sink::new();
        let mut state = CueState::default();
        let ticket = state.stop();
        state.playing = Some(Arc::new(sink));
        state.stop();
        assert_ne!(state.generation, ticket);
        assert!(state.playing.is_none());
    }
}
