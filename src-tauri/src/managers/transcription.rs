mod adaptive;
pub(crate) mod passage;
#[cfg(target_os = "macos")]
pub(crate) mod whisper_worker;
use crate::audio_toolkit::{filter_transcription_output, text::apply_spellings};
use crate::managers::audio::AudioRecordingManager;
use crate::managers::model::{EngineType, ModelManager};
use crate::settings::{
    get_settings, ModelUnloadTimeout, OrtAcceleratorSetting, WhisperAcceleratorSetting,
};
use anyhow::Result;
use log::{debug, error, info, warn};
use serde::Serialize;
use specta::Type;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Manager};
#[cfg(not(target_os = "macos"))]
use transcribe_rs::whisper_cpp::WhisperEngine;
use transcribe_rs::{
    onnx::{
        canary::CanaryModel,
        cohere::CohereModel,
        gigaam::GigaAMModel,
        moonshine::{MoonshineModel, MoonshineVariant, StreamingModel},
        parakeet::ParakeetModel,
        sense_voice::{SenseVoiceModel, SenseVoiceParams},
        Quantization,
    },
    whisper_cpp::WhisperInferenceParams,
    SpeechModel, TranscribeOptions,
};
#[cfg(target_os = "macos")]
use whisper_worker::Worker as WhisperEngine;

#[derive(Clone, Debug, Serialize)]
pub struct ModelStateEvent {
    pub event_type: String,
    pub model_id: Option<String>,
    pub model_name: Option<String>,
    pub error: Option<String>,
}

enum LoadedEngine {
    Whisper(WhisperEngine),
    Parakeet(ParakeetModel),
    Moonshine(MoonshineModel),
    MoonshineStreaming(StreamingModel),
    SenseVoice(SenseVoiceModel),
    GigaAM(GigaAMModel),
    Canary(CanaryModel),
    Cohere(CohereModel),
}

/// RAII guard that clears the `is_loading` flag and notifies waiters on drop.
/// Ensures the loading flag is always reset, even on early returns or panics.
pub struct LoadingGuard {
    is_loading: Arc<Mutex<bool>>,
    loading_condvar: Arc<Condvar>,
}

impl Drop for LoadingGuard {
    fn drop(&mut self) {
        let mut is_loading = self.is_loading.lock().unwrap();
        *is_loading = false;
        self.loading_condvar.notify_all();
    }
}

struct DictationPriority(Option<Arc<AtomicUsize>>);
impl Drop for DictationPriority {
    fn drop(&mut self) {
        if let Some(waiters) = &self.0 {
            waiters.fetch_sub(1, Ordering::SeqCst);
        }
    }
}

#[derive(Clone)]
pub struct TranscriptionManager {
    engine: Arc<Mutex<Option<LoadedEngine>>>,
    pool: Arc<Mutex<adaptive::Pool>>,
    ram: u64,
    inference_lock: Arc<Mutex<()>>,
    dictation_waiters: Arc<AtomicUsize>,
    /// Serialises out-of-process background jobs (meeting ASR, speakers, notes).
    background_lock: Arc<Mutex<()>>,
    /// Set while a memory-heavy background job has the engine unloaded, so
    /// background transcription waits instead of loading it back.
    engine_evicted: Arc<AtomicBool>,
    model_manager: Arc<ModelManager>,
    app_handle: AppHandle,
    current_model_id: Arc<Mutex<Option<String>>>,
    #[cfg(target_os = "macos")]
    memory_probe: Arc<Mutex<Option<super::model_budget::Probe>>>,
    last_activity: Arc<AtomicU64>,
    shutdown_signal: Arc<AtomicBool>,
    watcher_handle: Arc<Mutex<Option<thread::JoinHandle<()>>>>,
    is_loading: Arc<Mutex<bool>>,
    loading_condvar: Arc<Condvar>,
}

impl TranscriptionManager {
    pub fn new(app_handle: &AppHandle, model_manager: Arc<ModelManager>) -> Result<Self> {
        let manager = Self {
            engine: Arc::new(Mutex::new(None)),
            pool: Default::default(),
            ram: {
                let mut system = sysinfo::System::new();
                system.refresh_memory_specifics(sysinfo::MemoryRefreshKind::nothing().with_ram());
                system.total_memory()
            },
            inference_lock: Arc::new(Mutex::new(())),
            dictation_waiters: Arc::new(AtomicUsize::new(0)),
            background_lock: Arc::new(Mutex::new(())),
            engine_evicted: Arc::new(AtomicBool::new(false)),
            model_manager,
            app_handle: app_handle.clone(),
            current_model_id: Arc::new(Mutex::new(None)),
            #[cfg(target_os = "macos")]
            memory_probe: Arc::new(Mutex::new(None)),
            last_activity: Arc::new(AtomicU64::new(Self::now_ms())),
            shutdown_signal: Arc::new(AtomicBool::new(false)),
            watcher_handle: Arc::new(Mutex::new(None)),
            is_loading: Arc::new(Mutex::new(false)),
            loading_condvar: Arc::new(Condvar::new()),
        };

        // Start the idle watcher
        {
            let app_handle_cloned = app_handle.clone();
            let manager_cloned = manager.clone();
            let shutdown_signal = manager.shutdown_signal.clone();
            let handle = thread::spawn(move || {
                debug!("Idle watcher thread started");
                while !shutdown_signal.load(Ordering::Relaxed) {
                    thread::park_timeout(Duration::from_secs(10));

                    // Check shutdown signal again after sleep
                    if shutdown_signal.load(Ordering::Relaxed) {
                        break;
                    }

                    let settings = get_settings(&app_handle_cloned);
                    let timeout = settings.model_unload_timeout;

                    // Skip Immediately — that variant is handled by
                    // maybe_unload_immediately() after each transcription.
                    // Treating it as 0s here would unload the model mid-recording.
                    if timeout == ModelUnloadTimeout::Immediately {
                        continue;
                    }

                    // While dictating or in a meeting (which transcribes live),
                    // keep the idle timer fresh so the model stays loaded.
                    let is_recording = app_handle_cloned
                        .try_state::<Arc<AudioRecordingManager>>()
                        .is_some_and(|a| a.is_recording());
                    if is_recording || manager_cloned.meeting_active() {
                        manager_cloned.touch_activity();
                        continue;
                    }

                    #[cfg(target_os = "macos")]
                    if settings.adaptive_models {
                        manager_cloned.expire_idle();
                        continue;
                    }
                    if let Some(limit_seconds) = timeout.to_seconds() {
                        let last = manager_cloned.last_activity.load(Ordering::Relaxed);
                        let now_ms = TranscriptionManager::now_ms();
                        let idle_ms = now_ms.saturating_sub(last);
                        let limit_ms = limit_seconds * 1000;

                        if idle_ms > limit_ms {
                            // idle -> unload
                            if manager_cloned.is_model_loaded() {
                                let unload_start = std::time::Instant::now();
                                info!(
                                    "Model idle for {}s (limit: {}s), unloading",
                                    idle_ms / 1000,
                                    limit_seconds
                                );
                                match manager_cloned.unload_model() {
                                    Ok(()) => {
                                        let unload_duration = unload_start.elapsed();
                                        info!(
                                            "Model unloaded due to inactivity (took {}ms)",
                                            unload_duration.as_millis()
                                        );
                                    }
                                    Err(e) => {
                                        error!("Failed to unload idle model: {}", e);
                                    }
                                }
                            }
                        }
                    }
                }
                debug!("Idle watcher thread shutting down gracefully");
            });
            *manager.watcher_handle.lock().unwrap() = Some(handle);
        }

        Ok(manager)
    }

