use crate::audio_feedback::{play_feedback_sound, play_feedback_sound_blocking, SoundType};
use crate::dictation::{finish_dictation, CleanupOutcome, CommandOutcome};
use crate::managers::audio::AudioRecordingManager;
use crate::managers::history::HistoryManager;
use crate::managers::transcription::TranscriptionManager;
use crate::settings::{get_settings, AppSettings};
use crate::shortcut;
use crate::tray::{change_tray_icon, TrayIconState};
use crate::utils::{
    self, show_command_processing_overlay, show_command_recording_overlay, show_empty_overlay,
    show_error_overlay_with_reason, show_locked_recording_overlay, show_processing_overlay,
    show_processing_overlay_for, show_recording_overlay, show_success_overlay_with_preview,
    show_transcribing_overlay,
};
use crate::TranscriptionCoordinator;
use log::error;
use once_cell::sync::Lazy;
use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

/// Drop guard that notifies the [`TranscriptionCoordinator`] when the
/// transcription pipeline finishes — whether it completes normally or panics.
struct FinishGuard(AppHandle);
impl Drop for FinishGuard {
    fn drop(&mut self) {
        if let Some(c) = self.0.try_state::<TranscriptionCoordinator>() {
            c.notify_processing_finished();
        }
    }
}

fn handle_recording_start_failure(app: &AppHandle) {
    change_tray_icon(app, TrayIconState::Idle);
    show_error_overlay_with_reason(app, "recordingFailed");
    play_feedback_sound(app, SoundType::Error);
    utils::hide_recording_overlay_after(app, 1600);
}

pub(crate) struct ProcessedTranscription {
    pub post_processed_text: Option<String>,
    pub post_process_prompt: Option<String>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PasteFailedPayload {
    code: PasteFailureCode,
    copied_to_clipboard: bool,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "snake_case")]
enum PasteFailureCode {
    Copied,
    CopyFailed,
}

// Shortcut Action Trait
pub trait ShortcutAction: Send + Sync {
    fn start(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str, at: Instant);
    fn stop(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str, at: Instant);
    /// A tap turned the recording hands-free; the next press stops it.
    fn lock(&self, _app: &AppHandle) {}
}

// Transcribe Action
struct TranscribeAction {
    /// The "Dictate with AI cleanup" shortcut always cleans up; the main one
    /// follows the "Clean up every dictation" setting.
    always_clean_up: bool,
}

pub(crate) async fn process_transcription_output(
    app: &AppHandle,
    transcription: &str,
    post_process: bool,
) -> ProcessedTranscription {
    let settings = get_settings(app);
    let finished = finish_dictation(&settings, transcription, post_process, None).await;
    ProcessedTranscription {
        post_processed_text: finished.cleaned,
        post_process_prompt: finished.prompt,
    }
}

/// The style shown in the recording indicator while cleanup runs: the tone,
/// or what code and AI-chat targets do instead.
fn target_style_code(target: &crate::app_context::DictationTarget) -> &'static str {
    use crate::app_context::{AppCategory, DictationStyle};
    match (target.category, target.style) {
        (AppCategory::Code, _) => "code",
        (AppCategory::AiChat, _) => "ai_chat",
        (_, DictationStyle::Casual) => "casual",
        (_, DictationStyle::Neutral) => "neutral",
        (_, DictationStyle::Formal) => "formal",
    }
}

type FocusTask = std::thread::JoinHandle<(
    Option<crate::learning::FieldIdentity>,
    Option<crate::text_context::FocusedText>,
)>;

/// A capture owns its settings, destination and cancellation flag. An older
/// result can still land in its own field, but never controls a newer overlay.
struct Take {
    pressed: Instant,
    id: String,
    settings: crate::settings::AppSettings,
    field: Option<crate::learning::FieldIdentity>,
    focus: Option<FocusTask>,
    cancelled: Arc<AtomicBool>,
}

static RECORDING: Mutex<Option<Take>> = Mutex::new(None);
static CURRENT: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);
type DeliveryBarrier = tokio::sync::oneshot::Receiver<()>;
static PREVIOUS: Mutex<Option<DeliveryBarrier>> = Mutex::new(None);

fn reserve_delivery() -> (Option<DeliveryBarrier>, tokio::sync::oneshot::Sender<()>) {
    let (done, wait) = tokio::sync::oneshot::channel();
    let previous = PREVIOUS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .replace(wait);
    (previous, done)
}
// A provider change must never send a recording or the previous field's
// context to a different endpoint while a take is in flight.
fn unchanged_provider(before: &AppSettings, now: &AppSettings) -> bool {
    let id = &before.post_process_provider_id;
    id == &now.post_process_provider_id
        && before.active_post_process_provider().map(|p| &p.base_url)
            == now.active_post_process_provider().map(|p| &p.base_url)
        && before.post_process_models.get(id) == now.post_process_models.get(id)
        && before.post_process_api_keys.get(id) == now.post_process_api_keys.get(id)
        && (!before.post_process_enabled || now.post_process_enabled)
}

