//! Decode once at a pause instead of repeatedly decoding a moving window.
//! A preview belongs to a single take. It may save work at release only if
//! the *entire* submitted audio and pinned inference configuration agree.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

use crate::managers::audio::AudioRecordingManager;
use crate::managers::transcription::{passage::Prefix, TranscriptionManager};
use crate::settings::{AppSettings, OverlayPosition};

const SECOND: usize = 16_000;
const WINDOW: usize = 12 * SECOND;
const POLL: Duration = Duration::from_millis(240);

#[derive(Default)]
struct Session {
    stopped: AtomicBool,
    complete: Mutex<Option<Preview>>,
    prefix: Mutex<Prefix>,
}

pub(crate) struct Preview {
    audio: Vec<f32>,
    text: String,
}

impl Preview {
    pub(crate) fn reuse(&self, final_audio: &[f32]) -> Option<String> {
        // A partial block, rescued audio, trailing negation, or changed seam
        // invalidates every provisional word. Never splice model text.
        (self.audio == final_audio
            && !self.text.is_empty()
            && std::env::var_os("SILKSCRIBE_DISABLE_PREVIEW_REUSE").is_none())
        .then(|| self.text.clone())
    }
}

static RUNNING: Mutex<Option<Arc<Session>>> = Mutex::new(None);

pub fn wanted(settings: &AppSettings) -> bool {
    settings.live_text_preview && settings.overlay_position != OverlayPosition::None
}

pub fn start(app: &AppHandle, settings: &AppSettings) {
    stop();
    let background = settings.selected_model == "parakeet-tdt-0.6b-v3"
        && std::env::var_os("SILKSCRIBE_DISABLE_PREVIEW_REUSE").is_none();
    if !wanted(settings) && !background {
        return;
    }
    let settings = settings.clone();
    let session = Arc::new(Session::default());
    *RUNNING.lock().unwrap_or_else(|e| e.into_inner()) = Some(session.clone());
    let app = app.clone();
    std::thread::spawn(move || {
        let (Some(audio), Some(engine)) = (
            app.try_state::<Arc<AudioRecordingManager>>()
                .map(|s| Arc::clone(&s)),
            app.try_state::<Arc<TranscriptionManager>>()
                .map(|s| Arc::clone(&s)),
        ) else {
            return;
        };
        let (mut seen, mut decoded) = (0, 0);
        loop {
            std::thread::sleep(POLL);
            if session.stopped.load(Ordering::Acquire) {
                break;
            }
            if !engine.is_model_loaded() || !engine.engine_is_fast() {
                continue;
            }
            #[cfg(target_os = "macos")]
            if !crate::workspace::allow_optional_inference() {
                continue;
            }
            // Poll length without copying audio. Retained samples only stop
            // growing after the detector's hangover has already expired.
            let Some((total, _)) = audio.snapshot(0) else {
                continue;
            };
            if background {
                // Only copy the trailing slice. Prefer dropping speculative
                // work over extending a recorder lock or queueing inference.
                let start = session
                    .prefix
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .len();
                if total >= start + 22 * SECOND
                    && total <= start + 40 * SECOND
                    && start < 1200 * SECOND
                {
                    if let Some((end, raw)) = audio.snapshot(total - start) {
                        if end == total
                            && raw.len() == end - start
                            && !session.stopped.load(Ordering::Acquire)
                        {
                            let mut temp = std::mem::take(
                                &mut *session.prefix.lock().unwrap_or_else(|e| e.into_inner()),
                            );
                            engine.prepare_block(&raw, &mut temp);
                            if !session.stopped.load(Ordering::Acquire) {
                                *session.prefix.lock().unwrap_or_else(|e| e.into_inner()) = temp;
                            }
                        }
                    }
                }
            }
            if !wanted(&settings) {
                continue;
            }
            if total != seen {
                seen = total;
                continue;
            }
            if total < SECOND || total <= decoded {
                continue;
            }
            let Some((end, tail)) = audio.snapshot(WINDOW) else {
                continue;
            };
            if end != total || session.stopped.load(Ordering::Acquire) {
                continue;
            }
            let Some(text) = engine.transcribe_partial(tail.clone(), &settings) else {
                continue;
            };
            decoded = total;
            if session.stopped.load(Ordering::Acquire) || !audio.is_recording() {
                break;
            }
            if text.trim().is_empty() || audio.snapshot(0).map(|s| s.0) != Some(total) {
                continue;
            }
            if total == tail.len() {
                *session.complete.lock().unwrap_or_else(|e| e.into_inner()) = Some(Preview {
                    audio: tail,
                    text: text.clone(),
                });
            }
            // Synchronize publication with stop so a delayed native call can
            // never publish into a newer take.
            let running = RUNNING.lock().unwrap_or_else(|e| e.into_inner());
            if !running
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(current, &session))
            {
                break;
            }
            if let Some(overlay) = app.get_webview_window("recording_overlay") {
                let _ = overlay.emit("overlay-partial", text.trim());
            }
        }
    });
}

pub fn stop() -> (Option<Preview>, Option<Prefix>) {
    let Some(session) = RUNNING.lock().unwrap_or_else(|e| e.into_inner()).take() else {
        return (None, None);
    };
    session.stopped.store(true, Ordering::Release);
    let completed = session
        .complete
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take();
    let prefix = std::mem::take(&mut *session.prefix.lock().unwrap_or_else(|e| e.into_inner()));
    (completed, (prefix.len() > 0).then_some(prefix))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_identical_whole_take_can_skip_final_inference() {
        let preview = || Preview {
            audio: vec![1., 2., 3.],
            text: "Approved.".into(),
        };
        assert_eq!(preview().reuse(&[1., 2., 3.]).as_deref(), Some("Approved."));
        assert_eq!(preview().reuse(&[1., 2., 3., 4.]), None);
        assert_eq!(preview().reuse(&[1., 0., 3.]), None);
        assert_eq!(preview().reuse(&[0., 1., 2., 3.]), None);
    }
}