    /// Lock the engine mutex, recovering from poison if a previous transcription panicked.
    fn lock_engine(&self) -> MutexGuard<'_, Option<LoadedEngine>> {
        self.engine.lock().unwrap_or_else(|poisoned| {
            warn!("Engine mutex was poisoned by a previous panic, recovering");
            poisoned.into_inner()
        })
    }

    pub fn is_model_loaded(&self) -> bool {
        let engine = self.lock_engine();
        engine.is_some()
    }

    /// Atomically check whether a model load is in progress and, if not, mark
    /// one as starting. Returns a [`LoadingGuard`] whose [`Drop`] impl will
    /// clear the flag and wake waiters. Returns `None` if a load is already in
    /// progress.
    pub fn try_start_loading(&self) -> Option<LoadingGuard> {
        let mut is_loading = self.is_loading.lock().unwrap();
        if *is_loading {
            return None;
        }
        *is_loading = true;
        Some(LoadingGuard {
            is_loading: self.is_loading.clone(),
            loading_condvar: self.loading_condvar.clone(),
        })
    }

    pub(crate) fn clear_standby(&self) {
        self.pool.lock().unwrap().clear();
    }

    pub fn unload_model(&self) -> Result<()> {
        let _inference = self
            .inference_lock
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        self.unload_model_inner()
    }

    fn meeting_active(&self) -> bool {
        self.app_handle
            .try_state::<Arc<crate::workspace::Workspace>>()
            .is_some_and(|ws| ws.meeting_active.load(Ordering::SeqCst))
    }

    /// Dictation is recording or waiting for the engine.
    pub(crate) fn dictation_active(&self) -> bool {
        self.dictation_waiters.load(Ordering::SeqCst) > 0
            || self
                .app_handle
                .try_state::<Arc<AudioRecordingManager>>()
                .is_some_and(|audio| audio.is_recording())
    }

    /// Start an out-of-process background job. Jobs run one at a time and never
    /// hold the inference lock, so dictation isn't stuck behind a long job.
    /// `evict` unloads the in-process engine first to free memory for a large
    /// model; until the job ends, background transcription waits rather than
    /// loading it back. Dictation still loads it when needed.
    pub fn external_job(&self, cancelled: &AtomicBool, evict: bool) -> Result<ExternalJob<'_>> {
        let guard = loop {
            if cancelled.load(Ordering::Relaxed) {
                anyhow::bail!("Cancelled");
            }
            if self.dictation_active() {
                thread::sleep(Duration::from_millis(50));
                continue;
            }
            match self.background_lock.try_lock() {
                Ok(guard) => break guard,
                Err(std::sync::TryLockError::Poisoned(error)) => break error.into_inner(),
                Err(std::sync::TryLockError::WouldBlock) => {
                    thread::sleep(Duration::from_millis(50))
                }
            }
        };
        if evict {
            self.engine_evicted.store(true, Ordering::SeqCst);
            if let Err(e) = self.unload_model() {
                self.engine_evicted.store(false, Ordering::SeqCst);
                return Err(e);
            }
        }
        Ok(ExternalJob {
            _guard: guard,
            evicted: evict.then(|| self.engine_evicted.clone()),
        })
    }

    fn unload_model_inner(&self) -> Result<()> {
        let unload_start = std::time::Instant::now();
        debug!("Starting to unload model");
        self.pool.lock().unwrap().clear();

        {
            let mut engine = self.lock_engine();
            // Dropping the engine frees all resources
            *engine = None;
        }
        {
            let mut current_model = self.current_model_id.lock().unwrap();
            *current_model = None;
        }

        // Emit unloaded event
        let _ = self.app_handle.emit(
            "model-state-changed",
            ModelStateEvent {
                event_type: "unloaded".to_string(),
                model_id: None,
                model_name: None,
                error: None,
            },
        );

        let unload_duration = unload_start.elapsed();
        debug!(
            "Model unloaded manually (took {}ms)",
            unload_duration.as_millis()
        );
        Ok(())
    }

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
    }

    /// Reset the idle timer to now.
    fn touch_activity(&self) {
        self.last_activity.store(Self::now_ms(), Ordering::Relaxed);
    }

    /// Unloads the model immediately if the setting is enabled and the model is loaded
    pub fn maybe_unload_immediately(&self, context: &str) {
        // A live meeting keeps using the engine; unload once it ends.
        if self.meeting_active() {
            return;
        }
        let settings = get_settings(&self.app_handle);
        if settings.model_unload_timeout == ModelUnloadTimeout::Immediately
            && self.is_model_loaded()
        {
            info!("Immediately unloading model after {}", context);
            if let Err(e) = self.unload_model() {
                warn!("Failed to immediately unload model: {}", e);
            }
        }
    }

    pub fn load_model(&self, model_id: &str) -> Result<()> {
        let _inference = self
            .inference_lock
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        self.load_model_inner(model_id)
    }

    /// Load unless the model is already in place. A background transcription may
    /// have had the engine checked out when the caller looked, which made it seem
    /// unloaded; checking again under the inference lock avoids a full reload on
    /// every dictation during a meeting.
    fn load_model_if_needed(&self, model_id: &str) -> Result<()> {
        let _inference = self
            .inference_lock
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if self.is_model_loaded() && self.get_current_model().as_deref() == Some(model_id) {
            return Ok(());
        }
        self.load_model_inner(model_id)
    }

    fn load_model_inner(&self, model_id: &str) -> Result<()> {
        anyhow::ensure!(
            !self.shutdown_signal.load(Ordering::Acquire),
            "Speech is stopping"
        );
        let load_start = std::time::Instant::now();
        debug!("Starting to load model: {}", model_id);

        // Emit loading started event
        let _ = self.app_handle.emit(
            "model-state-changed",
            ModelStateEvent {
                event_type: "loading_started".to_string(),
                model_id: Some(model_id.to_string()),
                model_name: None,
                error: None,
            },
        );

        let model_info = self
            .model_manager
            .get_model_info(model_id)
            .ok_or_else(|| anyhow::anyhow!("Model not found: {}", model_id))?;

        if !model_info.is_downloaded {
            let error_msg = "Model not downloaded";
            let _ = self.app_handle.emit(
                "model-state-changed",
                ModelStateEvent {
                    event_type: "loading_failed".to_string(),
                    model_id: Some(model_id.to_string()),
                    model_name: Some(model_info.name.clone()),
                    error: Some(error_msg.to_string()),
                },
            );
            return Err(anyhow::anyhow!(error_msg));
        }

        let model_path = self.model_manager.get_model_path(model_id)?;

        let reserve = adaptive::floor(model_id, model_info.size_mb);
        #[cfg(target_os = "macos")]
        let free = if get_settings(&self.app_handle).adaptive_models
            && !self.engine_evicted.load(Ordering::Acquire)
            && crate::workspace::allow_optional_inference()
        {
            crate::workspace::inference_headroom()
        } else {
            0
        };
        #[cfg(not(target_os = "macos"))]
        let free = 0;
        let current = self
            .current_model_id
            .lock()
            .unwrap()
            .take()
            .zip(self.lock_engine().take());
        let cached = self
            .pool
            .lock()
            .unwrap()
            .switch(current, model_id, reserve, self.ram, free);
        // Create appropriate engine based on model type
        let emit_loading_failed = |error_msg: &str| {
            let _ = self.app_handle.emit(
                "model-state-changed",
                ModelStateEvent {
                    event_type: "loading_failed".to_string(),
                    model_id: Some(model_id.to_string()),
                    model_name: Some(model_info.name.clone()),
                    error: Some(error_msg.to_string()),
                },
            );
        };

        #[cfg(target_os = "macos")]
        let probe = super::model_budget::Probe::begin(&model_info, &model_path, &self.app_handle);
        let cold = cached.is_none();
        let loaded_engine = if let Some(engine) = cached {
            engine
        } else {
            match model_info.engine_type {
                EngineType::Whisper => {
                    let engine = WhisperEngine::load(&model_path).map_err(|e| {
                        let error_msg = format!("Failed to load whisper model {}: {}", model_id, e);
                        emit_loading_failed(&error_msg);
                        anyhow::anyhow!(error_msg)
                    })?;
                    LoadedEngine::Whisper(engine)
                }
                EngineType::Parakeet => {
                    let engine =
                        ParakeetModel::load(&model_path, &Quantization::Int8).map_err(|e| {
                            let error_msg =
                                format!("Failed to load parakeet model {}: {}", model_id, e);
                            emit_loading_failed(&error_msg);
                            anyhow::anyhow!(error_msg)
                        })?;
                    LoadedEngine::Parakeet(engine)
                }
                EngineType::Moonshine => {
                    let engine = MoonshineModel::load(
                        &model_path,
                        MoonshineVariant::Base,
                        &Quantization::default(),
                    )
                    .map_err(|e| {
                        let error_msg =
                            format!("Failed to load moonshine model {}: {}", model_id, e);
                        emit_loading_failed(&error_msg);
                        anyhow::anyhow!(error_msg)
                    })?;
                    LoadedEngine::Moonshine(engine)
                }
                EngineType::MoonshineStreaming => {
                    let engine = StreamingModel::load(&model_path, 0, &Quantization::default())
                        .map_err(|e| {
                            let error_msg = format!(
                                "Failed to load moonshine streaming model {}: {}",
                                model_id, e
                            );
                            emit_loading_failed(&error_msg);
                            anyhow::anyhow!(error_msg)
                        })?;
                    LoadedEngine::MoonshineStreaming(engine)
                }
                EngineType::SenseVoice => {
                    let engine =
                        SenseVoiceModel::load(&model_path, &Quantization::Int8).map_err(|e| {
                            let error_msg =
                                format!("Failed to load SenseVoice model {}: {}", model_id, e);
                            emit_loading_failed(&error_msg);
                            anyhow::anyhow!(error_msg)
                        })?;
                    LoadedEngine::SenseVoice(engine)
                }
                EngineType::GigaAM => {
                    let engine =
                        GigaAMModel::load(&model_path, &Quantization::Int8).map_err(|e| {
                            let error_msg =
                                format!("Failed to load gigaam model {}: {}", model_id, e);
                            emit_loading_failed(&error_msg);
                            anyhow::anyhow!(error_msg)
                        })?;
                    LoadedEngine::GigaAM(engine)
                }
                EngineType::Canary => {
                    let engine =
                        CanaryModel::load(&model_path, &Quantization::Int8).map_err(|e| {
                            let error_msg =
                                format!("Failed to load canary model {}: {}", model_id, e);
                            emit_loading_failed(&error_msg);
                            anyhow::anyhow!(error_msg)
                        })?;
                    LoadedEngine::Canary(engine)
                }
                EngineType::Cohere => {
                    let engine =
                        CohereModel::load(&model_path, &Quantization::Int8).map_err(|e| {
                            let error_msg =
                                format!("Failed to load cohere model {}: {}", model_id, e);
                            emit_loading_failed(&error_msg);
                            anyhow::anyhow!(error_msg)
                        })?;
                    LoadedEngine::Cohere(engine)
                }
            }
        };
        if cold {
            self.pool.lock().unwrap().loaded(
                model_id,
                reserve,
                load_start.elapsed().as_millis() as u64,
            );
        }

        #[cfg(target_os = "macos")]
        if let Ok(mut pending) = self.memory_probe.lock() {
            *pending = probe
                .filter(|_| cold)
                .map(super::model_budget::Probe::loaded);
        }

        // Update the current engine and model ID
        {
            let mut engine = self.lock_engine();
            *engine = Some(loaded_engine);
        }
        {
            let mut current_model = self.current_model_id.lock().unwrap();
            *current_model = Some(model_id.to_string());
        }

        // Reset idle timer so the watcher doesn't immediately unload a just-loaded model
        self.touch_activity();

        // Emit loading completed event
        let _ = self.app_handle.emit(
            "model-state-changed",
            ModelStateEvent {
                event_type: "loading_completed".to_string(),
                model_id: Some(model_id.to_string()),
                model_name: Some(model_info.name.clone()),
                error: None,
            },
        );

        let load_duration = load_start.elapsed();
        debug!(
            "Successfully loaded transcription model: {} (took {}ms)",
            model_id,
            load_duration.as_millis()
        );
        Ok(())
    }

    /// Kicks off loading the dictation model in a background thread, unless it's
    /// already the one loaded. A background job may have swapped in another
    /// model; reloading now overlaps the recording instead of following it.
    pub fn initiate_model_load(&self) {
        let Some(loading_guard) = self.try_start_loading() else {
            return;
        };
        let settings = get_settings(&self.app_handle);
        let Some(selected) = self.route(&settings, false).into_iter().next() else {
            return;
        };
        if self.is_model_loaded() && self.get_current_model().as_deref() == Some(selected.as_str())
        {
            return;
        }

        let self_clone = self.clone();
        thread::spawn(move || {
            let _loading_guard = loading_guard;
            if let Err(e) = self_clone.load_model_if_needed(&selected) {
                error!("Failed to load model: {}", e);
            }
        });
    }

    #[cfg(target_os = "macos")]
    fn expire_idle(&self) {
        let Ok(_guard) = self.inference_lock.try_lock() else {
            return;
        };
        if self.dictation_active() || self.meeting_active() {
            return;
        }
        let free = if crate::workspace::allow_optional_inference() {
            crate::workspace::inference_headroom()
        } else {
            0
        };
        let id = self.get_current_model().unwrap_or_default();
        let mut pool = self.pool.lock().unwrap();
        let age = Self::now_ms().saturating_sub(self.last_activity.load(Ordering::Relaxed));
        let expired = age >= pool.ttl(&id).as_millis() as u64;
        let fits = pool.sweep(&id, self.ram, free);
        drop(pool);
        if !id.is_empty() && (!fits || expired) {
            let _ = self.unload_model_inner();
        }
    }

    pub(crate) fn route(
        &self,
        settings: &crate::settings::AppSettings,
        noisy: bool,
    ) -> Vec<String> {
        let pinned = || vec![settings.selected_model.clone()];
        if !cfg!(target_os = "macos") || !settings.adaptive_models {
            return pinned();
        }
        let priority = adaptive::candidates(&settings.selected_language, noisy);
        if priority.is_empty() {
            return pinned();
        }
        let selected = self.model_manager.get_model_info(&settings.selected_model);
        if selected.as_ref().is_some_and(|m| m.is_custom) {
            return pinned();
        }
        let mut options = Vec::new();
        for id in priority {
            if let Some(model) = self.model_manager.get_model_info(id) {
                if !model.is_downloaded
                    || model.is_downloading
                    || (settings.selected_language != "en" && !model.supports_translation)
                {
                    continue;
                }
                #[cfg(target_os = "macos")]
                if !options.is_empty() || *id != settings.selected_model {
                    let needed = adaptive::floor(id, model.size_mb).saturating_mul(6) / 5;
                    if self.get_current_model().as_deref() != Some(id)
                        && crate::workspace::inference_headroom() < needed
                    {
                        continue;
                    }
                }
                options.push(id.to_string());
                if options.len() == 2 {
                    break;
                }
            }
        }
        if options.is_empty()
            && !settings.translate_to_english
            && settings.selected_language != "hi"
        {
            return pinned();
        }
        options
    }

    pub fn get_current_model(&self) -> Option<String> {
        let current_model = self.current_model_id.lock().unwrap();
        current_model.clone()
    }

    pub fn transcribe(&self, audio: Vec<f32>) -> Result<String> {
        Ok(self.transcribe_detailed(audio)?.text)
    }

    pub fn transcribe_detailed(
        &self,
        audio: Vec<f32>,
    ) -> Result<transcribe_rs::TranscriptionResult> {
        self.transcribe_with_options(audio, None, None)
    }
    pub fn transcribe_with_options(
        &self,
        audio: Vec<f32>,
        model: Option<&str>,
        language: Option<&str>,
    ) -> Result<transcribe_rs::TranscriptionResult> {
        self.infer(audio, model, language, None, None)
    }

    pub fn transcribe_take(
        &self,
        audio: Vec<f32>,
        settings: &crate::settings::AppSettings,
    ) -> Result<String> {
        self.finish_take(audio, settings, None)
    }
    pub(crate) fn finish_take(
        &self,
        audio: Vec<f32>,
        settings: &crate::settings::AppSettings,
        prefix: Option<&passage::Prefix>,
    ) -> Result<String> {
        Ok(self.infer(audio, None, None, Some(settings), prefix)?.text)
    }

    pub(crate) fn prepare_block(&self, tail: &[f32], prefix: &mut passage::Prefix) {
        let Ok(_guard) = self.inference_lock.try_lock() else {
            return;
        };
        if self.engine_evicted.load(Ordering::Acquire)
            || self.dictation_waiters.load(Ordering::Acquire) > 0
            || self.get_current_model().as_deref() != Some(adaptive::PARA)
        {
            return;
        }
        if let Some(LoadedEngine::Parakeet(model)) = self.lock_engine().as_mut() {
            let _ = prefix.prepare(tail, model);
        }
    }

    fn infer(
        &self,
        audio: Vec<f32>,
        model: Option<&str>,
        language: Option<&str>,
        snapshot: Option<&crate::settings::AppSettings>,
        prefix: Option<&passage::Prefix>,
    ) -> Result<transcribe_rs::TranscriptionResult> {
        let _priority = if model.is_none() {
            self.dictation_waiters.fetch_add(1, Ordering::SeqCst);
            DictationPriority(Some(self.dictation_waiters.clone()))
        } else {
            DictationPriority(None)
        };
        // Loading callers may already own a LoadingGuard before waiting for inference.
        // Wait before taking the engine operation lock to avoid a lock inversion.
        {
            let mut loading = self.is_loading.lock().unwrap();
            while *loading {
                loading = self.loading_condvar.wait(loading).unwrap();
            }
        }
        let waiting_since = std::time::Instant::now();
        let inference = self
            .inference_lock
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let waited = waiting_since.elapsed();
        if model.is_none() && waited > Duration::from_millis(100) {
            debug!("Dictation waited {}ms for the engine", waited.as_millis());
        }
        if let Some(s) = snapshot.filter(|s| s.adaptive_models) {
            self.pool
                .lock()
                .unwrap()
                .record(&s.selected_model, (audio.len() / 16) as u64);
        }
        let result =
            self.transcribe_locked(&inference, audio, model, language, false, snapshot, prefix);
        drop(inference);
        if result.is_ok() {
            self.maybe_unload_immediately("transcription");
        }
        result
    }

    /// A quick, throwaway transcription of a recording in progress, for the
    /// live preview. Never waits: returns None if the engine is busy, loading,
    /// not loaded, or holding another model than the dictation one (say, for a
    /// background import), so the dictation's own transcription isn't held up
    /// by a model swap.
    pub fn transcribe_partial(
        &self,
        audio: Vec<f32>,
        settings: &crate::settings::AppSettings,
    ) -> Option<String> {
        if self.engine_evicted.load(Ordering::SeqCst)
            || *self.is_loading.lock().unwrap()
            || !self.is_model_loaded()
        {
            return None;
        }
        let guard = self.inference_lock.try_lock().ok()?;
        // Checked under the lock: background jobs swap models while holding it.
        let selected = &settings.selected_model;
        if self.get_current_model().as_deref() != Some(selected.as_str()) {
            return None;
        }
        match self.transcribe_locked(&guard, audio, None, None, false, Some(settings), None) {
            Ok(result) => Some(result.text),
            Err(_) => {
                debug!("Live preview transcription failed");
                None
            }
        }
    }

    /// Whether the loaded engine is quick enough to transcribe while
    /// recording (Parakeet, Moonshine, SenseVoice, Whisper Small).
    pub fn engine_is_fast(&self) -> bool {
        self.get_current_model()
            .and_then(|id| self.model_manager.get_model_info(&id))
            .is_some_and(|info| info.speed_score >= 0.8)
    }

    /// Transcribe for meetings and other background work. Waits while dictation
    /// is recording or waiting, so push-to-talk never queues behind it; at most
    /// it waits for one background inference already running. Returns `Ok(None)`
    /// without transcribing while a memory-heavy job has the engine unloaded.
    pub fn transcribe_background(
        &self,
        audio: Vec<f32>,
        model: Option<&str>,
        language: Option<&str>,
        cancelled: &AtomicBool,
    ) -> Result<Option<transcribe_rs::TranscriptionResult>> {
        self.transcribe_background_pinned(audio, model, language, cancelled, None)
    }

    pub fn transcribe_background_pinned(
        &self,
        audio: Vec<f32>,
        model: Option<&str>,
        language: Option<&str>,
        cancelled: &AtomicBool,
        snapshot: Option<&crate::settings::AppSettings>,
    ) -> Result<Option<transcribe_rs::TranscriptionResult>> {
        loop {
            if cancelled.load(Ordering::Relaxed) {
                anyhow::bail!("Cancelled");
            }
            if self.engine_evicted.load(Ordering::SeqCst) {
                return Ok(None);
            }
            let loading = *self.is_loading.lock().unwrap();
            if loading || self.dictation_active() {
                thread::sleep(Duration::from_millis(50));
                continue;
            }
            match self.inference_lock.try_lock() {
                Ok(guard) => {
                    return self
                        .transcribe_locked(&guard, audio, model, language, true, snapshot, None)
                        .map(Some)
                }
                Err(std::sync::TryLockError::Poisoned(error)) => {
                    let guard = error.into_inner();
                    return self
                        .transcribe_locked(&guard, audio, model, language, true, snapshot, None)
                        .map(Some);
                }
                Err(std::sync::TryLockError::WouldBlock) => {
                    thread::sleep(Duration::from_millis(50))
                }
            }
        }
    }

    /// The transcription itself. The caller holds the inference lock.
    #[allow(clippy::too_many_arguments)]
    fn transcribe_locked(
        &self,
        _inference: &MutexGuard<'_, ()>,
        audio: Vec<f32>,
        model: Option<&str>,
        language: Option<&str>,
        meeting: bool,
        snapshot: Option<&crate::settings::AppSettings>,
        prefix: Option<&passage::Prefix>,
    ) -> Result<transcribe_rs::TranscriptionResult> {
        #[cfg(debug_assertions)]
        if std::env::var("HANDY_FORCE_TRANSCRIPTION_FAILURE").is_ok() {
            return Err(anyhow::anyhow!(
                "Simulated transcription failure (HANDY_FORCE_TRANSCRIPTION_FAILURE)"
            ));
        }

        // Update last activity timestamp
        self.touch_activity();

        let st = std::time::Instant::now();

        debug!("Audio vector length: {}", audio.len());
        let duration = audio.len() as f64 / 16_000.;

        if audio.is_empty() {
            debug!("Empty audio vector");
            return Ok(transcribe_rs::TranscriptionResult {
                text: String::new(),
                segments: Some(vec![]),
            });
        }

        let mut settings = snapshot
            .cloned()
            .unwrap_or_else(|| get_settings(&self.app_handle));
        if let Some(model) = model {
            settings.selected_model = model.into();
        }
        if let Some(language) = language {
            settings.selected_language = language.into();
        }
        // A meeting's input hint never turns off its English output requirement.
        let english =
            meeting || settings.translate_to_english || settings.selected_language == "hi";
        let info = self.model_manager.get_model_info(&settings.selected_model);
        let supports_translation = info.as_ref().is_some_and(|m| m.supports_translation);
        if english && settings.selected_language == "hi" && !supports_translation {
            anyhow::bail!("Choose an English translation model for Hindi speech.");
        }
        settings.translate_to_english =
            english && supports_translation && settings.selected_language != "en";
        let prompt = info
            .as_ref()
            .filter(|m| matches!(m.engine_type, EngineType::Whisper))
            .and_then(|_| vocabulary_prompt(&settings.custom_words));
        if self.get_current_model().as_deref() != Some(settings.selected_model.as_str())
            || !self.is_model_loaded()
        {
            self.load_model_inner(&settings.selected_model)?;
        }

        // Validate selected language against the model's supported languages.
        // If the language isn't supported, fall back to "auto" to prevent errors.
        let validated_language = if settings.selected_language == "auto" {
            "auto".to_string()
        } else {
            let is_supported = self
                .model_manager
                .get_model_info(&settings.selected_model)
                .map(|info| {
                    info.supported_languages.is_empty()
                        || info
                            .supported_languages
                            .contains(&settings.selected_language)
                })
                .unwrap_or(true);

            if is_supported {
                settings.selected_language.clone()
            } else {
                warn!(
                    "Language '{}' not supported by current model, falling back to auto-detect",
                    settings.selected_language
                );
                "auto".to_string()
            }
        };

        // Perform transcription with the appropriate engine.
        // We use catch_unwind to prevent engine panics from poisoning the mutex,
        // which would make the app hang indefinitely on subsequent operations.
        let result = {
            let mut engine_guard = self.lock_engine();

            // Take the engine out so we own it during transcription.
            // If the engine panics, we simply don't put it back (effectively unloading it)
            // instead of poisoning the mutex.
            let mut engine = match engine_guard.take() {
                Some(e) => e,
                None => {
                    return Err(anyhow::anyhow!(
                        "Couldn't load the engine. Check it in Settings → Engines & language."
                    ));
                }
            };

            // Release the lock before transcribing — no mutex held during the engine call
            drop(engine_guard);

            let transcribe_result = catch_unwind(AssertUnwindSafe(
                || -> Result<transcribe_rs::TranscriptionResult> {
                    match &mut engine {
                        LoadedEngine::Whisper(whisper_engine) => {
                            let whisper_language = if validated_language == "auto" {
                                None
                            } else {
                                let normalized = if validated_language == "zh-Hans"
                                    || validated_language == "zh-Hant"
                                {
                                    "zh".to_string()
                                } else {
                                    validated_language.clone()
                                };
                                Some(normalized)
                            };

                            let params = WhisperInferenceParams {
                                language: whisper_language,
                                translate: settings.translate_to_english,
                                initial_prompt: prompt.clone(),
                                ..Default::default()
                            };

                            whisper_engine
                                .transcribe_with(&audio, &params)
                                .map_err(|e| anyhow::anyhow!("Whisper transcription failed: {}", e))
                        }
                        LoadedEngine::Parakeet(parakeet_engine) => passage::parakeet_with_prefix(
                            parakeet_engine,
                            &audio,
                            !meeting && snapshot.is_some(),
                            prefix,
                        ),
                        LoadedEngine::Moonshine(moonshine_engine) => moonshine_engine
                            .transcribe(&audio, &TranscribeOptions::default())
                            .map_err(|e| anyhow::anyhow!("Moonshine transcription failed: {}", e)),
                        LoadedEngine::MoonshineStreaming(streaming_engine) => streaming_engine
                            .transcribe(&audio, &TranscribeOptions::default())
                            .map_err(|e| {
                                anyhow::anyhow!("Moonshine streaming transcription failed: {}", e)
                            }),
                        LoadedEngine::SenseVoice(sense_voice_engine) => {
                            let language = match validated_language.as_str() {
                                "zh" | "zh-Hans" | "zh-Hant" => Some("zh".to_string()),
                                "en" => Some("en".to_string()),
                                "ja" => Some("ja".to_string()),
                                "ko" => Some("ko".to_string()),
                                "yue" => Some("yue".to_string()),
                                _ => None,
                            };
                            let params = SenseVoiceParams {
                                language,
                                use_itn: Some(true),
                            };
                            sense_voice_engine
                                .transcribe_with(&audio, &params)
                                .map_err(|e| {
                                    anyhow::anyhow!("SenseVoice transcription failed: {}", e)
                                })
                        }
                        LoadedEngine::GigaAM(gigaam_engine) => gigaam_engine
                            .transcribe(&audio, &TranscribeOptions::default())
                            .map_err(|e| anyhow::anyhow!("GigaAM transcription failed: {}", e)),
                        LoadedEngine::Canary(canary_engine) => {
                            let lang = if validated_language == "auto" {
                                None
                            } else {
                                Some(validated_language.clone())
                            };
                            let options = TranscribeOptions {
                                language: lang,
                                translate: settings.translate_to_english,
                                ..Default::default()
                            };
                            canary_engine
                                .transcribe(&audio, &options)
                                .map_err(|e| anyhow::anyhow!("Canary transcription failed: {}", e))
                        }
                        LoadedEngine::Cohere(cohere_engine) => {
                            let lang = if validated_language == "auto" {
                                None
                            } else if validated_language == "zh-Hans"
                                || validated_language == "zh-Hant"
                            {
                                Some("zh".to_string())
                            } else {
                                Some(validated_language.clone())
                            };
                            let options = TranscribeOptions {
                                language: lang,
                                ..Default::default()
                            };
                            cohere_engine
                                .transcribe(&audio, &options)
                                .map_err(|e| anyhow::anyhow!("Cohere transcription failed: {}", e))
                        }
                    }
                },
            ));

            match transcribe_result {
                Ok(inner_result) => {
                    // Success or normal error — put the engine back
                    let mut engine_guard = self.lock_engine();
                    #[cfg(target_os = "macos")]
                    if matches!(&engine, LoadedEngine::Whisper(worker) if !worker.healthy()) {
                        *self.current_model_id.lock().unwrap() = None;
                        drop(engine_guard);
                        drop(engine);
                        let _ = self.app_handle.emit(
                            "model-state-changed",
                            ModelStateEvent {
                                event_type: "unloaded".into(),
                                model_id: None,
                                model_name: None,
                                error: Some("The speech worker stopped.".into()),
                            },
                        );
                        anyhow::bail!("The speech worker stopped. Retry this take.");
                    }
                    *engine_guard = Some(engine);
                    inner_result?
                }
                Err(_) => {
                    // Engine panicked — do NOT put it back (it's in an unknown state).
                    // The engine is dropped here, effectively unloading it.
                    error!("Transcription engine panicked and was unloaded.");
                    // Clear the model ID so it will be reloaded on next attempt
                    {
                        let mut current_model = self
                            .current_model_id
                            .lock()
                            .unwrap_or_else(|e| e.into_inner());
                        *current_model = None;
                    }

                    let _ = self.app_handle.emit(
                        "model-state-changed",
                        ModelStateEvent {
                            event_type: "unloaded".to_string(),
                            model_id: None,
                            model_name: None,
                            error: Some("The speech engine stopped.".into()),
                        },
                    );

                    return Err(anyhow::anyhow!(
                        "The engine crashed and was reset. Try again."
                    ));
                }
            }
        };

        #[cfg(target_os = "macos")]
        if let Some(probe) = self.memory_probe.lock().ok().and_then(|mut p| p.take()) {
            probe.finish();
        }
        #[cfg(target_os = "macos")]
        if settings.adaptive_models {
            let pid = match self.lock_engine().as_ref() {
                Some(LoadedEngine::Whisper(w)) => Some(w.pid()),
                _ => None,
            };
            if let Some(pid) = pid {
                if let Some(bytes) = super::model_budget::resident_for(sysinfo::Pid::from_u32(pid))
                {
                    self.pool
                        .lock()
                        .unwrap()
                        .observe(&settings.selected_model, bytes);
                }
            }
        }
        let mut result = result;
        check_model_output(&mut result, duration, meeting)?;
        let result = finalize_result(result, &settings, meeting, english, prompt.as_deref());
        info!("Transcription completed in {}ms", st.elapsed().as_millis());
        result
    }
}