fn unchanged_insertion(before: &AppSettings, now: &AppSettings) -> bool {
    before.paste_method == now.paste_method
        && before.clipboard_handling == now.clipboard_handling
        && before.append_trailing_space == now.append_trailing_space
        && before.auto_submit == now.auto_submit
        && before.auto_submit_key == now.auto_submit_key
        && before.external_script_path == now.external_script_path
}

fn begin_take(app: &AppHandle, pressed: Instant) -> anyhow::Result<Take> {
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    crate::review::hide();
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes)
        .map_err(|_| anyhow::anyhow!("Could not reserve a recording name"))?;
    let id = format!("silkscribe-{:032x}.wav", u128::from_be_bytes(bytes));
    let cancelled = Arc::new(AtomicBool::new(false));
    *CURRENT.lock().unwrap_or_else(|e| e.into_inner()) = Some(cancelled.clone());
    let settings = get_settings(app);
    Ok(Take {
        id,
        pressed,
        settings,
        field: None,
        focus: None,
        cancelled,
    })
}
pub(crate) fn cancel_take() {
    if let Some(current) = CURRENT.lock().unwrap_or_else(|e| e.into_inner()).take() {
        current.store(true, Ordering::Release);
    }
    if RECORDING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .is_some()
    {
        report_attempt("cancelled");
    }
}
fn latest(cancelled: &Arc<AtomicBool>) -> bool {
    CURRENT
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|v| Arc::ptr_eq(v, cancelled))
}
fn report_attempt(outcome: &'static str) {
    log::info!(target:"dictation_timing","outcome={outcome} engine=unknown cleanup=none audio_ms=0 stop_ms=0 asr_ms=0 text_ms=0 paste_ms=0 total_ms=0");
}
pub(crate) fn reject_busy(app: &AppHandle) {
    report_attempt("busy");
    show_error_overlay_with_reason(app, "busy");
    play_feedback_sound(app, SoundType::Error);
    utils::hide_recording_overlay_after(app, 1600);
}

/// Individual stage durations, without transcript, target, filename or settings.
/// A successful key dispatch does not prove insertion in the receiving editor.
struct Attempt {
    release: Instant,
    outcome: &'static str,
    engine: String,
    partials: bool,
    cleanup: CleanupOutcome,
    start_ms: u128,
    source: usize,
    retained: usize,
    padded: usize,
    recovered: usize,
    stop_ms: u128,
    queue_ms: u128,
    asr_ms: u128,
    text_ms: u128,
    paste_ms: u128,
}
impl Attempt {
    fn outcome(&mut self, outcome: &'static str) {
        self.outcome = outcome;
    }
}
impl Drop for Attempt {
    fn drop(&mut self) {
        let Self {
            release,
            outcome,
            engine,
            partials,
            cleanup,
            start_ms,
            source,
            retained,
            padded,
            recovered,
            stop_ms,
            queue_ms,
            asr_ms,
            text_ms,
            paste_ms,
        } = self;
        log::info!(target:"dictation_timing",
            "v=2 outcome={outcome} engine={engine} partials={} cleanup={cleanup:?} audio_ms={} retained_ms={} padding_ms={} recovered_ms={} start_ms={start_ms} stop_ms={stop_ms} queue_ms={queue_ms} asr_ms={asr_ms} text_ms={text_ms} paste_ms={paste_ms} total_ms={}",
            if *partials {"on"} else {"off"},*source/16,*retained/16,*padded/16,*recovered/16,release.elapsed().as_millis());
    }
}
fn same_target(
    target: Option<&crate::app_context::FocusedApp>,
    field: Option<&crate::learning::FieldIdentity>,
) -> bool {
    // Other platforms currently have no frontmost-app bridge.
    if cfg!(target_os = "macos") && target.is_none() {
        return false;
    }
    let same_app = target.is_none_or(|at_start| {
        crate::app_context::frontmost_app().is_some_and(|app| app.bundle_id == at_start.bundle_id)
    });
    same_app && field.is_none_or(crate::learning::still_focused)
}

/// The text couldn't be pasted: copy it instead, and say which happened.
fn report_paste_failure(app: &AppHandle, text: &str) {
    let copied_to_clipboard = match app.clipboard().write_text(text) {
        Ok(()) => true,
        Err(copy_error) => {
            error!(
                "Failed to copy transcription fallback to clipboard: {}",
                copy_error
            );
            false
        }
    };
    let code = if copied_to_clipboard {
        PasteFailureCode::Copied
    } else {
        PasteFailureCode::CopyFailed
    };
    let _ = app.emit(
        "transcription-paste-failed",
        PasteFailedPayload {
            code,
            copied_to_clipboard,
        },
    );
    show_error_overlay_with_reason(
        app,
        if copied_to_clipboard {
            "pasteCopied"
        } else {
            "pasteFailed"
        },
    );
    play_feedback_sound(app, SoundType::Error);
    utils::hide_recording_overlay_after(app, 2000);
}

