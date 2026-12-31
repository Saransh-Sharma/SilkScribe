use crate::actions::ACTION_MAP;
use crate::managers::audio::AudioRecordingManager;
use log::{debug, error, warn};
use std::sync::mpsc::{self, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const DEBOUNCE: Duration = Duration::from_millis(30);

/// In hold mode, letting go sooner than this was a tap: recording carries on
/// hands-free until the next press, instead of stopping almost at once.
const TAP_TO_LOCK: Duration = Duration::from_millis(300);

/// Commands processed sequentially by the coordinator thread.
enum Command {
    Input {
        binding_id: String,
        hotkey_string: String,
        is_pressed: bool,
        push_to_talk: bool,
        tap_to_lock: bool,
        /// When the key event happened, not when it's handled: a slow start
        /// mustn't turn a tap into a hold.
        at: Instant,
    },
    Cancel {
        recording_was_active: bool,
    },
    ProcessingFinished,
}

/// Pipeline lifecycle, owned exclusively by the coordinator thread.
enum Stage {
    Idle,
    Recording {
        binding_id: String,
        pressed_at: Instant,
        /// Hands-free after a tap: the next press stops it.
        locked: bool,
    },
    Processing,
}

impl Stage {
    fn is_recording(&self, binding: &str) -> bool {
        matches!(self, Stage::Recording { binding_id, .. } if binding_id == binding)
    }
}

/// What letting go of a hold-mode shortcut does to its recording.
#[derive(Debug, PartialEq, Eq)]
enum Release {
    Stop,
    Lock,
    /// Already hands-free: the release of the press that locked it, or of the
    /// press that stops it.
    Ignore,
}

fn on_release(locked: bool, tap_to_lock: bool, held: Duration) -> Release {
    if locked {
        Release::Ignore
    } else if tap_to_lock && held < TAP_TO_LOCK {
        Release::Lock
    } else {
        Release::Stop
    }
}

/// Only a single previous delivery may overlap a new recording. Commands
/// replace a selection, so they must remain exclusive.
fn has_capacity(pending: usize, binding: &str) -> bool {
    pending == 0 || (pending == 1 && binding != "command")
}

/// Serialises all transcription lifecycle events through a single thread
/// to eliminate race conditions between keyboard shortcuts, signals, and
/// the async transcribe-paste pipeline.
pub struct TranscriptionCoordinator {
    tx: Sender<Command>,
}

/// Bindings that record speech. They share microphone ownership.
pub fn is_transcribe_binding(id: &str) -> bool {
    matches!(
        id,
        "transcribe" | "transcribe_with_post_process" | "command"
    )
}

impl TranscriptionCoordinator {
    pub fn new(app: AppHandle) -> Self {
        let (tx, rx) = mpsc::channel();

        thread::spawn(move || {
            let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                let mut stage = Stage::Idle;
                let mut last_press: Option<Instant> = None;
                let mut pending = 0usize;

                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        Command::Input {
                            binding_id,
                            hotkey_string,
                            is_pressed,
                            push_to_talk,
                            tap_to_lock,
                            at,
                        } => {
                            // Debounce rapid-fire press events (key repeat / double-tap).
                            // Releases always pass through for push-to-talk.
                            if is_pressed {
                                let now = Instant::now();
                                if last_press.is_some_and(|t| now.duration_since(t) < DEBOUNCE) {
                                    debug!("Debounced press for '{binding_id}'");
                                    continue;
                                }
                                last_press = Some(now);
                            }

                            if is_pressed && matches!(stage, Stage::Idle) {
                                if !has_capacity(pending, &binding_id) {
                                    crate::actions::reject_busy(&app);
                                    continue;
                                }
                                start(&app, &mut stage, &binding_id, &hotkey_string, at);
                                continue;
                            }
                            if is_pressed && matches!(stage, Stage::Processing) {
                                crate::actions::reject_busy(&app);
                                continue;
                            }
                            if !stage.is_recording(&binding_id) {
                                continue;
                            }
                            let Stage::Recording {
                                pressed_at, locked, ..
                            } = &mut stage
                            else {
                                continue;
                            };
                            let release = if !push_to_talk || *locked {
                                if is_pressed {
                                    Release::Stop
                                } else {
                                    Release::Ignore
                                }
                            } else if !is_pressed {
                                on_release(
                                    false,
                                    tap_to_lock,
                                    at.saturating_duration_since(*pressed_at),
                                )
                            } else {
                                Release::Ignore
                            };
                            match release {
                                Release::Lock => {
                                    *locked = true;
                                    lock(&app, &binding_id);
                                }
                                Release::Stop => {
                                    pending += 1;
                                    stop(&app, &mut stage, &binding_id, &hotkey_string, at);
                                }
                                Release::Ignore => {}
                            }
                        }
                        Command::Cancel {
                            recording_was_active,
                        } => {
                            if matches!(stage, Stage::Recording { .. })
                                && (recording_was_active
                                    || !app.state::<Arc<AudioRecordingManager>>().is_recording())
                            {
                                stage = Stage::Idle;
                            }
                        }
                        Command::ProcessingFinished => {
                            pending = pending.saturating_sub(1);
                            // Never clear a second, already active recording.
                            if matches!(stage, Stage::Processing) {
                                stage = Stage::Idle;
                            }
                        }
                    }
                }
                debug!("Transcription coordinator exited");
            }));
            if let Err(e) = result {
                error!("Transcription coordinator panicked: {e:?}");
            }
        });

        Self { tx }
    }

    /// Send a keyboard/signal input event for a transcribe binding.
    /// For signal-based toggles, use `is_pressed: true` and `push_to_talk: false`.
    /// `tap_to_lock` applies in push-to-talk mode: a quick tap keeps
    /// recording hands-free.
    pub fn send_input(
        &self,
        binding_id: &str,
        hotkey_string: &str,
        is_pressed: bool,
        push_to_talk: bool,
        tap_to_lock: bool,
    ) {
        if self
            .tx
            .send(Command::Input {
                binding_id: binding_id.to_string(),
                hotkey_string: hotkey_string.to_string(),
                is_pressed,
                push_to_talk,
                tap_to_lock,
                at: Instant::now(),
            })
            .is_err()
        {
            warn!("Transcription coordinator channel closed");
        }
    }

    pub fn notify_cancel(&self, recording_was_active: bool) {
        if self
            .tx
            .send(Command::Cancel {
                recording_was_active,
            })
            .is_err()
        {
            warn!("Transcription coordinator channel closed");
        }
    }

    pub fn notify_processing_finished(&self) {
        if self.tx.send(Command::ProcessingFinished).is_err() {
            warn!("Transcription coordinator channel closed");
        }
    }
}