fn check_model_output(
    result: &mut transcribe_rs::TranscriptionResult,
    duration: f64,
    meeting: bool,
) -> Result<()> {
    use crate::audio_toolkit::text::implausible_speech;
    if !meeting {
        // A failed take follows the existing audio retry path. Never paste
        // or expand a phrase that appears to be a decoder loop.
        anyhow::ensure!(
            !implausible_speech(&result.text, duration),
            "The speech engine repeated itself. Retry this take."
        );
    } else if let Some(segments) = result.segments.as_mut().filter(|s| !s.is_empty()) {
        // finalize_result reconstructs text from these exact timed lines.
        for segment in segments {
            if implausible_speech(&segment.text, f64::from(segment.end - segment.start)) {
                segment.text = "[Translation unclear. Check audio.]".into();
            }
        }
    } else if implausible_speech(&result.text, duration) {
        result.text = "[Translation unclear. Check audio.]".into();
    }
    Ok(())
}

/// A conservative byte budget also bounds byte-level BPE token count.
/// Never let a growing dictionary fill Whisper's entire context.
fn vocabulary_prompt(words: &[String]) -> Option<String> {
    let mut result = String::new();
    for word in words.iter().rev().take(64) {
        if word.is_empty()
            || result.len() + word.len() + 2 > 180
            || word.chars().any(char::is_control)
        {
            continue;
        }
        if !result.is_empty() {
            result.push_str(", ");
        }
        result.push_str(word);
    }
    (!result.is_empty()).then_some(result)
}