/// Ends a shortcut with an error the overlay explains. `code` is a key suffix
/// under `overlay.detail.*`.
fn offer_review(
    app: &AppHandle,
    settings: &AppSettings,
    text: String,
    samples: Vec<f32>,
    field: Option<&crate::learning::FieldIdentity>,
) {
    crate::overlay::hide_recording_overlay(app);
    change_tray_icon(app, TrayIconState::Idle);
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    crate::review::offer(app, settings, text, samples, field);
    #[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
    {
        let _ = (settings, text, samples, field);
        finish_with_error(app, "captureInterrupted");
    }
}

fn finish_with_error(app: &AppHandle, code: &str) {
    show_error_overlay_with_reason(app, code);
    play_feedback_sound(app, SoundType::Error);
    utils::hide_recording_overlay_after(app, 2500);
    change_tray_icon(app, TrayIconState::Idle);
}

/// Opens the mic for a shortcut, with the start sound and mute timed to the
/// microphone mode, and arms the cancel shortcut. Returns whether recording
/// started; on failure the user has already been told.
fn begin_recording(app: &AppHandle, binding_id: &str) -> bool {
    let rm = app.state::<Arc<AudioRecordingManager>>();

    // Get the microphone mode to determine audio feedback timing
    let settings = get_settings(app);
    let recording_started = rm.try_start_recording(binding_id);
    if !recording_started {
        handle_recording_start_failure(app);
        return false;
    }
    let generation = rm.mute_generation();
    let rm_clone = Arc::clone(&rm);
    let app_clone = app.clone();
    std::thread::spawn(move || {
        if !settings.always_on_microphone {
            std::thread::sleep(Duration::from_millis(100));
        }
        if rm_clone.mute_generation() == generation {
            play_feedback_sound_blocking(&app_clone, SoundType::Start);
            rm_clone.apply_mute_for(generation);
        }
    });
    shortcut::register_cancel_shortcut(app);

    recording_started
}

impl ShortcutAction for TranscribeAction {
    fn lock(&self, app: &AppHandle) {
        show_locked_recording_overlay(app, false);
    }

    fn start(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str, _at: Instant) {
        let Ok(mut take) = begin_take(app, _at) else {
            handle_recording_start_failure(app);
            report_attempt("device_failed");
            return;
        };
        crate::app_context::remember_target_app();
        // Capture AX identity alongside microphone startup. A slow editor
        // must not delay the first sample or redirect a cold start.
        let wants_context = take.settings.post_process_enabled
            && crate::text_context::context_allowed(&take.settings);
        take.focus = Some(std::thread::spawn(move || {
            let field = crate::learning::focused_field();
            let context =
                if wants_context && field.as_ref().is_some_and(crate::learning::still_focused) {
                    crate::text_context::read_focused_text()
                } else {
                    None
                };
            (field, context)
        }));
        app.state::<Arc<TranscriptionManager>>()
            .initiate_model_load();
        if !begin_recording(app, binding_id) {
            report_attempt("device_failed");
            return;
        }
        change_tray_icon(app, TrayIconState::Recording);
        show_recording_overlay(app);
        if !take.settings.custom_words.is_empty() {
            let words = take.settings.custom_words.clone();
            let aliases = take.settings.word_aliases.clone();
            tauri::async_runtime::spawn_blocking(move || {
                crate::audio_toolkit::text::prepare_vocabulary(&words, &aliases)
            });
        }
        if take.cancelled.load(Ordering::Acquire) {
            report_attempt("cancelled");
            return;
        }
        crate::live_preview::start(app, &take.settings);
        *RECORDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(take);
    }