/// Dictation never waits on meeting capture: the two run side by side, and the
/// meeting's mic track is gated while dictation records (see `AudioRecordingManager`).
fn start(
    app: &AppHandle,
    stage: &mut Stage,
    binding_id: &str,
    hotkey_string: &str,
    pressed_at: Instant,
) {
    let Some(action) = ACTION_MAP.get(binding_id) else {
        warn!("No action in ACTION_MAP for '{binding_id}'");
        return;
    };
    crate::learning::cancel_external();
    action.start(app, binding_id, hotkey_string, pressed_at);
    if app
        .try_state::<Arc<AudioRecordingManager>>()
        .is_some_and(|a| a.is_recording())
    {
        *stage = Stage::Recording {
            binding_id: binding_id.to_string(),
            pressed_at,
            locked: false,
        };
    } else {
        debug!("Start for '{binding_id}' did not begin recording; staying idle");
    }
}

/// A tap locked the recording on: let the action say so.
fn lock(app: &AppHandle, binding_id: &str) {
    debug!("Recording for '{binding_id}' is now hands-free");
    if let Some(action) = ACTION_MAP.get(binding_id) {
        action.lock(app);
    }
}

fn stop(app: &AppHandle, stage: &mut Stage, binding_id: &str, hotkey_string: &str, at: Instant) {
    let Some(action) = ACTION_MAP.get(binding_id) else {
        warn!("No action in ACTION_MAP for '{binding_id}'");
        return;
    };
    action.stop(app, binding_id, hotkey_string, at);
    *stage = if binding_id == "command" {
        Stage::Processing
    } else {
        Stage::Idle
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_dictation_can_record_before_first_delivery() {
        assert!(has_capacity(0, "command"));
        assert!(has_capacity(1, "transcribe"));
        assert!(has_capacity(1, "transcribe_with_post_process"));
        assert!(!has_capacity(1, "command"));
        assert!(!has_capacity(2, "transcribe"));
    }

    #[test]
    fn a_tap_locks_and_a_hold_stops() {
        let tap = Duration::from_millis(120);
        let hold = Duration::from_millis(900);
        assert_eq!(on_release(false, true, tap), Release::Lock);
        assert_eq!(on_release(false, true, hold), Release::Stop);
        // With tap-to-lock off, every release stops.
        assert_eq!(on_release(false, false, tap), Release::Stop);
        // Once hands-free, releases don't stop it; the next press does.
        assert_eq!(on_release(true, true, hold), Release::Ignore);
    }
}