fn finalize_result(
    mut result: transcribe_rs::TranscriptionResult,
    settings: &crate::settings::AppSettings,
    meeting: bool,
    english: bool,
    prompt: Option<&str>,
) -> Result<transcribe_rs::TranscriptionResult> {
    use crate::audio_toolkit::{normalize_phrase, text::needs_english_review};
    if let Some(hints) = prompt {
        if hints.matches(", ").count() >= 2
            && normalize_phrase(&result.text) == normalize_phrase(hints)
        {
            anyhow::bail!("The speech engine repeated its vocabulary. Retry this passage.");
        }
    }
    let correct = |s: &str| apply_spellings(s, settings);
    if meeting {
        // The editor persists timed lines. Correct each one exactly once,
        // then derive the live display from that same source of truth.
        let line = |s: &str| {
            if english && needs_english_review(s) {
                "[Translation unclear. Check audio.]".to_string()
            } else {
                correct(s)
            }
        };
        if let Some(segments) = result.segments.as_mut().filter(|s| !s.is_empty()) {
            for segment in segments.iter_mut() {
                segment.text = line(&segment.text);
            }
            result.text = segments
                .iter()
                .map(|s| s.text.trim())
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
        } else {
            result.text = line(&result.text);
        }
    } else {
        if english && needs_english_review(&result.text) {
            anyhow::bail!("English translation needs review. Retry with a compatible model.");
        }
        let lang = if english {
            "en"
        } else {
            &settings.selected_language
        };
        let candidate = filter_transcription_output(
            &correct(&result.text),
            lang,
            &settings.custom_filler_words,
        );
        // Do not let a speculative spelling or dropped filler invent the
        // trigger for an address, a signature, or another private expansion.
        let preserves_triggers = || {
            let rules = crate::audio_toolkit::PhraseMatcher::new(
                settings
                    .snippets
                    .iter()
                    .map(|s| (s.trigger.as_str(), ""))
                    .chain(settings.replacements.iter().map(|r| (r.from.as_str(), ""))),
            );
            rules.same_triggers(&result.text, &candidate)
        };
        if candidate == result.text || preserves_triggers() {
            result.text = candidate;
        }
    }
    Ok(result)
}