    fn stop(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str, release: Instant) {
        let finish = FinishGuard(app.clone());
        shortcut::unregister_cancel_shortcut(app);
        let (preview, prefix) = crate::live_preview::stop();
        let rm = app.state::<Arc<AudioRecordingManager>>();
        let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());
        let hm = Arc::clone(&app.state::<Arc<HistoryManager>>());
        let target = crate::app_context::take_target_app();
        rm.remove_mute();
        // This is the coordinator thread. Detach the audio here, before
        // accepting another press. Inference and insertion stay asynchronous.
        let captured = rm.stop_take(binding_id);
        let Some(take) = RECORDING.lock().unwrap_or_else(|e| e.into_inner()).take() else {
            return;
        };
        let Take {
            id,
            settings,
            pressed,
            focus,
            field: _,
            cancelled,
        } = take;
        if cancelled.load(Ordering::Acquire) {
            report_attempt("cancelled");
            return;
        }
        let audio = match captured {
            Ok(audio) => audio,
            Err(reason) => {
                // Only the recorder's fixed error messages, never audio,
                // the editor, target application or transcript.
                log::warn!("Voice capture ended without a take: {reason}");
                report_attempt("device_failed");
                finish_with_error(app, "captureInterrupted");
                return;
            }
        };
        let retained = audio
            .retained
            .iter()
            .map(|range| range.len())
            .sum::<usize>();
        let model = app.state::<Arc<crate::managers::model::ModelManager>>();
        let engine = model
            .get_model_info(&settings.selected_model)
            .filter(|m| !m.is_custom)
            .map(|m| m.id)
            .unwrap_or_else(|| "custom".into());
        let mut attempt = Attempt {
            release,
            engine,
            outcome: "failed",
            partials: crate::live_preview::wanted(&settings),
            cleanup: CleanupOutcome::NotRequested,
            source: audio.source_samples,
            retained,
            padded: audio.samples.len().saturating_sub(retained),
            recovered: audio.recovered_samples,
            start_ms: audio
                .first_frame
                .saturating_duration_since(pressed)
                .as_millis(),
            stop_ms: release.elapsed().as_millis(),
            queue_ms: 0,
            asr_ms: 0,
            text_ms: 0,
            paste_ms: 0,
        };
        change_tray_icon(app, TrayIconState::Transcribing);
        show_transcribing_overlay(app);
        play_feedback_sound(app, SoundType::Transcribing);
        let explicit = self.always_clean_up;
        let requested = explicit || (settings.post_process_enabled && settings.ai_cleanup_on_main);
        let (previous, done) = reserve_delivery();
        let ah = app.clone();
        tauri::async_runtime::spawn(async move {
            let gate = (finish, done);
            if cancelled.load(Ordering::Acquire) {
                attempt.outcome("cancelled");
                return;
            }
            let start = Instant::now();
            let noisy = audio.review_before_paste
                || (attempt.recovered > 0 && attempt.recovered * 3 >= attempt.retained);
            let samples = audio.samples;
            let job = tauri::async_runtime::spawn_blocking(move || {
                let mut decoder_settings = settings;
                let original = decoder_settings.selected_model.clone();
                let route = tm.route(&decoder_settings, noisy);
                let mut result = Err(anyhow::anyhow!("Install an English translation engine."));
                let mut hold = false;
                for (index, id) in route.into_iter().enumerate() {
                    decoder_settings.selected_model = id.clone();
                    if decoder_settings.adaptive_models
                        && matches!(
                            decoder_settings.selected_language.as_str(),
                            "hi" | "auto" | ""
                        )
                    {
                        decoder_settings.translate_to_english = true;
                    }
                    hold =
                        decoder_settings.adaptive_models && noisy && id != "parakeet-tdt-0.6b-v3";
                    if index == 0 && id == original && !decoder_settings.adaptive_models {
                        if let Some(text) = preview.as_ref().and_then(|p| p.reuse(&samples)) {
                            result = Ok(text);
                            break;
                        }
                    }
                    result = tm.finish_take(samples.clone(), &decoder_settings, prefix.as_ref());
                    // Silence is conclusive. Never run a model race to find words in noise.
                    if result.is_ok() {
                        break;
                    }
                }
                (result, samples, decoder_settings, hold)
            })
            .await;
            attempt.asr_ms = start.elapsed().as_millis();
            // Only delivery and cleanup wait for an earlier take. Recognition
            // can proceed while the first take is waiting on a text provider.
            let started = Instant::now();
            if let Some(previous) = previous {
                let _ = previous.await;
            }
            attempt.queue_ms = started.elapsed().as_millis();
            if cancelled.load(Ordering::Acquire) {
                attempt.outcome("cancelled");
                return;
            }
            let Ok((result, samples, settings, hold)) = job else {
                if latest(&cancelled) {
                    finish_with_error(&ah, "transcriptionFailed");
                }
                return;
            };
            if settings.adaptive_models && attempt.engine != "custom" {
                attempt.engine = settings.selected_model.clone();
            }
            let (field, focused) = match focus {
                Some(task) => tauri::async_runtime::spawn_blocking(move || task.join().ok())
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or_default(),
                None => (None, None),
            };
            let transcription = match result {
                Ok(t) if !t.trim().is_empty() => t,
                Ok(_) => {
                    attempt.outcome("empty");
                    if latest(&cancelled) {
                        show_empty_overlay(&ah);
                        play_feedback_sound(&ah, SoundType::Cancel);
                        utils::hide_recording_overlay_after(&ah, 1600);
                        change_tray_icon(&ah, TrayIconState::Idle);
                    }
                    return;
                }
                Err(_) => {
                    attempt.outcome("asr_failed");
                    if !audio.review_before_paste
                        && !hold
                        && !samples.is_empty()
                        && hm
                            .save_transcription(
                                id,
                                samples,
                                String::new(),
                                requested,
                                None,
                                None,
                                target,
                            )
                            .await
                            .is_err()
                    {
                        error!("Could not save the failed recording for retry");
                    }
                    if latest(&cancelled) {
                        finish_with_error(&ah, "transcriptionFailed");
                    }
                    return;
                }
            };
            if hold
                || audio.review_before_paste
                || crate::audio_toolkit::audio::quiet::sparse_recovery(
                    &transcription,
                    attempt.source,
                    &samples[..attempt.retained.min(samples.len())],
                    attempt.recovered,
                )
            {
                attempt.outcome("background_review");
                if latest(&cancelled) {
                    offer_review(&ah, &settings, transcription, samples, field.as_ref());
                }
                return;
            }
            // Re-evaluate consent at the point of use. A setting that has
            // since been disabled cannot authorize sharing nearby text.
            let current = get_settings(&ah);
            let style = target
                .clone()
                .filter(|_| settings.per_app_styles && current.per_app_styles)
                .map(|app| crate::app_context::resolve_target(app, &settings));
            let nearby = focused
                .as_ref()
                .filter(|_| crate::text_context::context_allowed(&current))
                .and_then(|text| text.cleanup_context());
            let guidance = [
                style
                    .as_ref()
                    .and_then(|s| s.instruction())
                    .map(str::to_string),
                nearby.clone(),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n\n");
            let post_process = requested
                && unchanged_provider(&settings, &current)
                && (explicit || (current.post_process_enabled && current.ai_cleanup_on_main));
            if post_process && latest(&cancelled) {
                match &style {
                    Some(s) => show_processing_overlay_for(
                        &ah,
                        &s.app.name,
                        target_style_code(s),
                        nearby.is_some(),
                    ),
                    None => show_processing_overlay(&ah),
                }
            }
            let started = Instant::now();
            let finished = crate::dictation::finish_interactive(
                &settings,
                &transcription,
                post_process,
                explicit,
                (!guidance.is_empty()).then_some(guidance.as_str()),
            )
            .await;
            attempt.text_ms = started.elapsed().as_millis();
            if cancelled.load(Ordering::Acquire) {
                attempt.outcome("cancelled");
                return;
            }
            let skipped = (requested && !post_process) || finished.cleanup.missed();
            attempt.cleanup = finished.cleanup;
            let text = finished.delivered;
            if text.trim().is_empty() {
                attempt.outcome("empty");
                if latest(&cancelled) {
                    finish_with_error(&ah, "transcriptionFailed");
                }
                return;
            }
            let history_id = id.clone();
            let history_target = target.clone();
            tauri::async_runtime::spawn(async move {
                if hm
                    .save_transcription(
                        history_id,
                        samples,
                        transcription,
                        post_process,
                        finished.cleaned,
                        finished.prompt,
                        history_target,
                    )
                    .await
                    .is_err()
                {
                    error!("Could not save transcription history");
                }
            });
            let started = Instant::now();
            let released = crate::input::wait_for_modifiers_released_async(
                crate::input::MODIFIER_RELEASE_WAIT,
            )
            .await;
            let app = ah.clone();
            let fallback_flag = cancelled.clone();
            if ah
                .run_on_main_thread(move || {
                    // Hold the complete timing record until the dispatch ends.
                    let mut timing = attempt;
                    if cancelled.load(Ordering::Acquire) {
                        timing.outcome = "cancelled";
                        return;
                    }
                    let visible = latest(&cancelled);
                    let clipboard_only =
                        settings.paste_method == crate::settings::PasteMethod::None;
                    let unverified_submit =
                        cfg!(target_os = "macos") && settings.auto_submit && field.is_none();
                    if !unchanged_insertion(&settings, &get_settings(&app))
                        || (!clipboard_only
                            && (!released
                                || unverified_submit
                                || !same_target(target.as_ref(), field.as_ref())))
                    {
                        timing.outcome = "target_changed";
                        if visible {
                            finish_with_error(&app, "targetChanged");
                        }
                        return;
                    }
                    let watch = if visible
                        && !clipboard_only
                        && timing.cleanup != CleanupOutcome::Snippet
                    {
                        crate::learning::before_paste(&app, &text, target.as_ref())
                    } else {
                        None
                    };
                    let delivery_app = app.clone();
                    let delivery_text = text.clone();
                    #[cfg(target_os = "macos")]
                    let before = settings.clone();
                    #[cfg(target_os = "macos")]
                    let check_flag = cancelled.clone();
                    let deliver = move |result: Result<(), String>| {
                        let mut timing = timing;
                        let _gate = gate;
                        let visible = latest(&cancelled);
                        match result {
                            Ok(()) => {
                                timing.outcome = if clipboard_only
                                    && settings.clipboard_handling
                                        == crate::settings::ClipboardHandling::CopyToClipboard
                                {
                                    "clipboard"
                                } else if clipboard_only {
                                    "history_only"
                                } else {
                                    "dispatched"
                                };
                                if visible {
                                    crate::learning::after_paste(app.clone(), watch, id);
                                    show_success_overlay_with_preview(
                                        &app,
                                        &text,
                                        skipped.then_some("cleanupSkipped"),
                                    );
                                    play_feedback_sound(&app, SoundType::Done);
                                }
                            }
                            Err(error) if error == "target_changed" => {
                                timing.outcome = "target_changed";
                                if visible {
                                    finish_with_error(&app, "targetChanged");
                                }
                            }
                            Err(_) => {
                                timing.outcome = "paste_failed";
                                if visible {
                                    report_paste_failure(&app, &text);
                                }
                            }
                        }
                        timing.paste_ms = started.elapsed().as_millis();
                        if visible {
                            change_tray_icon(&app, TrayIconState::Idle);
                        }
                    };
                    #[cfg(target_os = "macos")]
                    if before.paste_method == crate::settings::PasteMethod::CtrlV
                        && before.clipboard_handling
                            == crate::settings::ClipboardHandling::DontModify
                    {
                        let verify_app = delivery_app.clone();
                        let snapshot = before.clone();
                        return crate::clipboard::stage_dictation(
                            &delivery_app,
                            &delivery_text,
                            &before,
                            move || {
                                !check_flag.load(Ordering::Acquire)
                                    && unchanged_insertion(&snapshot, &get_settings(&verify_app))
                                    && same_target(target.as_ref(), field.as_ref())
                            },
                            deliver,
                        );
                    }
                    deliver(utils::paste(delivery_text, delivery_app));
                })
                .is_err()
                && latest(&fallback_flag)
            {
                finish_with_error(&ah, "pasteFailed");
            }
        });
    }
}