#[cfg(test)]
mod output_tests {
    use super::*;
    use transcribe_rs::{TranscriptionResult, TranscriptionSegment};
    fn timed(text: &str) -> TranscriptionResult {
        TranscriptionResult {
            text: text.to_owned(),
            segments: Some(vec![TranscriptionSegment {
                start: 0.5,
                end: 4.25,
                text: text.to_owned(),
            }]),
        }
    }
    #[test]
    fn decoder_loop_is_retryable_for_typing_and_timed_for_review_in_meetings() {
        let mut result = timed(&"echo ".repeat(90));
        assert!(check_model_output(&mut result, 4.25, false).is_err());
        check_model_output(&mut result, 4.25, true).unwrap();
        let settings = crate::settings::get_default_settings();
        let result = finalize_result(result, &settings, true, true, None).unwrap();
        assert_eq!(result.text, "[Translation unclear. Check audio.]");
        let segment = &result.segments.unwrap()[0];
        assert_eq!((segment.start, segment.end), (0.5, 4.25));
    }
    #[test]
    fn dictation_and_meetings_share_spelling_but_keep_different_evidence() {
        let mut settings = crate::settings::get_default_settings();
        settings.custom_words = vec!["SilkScribe".into()];
        let audio = "Um, Silk Scribe on Monday, sorry, Tuesday.";
        let saved = finalize_result(timed(audio), &settings, true, true, None).unwrap();
        let segments = saved.segments.unwrap();
        assert_eq!(saved.text, "Um, SilkScribe on Monday, sorry, Tuesday.");
        assert_eq!(segments[0].text, saved.text);
        assert_eq!((segments[0].start, segments[0].end), (0.5, 4.25));
        assert_eq!(
            finalize_result(timed(audio), &settings, false, true, None)
                .unwrap()
                .text,
            "SilkScribe on Monday, sorry, Tuesday."
        );
        assert!(finalize_result(timed("approve nahi hua"), &settings, false, true, None).is_err());
        assert!(finalize_result(timed("आज"), &settings, true, true, None)
            .unwrap()
            .text
            .contains("Translation unclear"));
    }
    #[test]
    fn cleaning_cannot_create_a_snippet_trigger() {
        let mut settings = crate::settings::get_default_settings();
        settings.custom_words = vec!["SilkScribe".into()];
        settings.snippets = vec![
            crate::settings::Snippet {
                trigger: "SilkScribe".into(),
                text: "signature".into(),
            },
            crate::settings::Snippet {
                trigger: "my address".into(),
                text: "private".into(),
            },
        ];
        for input in ["Silk Scribe", "my um address"] {
            assert_eq!(
                finalize_result(timed(input), &settings, false, true, None)
                    .unwrap()
                    .text,
                input
            );
        }
    }
    #[test]
    fn prompts_fit_and_do_not_echo() {
        let words: Vec<String> = (0..1000).map(|i| format!("Term{i}")).collect();
        let hints = vocabulary_prompt(&words).unwrap();
        assert!(hints.len() <= 180);
        assert!(finalize_result(
            timed(&hints),
            &crate::settings::get_default_settings(),
            false,
            true,
            Some(&hints)
        )
        .is_err());
    }
}