// Command Action

/// Command mode: select text, hold the shortcut and say how to change it, or
/// with nothing selected, say what to write. The AI cleanup provider does the
/// work. Commands aren't saved to history: they're edits, not dictations.
struct CommandAction;

/// The text a command works on, found after the instruction is transcribed
/// (by then the shortcut's keys are up, so a simulated copy isn't garbled).
/// `Ok(None)` writes at the cursor. `Err` is an overlay detail code.
fn command_selection(
    app: &AppHandle,
    at_start: Option<crate::text_context::FocusedText>,
) -> Result<Option<String>, &'static str> {
    // Read again: the first read may only have woken an Electron app's text.
    let readings: Vec<_> = [at_start, crate::text_context::read_for_command()]
        .into_iter()
        .flatten()
        .collect();
    if readings.iter().any(|text| text.secure) {
        return Err("commandPassword");
    }
    if let Some(text) = readings.iter().find(|text| !text.selected.is_empty()) {
        if text.selection_truncated {
            return Err("commandTooLong");
        }
        return Ok(Some(text.selected.clone()));
    }
    // A text field said nothing is selected: trust it rather than copy, which
    // could pick up something else (a file in Finder, a whole line in an editor).
    if readings.iter().any(|text| text.is_text_input()) {
        return Ok(None);
    }
    #[cfg(target_os = "macos")]
    {
        use crate::clipboard::CopiedSelection;
        match crate::clipboard::copy_selection(app) {
            Ok(CopiedSelection::Text(text))
                if text.chars().count() > crate::text_context::SELECTION_LIMIT as usize =>
            {
                Err("commandTooLong")
            }
            Ok(CopiedSelection::Text(text)) => Ok(Some(text)),
            Ok(CopiedSelection::Nothing) => Ok(None),
            Ok(CopiedSelection::NotText) => Err("commandNotText"),
            Err(e) if e == crate::clipboard::KEYS_STILL_HELD => Err("commandKeysHeld"),
            Err(e) => {
                error!("Command couldn't copy the selection: {}", e);
                Err("commandFailed")
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Ok(None)
    }
}

impl ShortcutAction for CommandAction {
    fn lock(&self, app: &AppHandle) {
        show_locked_recording_overlay(app, true);
    }

    fn start(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str, _at: Instant) {
        // Without a provider there's nothing to run the command, so don't
        // make the person talk first to find out.
        if !crate::dictation::commands_ready(&get_settings(app)) {
            show_error_overlay_with_reason(app, "commandNeedsSetup");
            play_feedback_sound(app, SoundType::Error);
            utils::hide_recording_overlay_after(app, 2500);
            return;
        }
        let Ok(mut take) = begin_take(app, _at) else {
            handle_recording_start_failure(app);
            return;
        };
        crate::app_context::remember_target_app();
        // Capture AX identity alongside microphone startup. A slow editor
        // must not delay the first sample or redirect a cold start.
        let focus = std::thread::spawn(crate::learning::focused_field);
        app.state::<Arc<TranscriptionManager>>()
            .initiate_model_load();
        change_tray_icon(app, TrayIconState::Recording);
        show_command_recording_overlay(app);
        let recording_started = begin_recording(app, binding_id);
        if recording_started {
            take.field = focus.join().ok().flatten();
            *RECORDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(take);
        }
        // Read the selection while it's surely still there.
        crate::text_context::remember_focused_text(if recording_started {
            crate::text_context::read_for_command()
        } else {
            None
        });
    }

    fn stop(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str, _at: Instant) {
        shortcut::unregister_cancel_shortcut(app);

        let ah = app.clone();
        let rm = Arc::clone(&app.state::<Arc<AudioRecordingManager>>());
        let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());

        change_tray_icon(app, TrayIconState::Transcribing);
        show_transcribing_overlay(app);
        rm.remove_mute();
        play_feedback_sound(app, SoundType::Transcribing);

        let target_app = crate::app_context::take_target_app();
        let at_start = crate::text_context::take_focused_text();
        let binding_id = binding_id.to_string();

        let finish_guard = FinishGuard(ah.clone());
        let Some(Take {
            settings,
            field,
            cancelled,
            ..
        }) = RECORDING.lock().unwrap_or_else(|e| e.into_inner()).take()
        else {
            let _ = rm.stop_take(&binding_id);
            return;
        };
        tauri::async_runtime::spawn(async move {
            let Ok(audio) = rm.stop_take(&binding_id) else {
                finish_with_error(&ah, "captureInterrupted");
                return;
            };
            if cancelled.load(Ordering::Acquire) {
                return;
            }
            let kept = audio.retained.iter().map(|r| r.len()).sum::<usize>();
            let mut settings = settings;
            let noisy = audio.review_before_paste
                || (audio.recovered_samples > 0 && audio.recovered_samples * 3 >= kept);
            let Some(id) = tm.route(&settings, noisy).into_iter().next() else {
                finish_with_error(&ah, "transcriptionFailed");
                return;
            };
            settings.selected_model = id;
            let instruction = match tm.transcribe_take(audio.samples.clone(), &settings) {
                Ok(text) => text.trim().to_string(),
                Err(_) => {
                    finish_with_error(&ah, "transcriptionFailed");
                    return;
                }
            };
            if cancelled.load(Ordering::Acquire) {
                return;
            }
            if !instruction.is_empty()
                && (audio.review_before_paste
                    || (noisy
                        && settings.adaptive_models
                        && settings.selected_model != "parakeet-tdt-0.6b-v3")
                    || crate::audio_toolkit::audio::quiet::sparse_recovery(
                        &instruction,
                        audio.source_samples,
                        &audio.samples[..kept.min(audio.samples.len())],
                        audio.recovered_samples,
                    ))
            {
                // Never execute an uncertain instruction, even after a manual retry.
                offer_review(&ah, &settings, instruction, audio.samples, None);
                return;
            }
            if instruction.is_empty() {
                show_empty_overlay(&ah);
                play_feedback_sound(&ah, SoundType::Cancel);
                utils::hide_recording_overlay_after(&ah, 1600);
                change_tray_icon(&ah, TrayIconState::Idle);
                return;
            }

            if !same_target(target_app.as_ref(), field.as_ref()) {
                finish_with_error(&ah, "targetChanged");
                return;
            }
            let current = get_settings(&ah);
            if !unchanged_provider(&settings, &current) {
                finish_with_error(&ah, "commandNeedsSetup");
                return;
            }
            // Nearby text helps only when writing at the cursor, and only
            // where the person allowed it.
            let nearby = at_start
                .as_ref()
                .filter(|_| {
                    crate::text_context::context_allowed(&settings)
                        && crate::text_context::context_allowed(&current)
                })
                .and_then(|text| text.cleanup_context());
            let app_for_selection = ah.clone();
            let selection = match tauri::async_runtime::spawn_blocking(move || {
                command_selection(&app_for_selection, at_start)
            })
            .await
            {
                Ok(Ok(selection)) => selection,
                Ok(Err(code)) => {
                    finish_with_error(&ah, code);
                    return;
                }
                Err(e) => {
                    error!("Command selection task failed: {}", e);
                    finish_with_error(&ah, "commandFailed");
                    return;
                }
            };

            if cancelled.load(Ordering::Acquire) {
                return;
            }
            if !same_target(target_app.as_ref(), field.as_ref()) {
                finish_with_error(&ah, "targetChanged");
                return;
            }
            show_command_processing_overlay(&ah, &instruction, selection.is_some());
            let style = target_app
                .clone()
                .filter(|_| settings.per_app_styles)
                .map(|app| crate::app_context::resolve_target(app, &settings))
                .and_then(|target| target.instruction().map(str::to_string));
            let guidance = [style, nearby.filter(|_| selection.is_none())]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join("\n\n");
            let outcome = crate::dictation::run_command(
                &settings,
                &instruction,
                selection.as_deref(),
                (!guidance.is_empty()).then_some(guidance.as_str()),
            )
            .await;
            log::info!(
                "Command ({}) finished: {}",
                if selection.is_some() { "edit" } else { "write" },
                match &outcome {
                    CommandOutcome::Done(_) => "done",
                    CommandOutcome::NotConfigured => "not configured",
                    CommandOutcome::Failed => "failed",
                    CommandOutcome::TimedOut => "timed out",
                    CommandOutcome::TooLong => "too long",
                }
            );
            if cancelled.load(Ordering::Acquire) {
                return;
            }
            let text = match outcome {
                CommandOutcome::Done(text) => text,
                CommandOutcome::NotConfigured => {
                    finish_with_error(&ah, "commandNeedsSetup");
                    return;
                }
                CommandOutcome::Failed => {
                    finish_with_error(&ah, "commandFailed");
                    return;
                }
                CommandOutcome::TimedOut => {
                    finish_with_error(&ah, "commandTimedOut");
                    return;
                }
                CommandOutcome::TooLong => {
                    finish_with_error(&ah, "commandTooLong");
                    return;
                }
            };

            // Replacing the selection with a modifier held would type
            // something else, so this one waits and gives up.
            if !crate::input::wait_for_modifiers_released_async(crate::input::MODIFIER_RELEASE_WAIT)
                .await
            {
                finish_with_error(&ah, "commandKeysHeld");
                return;
            }
            let ah_clone = ah.clone();
            ah.run_on_main_thread(move || {
                let _finish_guard = finish_guard;
                if cancelled.load(Ordering::Acquire) {
                    return;
                }
                if !unchanged_insertion(&settings, &get_settings(&ah_clone))
                    || !same_target(target_app.as_ref(), field.as_ref())
                {
                    finish_with_error(&ah_clone, "targetChanged");
                    return;
                }
                match utils::paste_replacement(text.clone(), ah_clone.clone()) {
                    Ok(()) => {
                        show_success_overlay_with_preview(&ah_clone, &text, None);
                        play_feedback_sound(&ah_clone, SoundType::Done);
                    }
                    Err(e) => {
                        error!("Failed to paste command result: {}", e);
                        report_paste_failure(&ah_clone, &text);
                    }
                }
                change_tray_icon(&ah_clone, TrayIconState::Idle);
            })
            .unwrap_or_else(|e| {
                error!("Failed to run paste on main thread: {:?}", e);
                finish_with_error(&ah, "pasteFailed");
            });
        });
    }
}