/// An out-of-process background job's turn, from [`TranscriptionManager::external_job`].
/// Keep it alive until the child has exited and released its models.
pub struct ExternalJob<'a> {
    _guard: MutexGuard<'a, ()>,
    evicted: Option<Arc<AtomicBool>>,
}

impl Drop for ExternalJob<'_> {
    fn drop(&mut self) {
        if let Some(evicted) = &self.evicted {
            evicted.store(false, Ordering::SeqCst);
        }
    }
}

/// Apply the user's accelerator preferences to the transcribe-rs global atomics.
/// Called on startup and whenever the user changes the setting.
pub fn apply_accelerator_settings(app: &tauri::AppHandle) {
    use transcribe_rs::accel;

    let settings = get_settings(app);

    let whisper_pref = match settings.whisper_accelerator {
        WhisperAcceleratorSetting::Auto => accel::WhisperAccelerator::Auto,
        WhisperAcceleratorSetting::Cpu => accel::WhisperAccelerator::CpuOnly,
        WhisperAcceleratorSetting::Gpu => accel::WhisperAccelerator::Gpu,
    };
    accel::set_whisper_accelerator(whisper_pref);
    accel::set_whisper_gpu_device(settings.whisper_gpu_device);
    info!(
        "Whisper accelerator set to: {}, gpu_device: {}",
        whisper_pref,
        if settings.whisper_gpu_device == accel::GPU_DEVICE_AUTO {
            "auto".to_string()
        } else {
            settings.whisper_gpu_device.to_string()
        }
    );

    let ort_pref = match settings.ort_accelerator {
        OrtAcceleratorSetting::Auto => accel::OrtAccelerator::Auto,
        OrtAcceleratorSetting::Cpu => accel::OrtAccelerator::CpuOnly,
        OrtAcceleratorSetting::Cuda => accel::OrtAccelerator::Cuda,
        OrtAcceleratorSetting::DirectMl => accel::OrtAccelerator::DirectMl,
        OrtAcceleratorSetting::Rocm => accel::OrtAccelerator::Rocm,
    };
    accel::set_ort_accelerator(ort_pref);
    info!("ORT accelerator set to: {}", ort_pref);
}

#[derive(Serialize, Clone, Debug, Type)]
pub struct GpuDeviceOption {
    pub id: i32,
    pub name: String,
    pub total_vram_mb: usize,
}

static GPU_DEVICES: OnceLock<Vec<GpuDeviceOption>> = OnceLock::new();

fn cached_gpu_devices() -> &'static [GpuDeviceOption] {
    use transcribe_rs::whisper_cpp::gpu::list_gpu_devices;

    GPU_DEVICES.get_or_init(|| {
        // ggml's Vulkan backend uses FMA3 instructions internally.
        // On older CPUs without FMA3 (e.g. Sandy Bridge Xeons) this causes
        // a SIGILL crash that cannot be caught. Skip enumeration entirely
        // on those CPUs — GPU-accelerated whisper won't work there anyway.
        #[cfg(target_arch = "x86_64")]
        if !std::arch::is_x86_feature_detected!("fma") {
            warn!("CPU lacks FMA3 support — skipping GPU device enumeration");
            return Vec::new();
        }

        list_gpu_devices()
            .into_iter()
            .map(|d| GpuDeviceOption {
                id: d.id,
                name: d.name,
                total_vram_mb: d.total_vram / (1024 * 1024),
            })
            .collect()
    })
}

#[derive(Serialize, Clone, Debug, Type)]
pub struct AvailableAccelerators {
    pub whisper: Vec<String>,
    pub ort: Vec<String>,
    pub gpu_devices: Vec<GpuDeviceOption>,
}

/// Return which accelerators are compiled into this build.
pub fn get_available_accelerators() -> AvailableAccelerators {
    use transcribe_rs::accel::OrtAccelerator;

    let ort_options: Vec<String> = OrtAccelerator::available()
        .into_iter()
        .map(|a| a.to_string())
        .collect();

    let whisper_options = vec!["auto".to_string(), "cpu".to_string(), "gpu".to_string()];

    AvailableAccelerators {
        whisper: whisper_options,
        ort: ort_options,
        gpu_devices: cached_gpu_devices().to_vec(),
    }
}

impl TranscriptionManager {
    pub fn shutdown(&self) {
        if self.shutdown_signal.swap(true, Ordering::AcqRel) {
            return;
        }
        if let Some(handle) = self.watcher_handle.lock().unwrap().take() {
            handle.thread().unpark();
            let _ = handle.join();
        }
        let _ = self.unload_model();
    }
}