// Cancel Action
struct CancelAction;

impl ShortcutAction for CancelAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str, _at: Instant) {
        utils::cancel_current_operation(app);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str, _at: Instant) {
        // Nothing to do on stop for cancel
    }
}

// Test Action
struct TestAction;

impl ShortcutAction for TestAction {
    fn start(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str, _at: Instant) {
        log::info!(
            "Shortcut ID '{}': Started - {} (App: {})", // Changed "Pressed" to "Started" for consistency
            binding_id,
            shortcut_str,
            app.package_info().name
        );
    }

    fn stop(&self, app: &AppHandle, binding_id: &str, shortcut_str: &str, _at: Instant) {
        log::info!(
            "Shortcut ID '{}': Stopped - {} (App: {})", // Changed "Released" to "Stopped" for consistency
            binding_id,
            shortcut_str,
            app.package_info().name
        );
    }
}

// Static Action Map
pub static ACTION_MAP: Lazy<HashMap<String, Arc<dyn ShortcutAction>>> = Lazy::new(|| {
    let mut map = HashMap::new();
    map.insert(
        "transcribe".to_string(),
        Arc::new(TranscribeAction {
            always_clean_up: false,
        }) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "transcribe_with_post_process".to_string(),
        Arc::new(TranscribeAction {
            always_clean_up: true,
        }) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "command".to_string(),
        Arc::new(CommandAction) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "cancel".to_string(),
        Arc::new(CancelAction) as Arc<dyn ShortcutAction>,
    );
    map.insert(
        "test".to_string(),
        Arc::new(TestAction) as Arc<dyn ShortcutAction>,
    );
    map
});

#[cfg(test)]
mod take_tests {
    use super::*;

    #[test]
    fn even_an_aborted_delivery_releases_the_waiting_take_in_order() {
        let (_, first) = reserve_delivery();
        let (previous, second) = reserve_delivery();
        let mut waiting = previous.unwrap();
        use tokio::sync::oneshot::error::TryRecvError;
        assert_eq!(waiting.try_recv(), Err(TryRecvError::Empty));
        drop(first);
        assert_eq!(waiting.try_recv(), Err(TryRecvError::Closed));
        let (previous, _third) = reserve_delivery();
        let mut waiting = previous.unwrap();
        assert_eq!(waiting.try_recv(), Err(TryRecvError::Empty));
        second.send(()).unwrap();
        assert_eq!(waiting.try_recv(), Ok(()));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn never_insert_into_an_unidentified_mac_application() {
        assert!(!same_target(None, None));
    }

    #[test]
    fn a_new_provider_or_auto_submit_cannot_receive_an_earlier_take() {
        let before = crate::settings::get_default_settings();
        let mut now = before.clone();
        assert!(unchanged_provider(&before, &now));
        assert!(unchanged_insertion(&before, &now));
        now.post_process_provider_id.push_str("-different");
        now.auto_submit = !before.auto_submit;
        assert!(!unchanged_provider(&before, &now));
        assert!(!unchanged_insertion(&before, &now));
    }
}
