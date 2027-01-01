mod pinned;

use crate::settings::{get_settings, write_settings};
use anyhow::Result;
use flate2::read::GzDecoder;
use futures_util::StreamExt;
use log::{debug, info, warn};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tar::Archive;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub enum EngineType {
    Whisper,
    Parakeet,
    Moonshine,
    MoonshineStreaming,
    SenseVoice,
    GigaAM,
    Canary,
    Cohere,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub filename: String,
    pub url: Option<String>,
    pub sha256: Option<String>,
    pub size_mb: u64,
    pub is_downloaded: bool,
    pub is_downloading: bool,
    pub partial_size: u64,
    pub is_directory: bool,
    pub engine_type: EngineType,
    pub accuracy_score: f32,        // 0.0 to 1.0, higher is more accurate
    pub speed_score: f32,           // 0.0 to 1.0, higher is faster
    pub supports_translation: bool, // Whether the model supports translating to English
    pub is_recommended: bool,       // Whether this is the recommended model for new users
    pub supported_languages: Vec<String>, // Languages this model can transcribe
    pub supports_language_selection: bool, // Whether the user can explicitly pick a language
    pub is_custom: bool,            // Whether this is a user-provided custom model
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DownloadProgress {
    pub model_id: String,
    pub downloaded: u64,
    pub total: u64,
    pub percentage: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct ModelDownloadPreflight {
    pub model_id: String,
    pub free_bytes: u64,
    pub required_bytes: u64,
    pub model_size_bytes: u64,
    pub partial_bytes: u64,
    pub recommended_headroom_bytes: u64,
    pub has_enough_space: bool,
}

const DEFAULT_MODEL_BROKER_URL: &str =
    "https://silkscribebackend.vercel.app/api/model-download-token";
const MODEL_BROKER_URL_ENV: &str = "SILKSCRIBE_MODEL_BROKER_URL";
const RECOMMENDED_DOWNLOAD_HEADROOM_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Deserialize)]
struct DownloadBrokerResponse {
    download_url: String,
    authorization_token: String,
    expires_at_unix: u64,
    model_id: String,
    sha256: Option<String>,
}

// Parakeet uses an external feature extractor as well as the two int8 graphs.
// Check all four files on first launch, after extraction and before loading.
fn model_present(path: &Path, id: &str, directory: bool) -> bool {
    let nonempty = |p: &Path| p.metadata().is_ok_and(|m| m.is_file() && m.len() > 0);
    let imported_compact =
        pinned::manual_only(id) && path.file_stem().and_then(|s| s.to_str()) == Some(id);
    if !imported_compact && pinned::files(id).is_some_and(|files| files.len() == 1) {
        // Same first check as whisper.cpp. Catch an empty file, failed broker
        // response or wrong format without hashing gigabytes on every focus.
        let mut magic = [0; 4];
        return path
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() >= 1024 * 1024)
            && File::open(path)
                .and_then(|mut f| f.read_exact(&mut magic))
                .is_ok()
            && u32::from_le_bytes(magic) == 0x67676d6c;
    }
    if id == "parakeet-tdt-0.6b-v3" {
        return [
            "encoder-model.int8.onnx",
            "decoder_joint-model.int8.onnx",
            "nemo128.onnx",
            "vocab.txt",
        ]
        .iter()
        .all(|file| nonempty(&path.join(file)));
    }
    if directory {
        fs::read_dir(path)
            .is_ok_and(|mut entries| entries.next().is_some_and(|entry| entry.is_ok()))
    } else {
        nonempty(path)
    }
}

fn preferred_installed<'a>(
    models: impl Iterator<Item = &'a ModelInfo>,
    language: &str,
    mac: bool,
) -> Option<&'a ModelInfo> {
    // Keep startup consistent with onboarding. Auto must be able to translate
    // Hindi and English on Mac, even when the UI language is English.
    let mixed = mac && matches!(language, "auto" | "" | "hi");
    let preferred: &[&str] = if mixed {
        &["small", "medium", "large"]
    } else {
        &["parakeet-tdt-0.6b-v3", "small", "medium", "large"]
    };
    models
        .filter(|m| m.is_downloaded && !m.is_downloading && !pinned::manual_only(&m.id))
        .filter(|m| {
            if mixed {
                !m.is_custom
                    && preferred.contains(&m.id.as_str())
                    && m.supports_translation
                    && ["hi", "en"]
                        .iter()
                        .all(|l| m.supported_languages.iter().any(|v| v == l))
            } else {
                !mac || m.supported_languages.iter().any(|l| l == language)
            }
        })
        .min_by_key(|m| {
            (
                preferred
                    .iter()
                    .position(|id| *id == m.id)
                    .unwrap_or(usize::MAX),
                m.id.as_str(),
            )
        })
}

fn download_sizes(root: &Path, model: &ModelInfo) -> (u64, u64, u64) {
    if let Some(files) = pinned::files_for(model) {
        // Direct files are promoted with a rename. No second archive copy.
        return (pinned::bytes(files), pinned::partial(root, model, files), 0);
    }
    let size = model.size_mb.saturating_mul(1024 * 1024);
    let partial = root.join(format!("{}.partial", model.filename));
    let staged = partial.metadata().map(|m| m.len()).unwrap_or(0);
    (size, staged, if model.is_directory { size } else { 0 })
}

pub struct ModelManager {
    app_handle: AppHandle,
    models_dir: PathBuf,
    available_models: Mutex<HashMap<String, ModelInfo>>,
    cancel_flags: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    extracting_models: Arc<Mutex<HashSet<String>>>,
}

struct DownloadStateGuard<'a> {
    manager: &'a ModelManager,
    model_id: &'a str,
    active: bool,
}

impl<'a> DownloadStateGuard<'a> {
    fn new(manager: &'a ModelManager, model_id: &'a str) -> Self {
        Self {
            manager,
            model_id,
            active: true,
        }
    }

    fn disarm(&mut self) {
        self.active = false;
    }
}

impl Drop for DownloadStateGuard<'_> {
    fn drop(&mut self) {
        if self.active {
            self.manager.clear_download_state(self.model_id);
        }
    }
}

impl ModelManager {
    pub fn new(app_handle: &AppHandle) -> Result<Self> {
        // Create models directory in app data
        let models_dir = crate::portable::app_data_dir(app_handle)
            .map_err(|e| anyhow::anyhow!("Failed to get app data dir: {}", e))?
            .join("models");

        if !models_dir.exists() {
            fs::create_dir_all(&models_dir)?;
        }

        let mut available_models = HashMap::new();

        // Whisper supported languages (99 languages from tokenizer)
        // Including zh-Hans and zh-Hant variants to match frontend language codes
        let whisper_languages: Vec<String> = vec![
            "en", "zh", "zh-Hans", "zh-Hant", "de", "es", "ru", "ko", "fr", "ja", "pt", "tr", "pl",
            "ca", "nl", "ar", "sv", "it", "id", "hi", "fi", "vi", "he", "uk", "el", "ms", "cs",
            "ro", "da", "hu", "ta", "no", "th", "ur", "hr", "bg", "lt", "la", "mi", "ml", "cy",
            "sk", "te", "fa", "lv", "bn", "sr", "az", "sl", "kn", "et", "mk", "br", "eu", "is",
            "hy", "ne", "mn", "bs", "kk", "sq", "sw", "gl", "mr", "pa", "si", "km", "sn", "yo",
            "so", "af", "oc", "ka", "be", "tg", "sd", "gu", "am", "yi", "lo", "uz", "fo", "ht",
            "ps", "tk", "nn", "mt", "sa", "lb", "my", "bo", "tl", "mg", "as", "tt", "haw", "ln",
            "ha", "ba", "jw", "su", "yue",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        available_models.insert(
            "breeze-asr".to_string(),
            ModelInfo {
                id: "breeze-asr".to_string(),
                name: "Breeze ASR".to_string(),
                description: "Optimized for Taiwanese Mandarin. Code-switching support."
                    .to_string(),
                filename: "breeze-asr-q5_k.bin".to_string(),
                url: Some(format!("{}?model_id=breeze-asr", DEFAULT_MODEL_BROKER_URL)),
                sha256: None,
                size_mb: 1080,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: false,
                engine_type: EngineType::Whisper,
                accuracy_score: 0.85,
                speed_score: 0.35,
                supports_translation: false,
                is_recommended: false,
                supported_languages: whisper_languages.clone(),
                supports_language_selection: true,
                is_custom: false,
            },
        );

        // Add NVIDIA Parakeet models (directory-based)
        available_models.insert(
            "parakeet-tdt-0.6b-v2".to_string(),
            ModelInfo {
                id: "parakeet-tdt-0.6b-v2".to_string(),
                name: "Parakeet V2".to_string(),
                description: "English only. The best model for English speakers.".to_string(),
                filename: "parakeet-tdt-0.6b-v2-int8".to_string(), // Directory name
                url: Some(format!(
                    "{}?model_id=parakeet-tdt-0.6b-v2",
                    DEFAULT_MODEL_BROKER_URL
                )),
                sha256: None,
                size_mb: 473, // Approximate size for int8 quantized model
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: true,
                engine_type: EngineType::Parakeet,
                accuracy_score: 0.85,
                speed_score: 0.85,
                supports_translation: false,
                is_recommended: false,
                supported_languages: vec!["en".to_string()],
                supports_language_selection: false,
                is_custom: false,
            },
        );

        // Parakeet V3 supported languages (25 EU languages + Russian/Ukrainian):
        // bg, hr, cs, da, nl, en, et, fi, fr, de, el, hu, it, lv, lt, mt, pl, pt, ro, sk, sl, es, sv, ru, uk
        let parakeet_v3_languages: Vec<String> = vec![
            "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it", "lv",
            "lt", "mt", "pl", "pt", "ro", "sk", "sl", "es", "sv", "ru", "uk",
        ]
        .into_iter()
        .map(String::from)
        .collect();

        pinned::register(
            &mut available_models,
            &models_dir,
            &whisper_languages,
            &parakeet_v3_languages,
        )?;

        available_models.insert(
            "moonshine-base".to_string(),
            ModelInfo {
                id: "moonshine-base".to_string(),
                name: "Moonshine Base".to_string(),
                description: "Very fast, English only. Handles accents well.".to_string(),
                filename: "moonshine-base".to_string(),
                url: Some(format!(
                    "{}?model_id=moonshine-base",
                    DEFAULT_MODEL_BROKER_URL
                )),
                sha256: None,
                size_mb: 58,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: true,
                engine_type: EngineType::Moonshine,
                accuracy_score: 0.70,
                speed_score: 0.90,
                supports_translation: false,
                is_recommended: false,
                supported_languages: vec!["en".to_string()],
                supports_language_selection: false,
                is_custom: false,
            },
        );

        available_models.insert(
            "moonshine-tiny-streaming-en".to_string(),
            ModelInfo {
                id: "moonshine-tiny-streaming-en".to_string(),
                name: "Moonshine V2 Tiny".to_string(),
                description: "Ultra-fast, English only".to_string(),
                filename: "moonshine-tiny-streaming-en".to_string(),
                url: Some(format!(
                    "{}?model_id=moonshine-tiny-streaming-en",
                    DEFAULT_MODEL_BROKER_URL
                )),
                sha256: None,
                size_mb: 31,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: true,
                engine_type: EngineType::MoonshineStreaming,
                accuracy_score: 0.55,
                speed_score: 0.95,
                supports_translation: false,
                is_recommended: false,
                supported_languages: vec!["en".to_string()],
                supports_language_selection: false,
                is_custom: false,
            },
        );

        available_models.insert(
            "moonshine-small-streaming-en".to_string(),
            ModelInfo {
                id: "moonshine-small-streaming-en".to_string(),
                name: "Moonshine V2 Small".to_string(),
                description: "Fast, English only. Good balance of speed and accuracy.".to_string(),
                filename: "moonshine-small-streaming-en".to_string(),
                url: Some(format!(
                    "{}?model_id=moonshine-small-streaming-en",
                    DEFAULT_MODEL_BROKER_URL
                )),
                sha256: None,
                size_mb: 100,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: true,
                engine_type: EngineType::MoonshineStreaming,
                accuracy_score: 0.65,
                speed_score: 0.90,
                supports_translation: false,
                is_recommended: false,
                supported_languages: vec!["en".to_string()],
                supports_language_selection: false,
                is_custom: false,
            },
        );

        available_models.insert(
            "moonshine-medium-streaming-en".to_string(),
            ModelInfo {
                id: "moonshine-medium-streaming-en".to_string(),
                name: "Moonshine V2 Medium".to_string(),
                description: "English only. High quality.".to_string(),
                filename: "moonshine-medium-streaming-en".to_string(),
                url: Some(format!(
                    "{}?model_id=moonshine-medium-streaming-en",
                    DEFAULT_MODEL_BROKER_URL
                )),
                sha256: None,
                size_mb: 192,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: true,
                engine_type: EngineType::MoonshineStreaming,
                accuracy_score: 0.75,
                speed_score: 0.80,
                supports_translation: false,
                is_recommended: false,
                supported_languages: vec!["en".to_string()],
                supports_language_selection: false,
                is_custom: false,
            },
        );

        // SenseVoice supported languages
        let sense_voice_languages: Vec<String> =
            vec!["zh", "zh-Hans", "zh-Hant", "en", "yue", "ja", "ko"]
                .into_iter()
                .map(String::from)
                .collect();

        available_models.insert(
            "sense-voice-int8".to_string(),
            ModelInfo {
                id: "sense-voice-int8".to_string(),
                name: "SenseVoice".to_string(),
                description: "Very fast. Chinese, English, Japanese, Korean, Cantonese."
                    .to_string(),
                filename: "sense-voice-int8".to_string(),
                url: Some(format!(
                    "{}?model_id=sense-voice-int8",
                    DEFAULT_MODEL_BROKER_URL
                )),
                sha256: None,
                size_mb: 160,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: true,
                engine_type: EngineType::SenseVoice,
                accuracy_score: 0.65,
                speed_score: 0.95,
                supports_translation: false,
                is_recommended: false,
                supported_languages: sense_voice_languages,
                supports_language_selection: true,
                is_custom: false,
            },
        );

        // Auto-discover custom Whisper models (.bin files) in the models directory
        if let Err(e) = Self::discover_custom_whisper_models(&models_dir, &mut available_models) {
            warn!("Failed to discover custom models: {}", e);
        }

        let manager = Self {
            app_handle: app_handle.clone(),
            models_dir,
            available_models: Mutex::new(available_models),
            cancel_flags: Arc::new(Mutex::new(HashMap::new())),
            extracting_models: Arc::new(Mutex::new(HashSet::new())),
        };

        // Migrate any bundled models to user directory
        manager.migrate_bundled_models()?;

        // Check which models are already downloaded
        manager.update_download_status()?;

        // Auto-select a model if none is currently selected
        manager.auto_select_model_if_needed()?;

        Ok(manager)
    }

    // Safe during a download. Unlike startup cleanup, this probe never removes
    // files, clears partial sizes or changes the user's model selection.
    pub fn refresh_presence(&self) -> Result<()> {
        fs::create_dir_all(&self.models_dir)?;
        let mut models = self.available_models.lock().unwrap();
        for model in models.values_mut().filter(|m| !m.is_downloading) {
            pinned::select_medium_file(&self.models_dir, model);
            let path = self.models_dir.join(&model.filename);
            let partial = self.models_dir.join(format!("{}.partial", model.filename));
            model.is_downloaded = (pinned::files_for(model).is_some() || !partial.exists())
                && model_present(&path, &model.id, model.is_directory);
        }
        Ok(())
    }

    pub fn get_available_models(&self) -> Vec<ModelInfo> {
        let mut models: Vec<_> = self
            .available_models
            .lock()
            .unwrap()
            .values()
            .cloned()
            .collect();
        #[cfg(target_os = "macos")]
        {
            let settings = get_settings(&self.app_handle);
            if matches!(settings.selected_language.as_str(), "auto" | "" | "hi") {
                let recommended = self.recommendation(&models, &settings, true);
                for model in &mut models {
                    model.is_recommended = Some(&model.id) == recommended.as_ref();
                }
            }
        }
        models
    }

    pub fn get_model_info(&self, model_id: &str) -> Option<ModelInfo> {
        let models = self.available_models.lock().unwrap();
        models.get(model_id).cloned()
    }

    fn migrate_bundled_models(&self) -> Result<()> {
        // Check for bundled models and copy them to user directory
        let bundled_models = ["ggml-small.bin"]; // Add other bundled models here if any

        for filename in &bundled_models {
            let bundled_path = self.app_handle.path().resolve(
                format!("resources/models/{}", filename),
                tauri::path::BaseDirectory::Resource,
            );

            if let Ok(bundled_path) = bundled_path {
                if bundled_path.exists() {
                    let user_path = self.models_dir.join(filename);

                    // Only copy if user doesn't already have the model
                    if !user_path.exists() {
                        info!("Migrating bundled model {} to user directory", filename);
                        fs::copy(&bundled_path, &user_path)?;
                        info!("Successfully migrated {}", filename);
                    }
                }
            }
        }

        Ok(())
    }

    fn update_download_status(&self) -> Result<()> {
        let mut models = self.available_models.lock().unwrap();

        for model in models.values_mut() {
            if model.is_downloading {
                continue;
            }
            if let Some(files) = pinned::files_for(model) {
                pinned::select_medium_file(&self.models_dir, model);
                let path = self.models_dir.join(&model.filename);
                model.is_downloaded = model_present(&path, &model.id, model.is_directory);
                model.partial_size = pinned::partial(&self.models_dir, model, files);
                continue;
            }
            if model.is_directory {
                // For directory-based models, check if the directory exists
                let model_path = self.models_dir.join(&model.filename);
                let partial_path = self.models_dir.join(format!("{}.partial", model.filename));
                let extracting_path = self
                    .models_dir
                    .join(format!("{}.extracting", model.filename));

                // Clean up any leftover .extracting directories from interrupted extractions
                // But only if this model is NOT currently being extracted
                let is_currently_extracting = {
                    let extracting = self.extracting_models.lock().unwrap();
                    extracting.contains(&model.id)
                };
                if extracting_path.exists() && !is_currently_extracting {
                    warn!("Cleaning up interrupted extraction for model: {}", model.id);
                    let _ = fs::remove_dir_all(&extracting_path);
                }

                model.is_downloaded =
                    !partial_path.exists() && model_present(&model_path, &model.id, true);
                model.is_downloading = false;

                // Get partial file size if it exists (for the .tar.gz being downloaded)
                if partial_path.exists() {
                    model.partial_size = partial_path.metadata().map(|m| m.len()).unwrap_or(0);
                } else {
                    model.partial_size = 0;
                }
            } else {
                // For file-based models (existing logic)
                let model_path = self.models_dir.join(&model.filename);
                let partial_path = self.models_dir.join(format!("{}.partial", model.filename));

                model.is_downloaded =
                    !partial_path.exists() && model_present(&model_path, &model.id, false);
                model.is_downloading = false;

                // Get partial file size if it exists
                if partial_path.exists() {
                    model.partial_size = partial_path.metadata().map(|m| m.len()).unwrap_or(0);
                } else {
                    model.partial_size = 0;
                }
            }
        }

        Ok(())
    }

    fn recommendation(
        &self,
        models: &[ModelInfo],
        settings: &crate::settings::AppSettings,
        offer_download: bool,
    ) -> Option<String> {
        let language = &settings.selected_language;
        #[cfg(target_os = "macos")]
        if matches!(language.as_str(), "auto" | "" | "hi") {
            let headroom = crate::workspace::inference_headroom();
            let budget = |m: &&ModelInfo| {
                super::model_budget::eligible(m, &self.models_dir, settings, headroom)
            };
            return preferred_installed(models.iter().filter(budget), language, true)
                .or_else(|| {
                    offer_download
                        .then(|| {
                            models
                                .iter()
                                .filter(budget)
                                .find(|m| m.id == "small" && !m.is_downloaded)
                        })
                        .flatten()
                })
                .map(|m| m.id.clone());
        }
        #[cfg(not(target_os = "macos"))]
        let _ = offer_download;
        preferred_installed(models.iter(), language, cfg!(target_os = "macos"))
            .map(|m| m.id.clone())
    }

    fn auto_select_model_if_needed(&self) -> Result<()> {
        let mut settings = get_settings(&self.app_handle);

        // Missing files require a deliberate repair or a new choice. Never
        // silently substitute an unrelated engine for an explicit selection.
        if settings.selected_model.is_empty() {
            let models: Vec<_> = self
                .available_models
                .lock()
                .unwrap()
                .values()
                .cloned()
                .collect();
            let preferred = self.recommendation(&models, &settings, false);
            if let Some(id) = preferred {
                settings.selected_model = id;
                write_settings(&self.app_handle, settings);
            }
        }

        Ok(())
    }

    /// Discover custom Whisper models (.bin files) in the models directory.
    /// Skips files that match predefined model filenames.
    fn discover_custom_whisper_models(
        models_dir: &Path,
        available_models: &mut HashMap<String, ModelInfo>,
    ) -> Result<()> {
        if !models_dir.exists() {
            return Ok(());
        }

        // Collect filenames of predefined Whisper file-based models to skip
        let predefined_filenames: HashSet<String> = available_models
            .values()
            .filter(|m| matches!(m.engine_type, EngineType::Whisper) && !m.is_directory)
            .map(|m| m.filename.clone())
            .collect();

        // Scan models directory for .bin files
        for entry in fs::read_dir(models_dir)? {
            let entry = match entry {
                Ok(e) => e,
                Err(e) => {
                    warn!("Failed to read directory entry: {}", e);
                    continue;
                }
            };

            let path = entry.path();

            // Only process .bin files (not directories)
            if !path.is_file() {
                continue;
            }

            let filename = match path.file_name().and_then(|s| s.to_str()) {
                Some(name) => name.to_string(),
                None => continue,
            };

            // Skip hidden files
            if filename.starts_with('.') {
                continue;
            }

            // Only process .bin files (Whisper GGML format).
            // This also excludes .partial downloads (e.g., "model.bin.partial").
            // If we add discovery for other formats, add a .partial check before this filter.
            if !filename.ends_with(".bin") {
                continue;
            }

            // Skip predefined model files
            if predefined_filenames.contains(&filename) {
                continue;
            }

            // Generate model ID from filename (remove .bin extension)
            let model_id = filename.trim_end_matches(".bin").to_string();

            // Skip if model ID already exists (shouldn't happen, but be safe)
            if available_models.contains_key(&model_id) {
                continue;
            }

            // Generate display name: replace - and _ with space, capitalize words
            let display_name = model_id
                .replace(['-', '_'], " ")
                .split_whitespace()
                .map(|word| {
                    let mut chars = word.chars();
                    match chars.next() {
                        None => String::new(),
                        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                    }
                })
                .collect::<Vec<_>>()
                .join(" ");

            // Get file size in MB
            let size_mb = match path.metadata() {
                Ok(meta) => meta.len() / (1024 * 1024),
                Err(e) => {
                    warn!("Failed to get metadata for {}: {}", filename, e);
                    0
                }
            };

            info!(
                "Discovered custom Whisper model: {} ({}, {} MB)",
                model_id, filename, size_mb
            );

            available_models.insert(
                model_id.clone(),
                ModelInfo {
                    id: model_id,
                    name: display_name,
                    description: "Not officially supported".to_string(),
                    filename,
                    url: None,    // Custom models have no download URL
                    sha256: None, // Custom models skip verification
                    size_mb,
                    is_downloaded: true, // Already present on disk
                    is_downloading: false,
                    partial_size: 0,
                    is_directory: false,
                    engine_type: EngineType::Whisper,
                    accuracy_score: 0.0, // Sentinel: UI hides score bars when both are 0
                    speed_score: 0.0,
                    supports_translation: false,
                    is_recommended: false,
                    supported_languages: vec![],
                    supports_language_selection: true,
                    is_custom: true,
                },
            );
        }

        Ok(())
    }

    fn verify_sha256(path: &Path, expected_sha256: Option<&str>, model_id: &str) -> Result<()> {
        let Some(expected) = expected_sha256 else {
            return Ok(());
        };

        match Self::compute_sha256(path) {
            Ok(actual) if actual == expected => {
                info!("SHA256 verified for model {}", model_id);
                Ok(())
            }
            Ok(actual) => {
                warn!(
                    "SHA256 mismatch for model {}: expected {}, got {}",
                    model_id, expected, actual
                );
                let _ = fs::remove_file(path);
                Err(anyhow::anyhow!("The download was damaged. Try again."))
            }
            Err(e) => {
                warn!("Failed to verify download for model {}: {}", model_id, e);
                let _ = fs::remove_file(path);
                Err(anyhow::anyhow!("The download was damaged. Try again."))
            }
        }
    }

    fn compute_sha256(path: &Path) -> Result<String> {
        let mut file = File::open(path)?;
        let mut hasher = Sha256::new();
        let mut buffer = [0u8; 65536];

        loop {
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hasher.update(&buffer[..n]);
        }

        Ok(format!("{:x}", hasher.finalize()))
    }

    fn model_broker_url(&self) -> String {
        match std::env::var(MODEL_BROKER_URL_ENV) {
            Ok(url) if !url.trim().is_empty() => url,
            _ => DEFAULT_MODEL_BROKER_URL.to_string(),
        }
    }

    fn clear_download_state(&self, model_id: &str) {
        {
            let mut models = self.available_models.lock().unwrap();
            if let Some(model) = models.get_mut(model_id) {
                model.is_downloading = false;
                if let Some(files) = pinned::files_for(model) {
                    model.partial_size = pinned::partial(&self.models_dir, model, files);
                }
            }
        }

        {
            let mut flags = self.cancel_flags.lock().unwrap();
            flags.remove(model_id);
        }
    }

    async fn fetch_download_contract(
        &self,
        client: &reqwest::Client,
        model_id: &str,
    ) -> Result<DownloadBrokerResponse> {
        let response = client
            .get(self.model_broker_url())
            .query(&[("model_id", model_id)])
            .send()
            .await
            .map_err(|e| anyhow::anyhow!("Failed to request model broker token: {}", e))?;

        let status = response.status();
        if !status.is_success() {
            return Err(anyhow::anyhow!(
                "Model broker request failed with status {}",
                status
            ));
        }

        let broker_response = response
            .json::<DownloadBrokerResponse>()
            .await
            .map_err(|e| anyhow::anyhow!("Failed to parse model broker response: {}", e))?;

        if broker_response.model_id != model_id {
            return Err(anyhow::anyhow!(
                "Model broker returned mismatched model_id {} for {}",
                broker_response.model_id,
                model_id
            ));
        }

        if broker_response.download_url.trim().is_empty() {
            return Err(anyhow::anyhow!(
                "Model broker returned an empty download URL"
            ));
        }

        if broker_response.authorization_token.trim().is_empty() {
            return Err(anyhow::anyhow!(
                "Model broker returned an empty authorization token"
            ));
        }

        if broker_response.expires_at_unix == 0 {
            return Err(anyhow::anyhow!(
                "Model broker returned an invalid expiration"
            ));
        }

        Ok(broker_response)
    }

    fn build_download_request<'a>(
        &self,
        client: &'a reqwest::Client,
        broker_response: &'a DownloadBrokerResponse,
        resume_from: u64,
    ) -> reqwest::RequestBuilder {
        let mut request = client.get(&broker_response.download_url).header(
            reqwest::header::AUTHORIZATION,
            &broker_response.authorization_token,
        );

        if resume_from > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={}-", resume_from));
        }

        request
    }

    async fn send_download_request_with_refresh(
        &self,
        client: &reqwest::Client,
        model_id: &str,
        broker_response: &mut DownloadBrokerResponse,
        resume_from: u64,
    ) -> Result<reqwest::Response> {
        let mut response = self
            .build_download_request(client, broker_response, resume_from)
            .send()
            .await
            .map_err(|e| anyhow::anyhow!("Failed to request model download: {}", e))?;

        if matches!(
            response.status(),
            reqwest::StatusCode::UNAUTHORIZED | reqwest::StatusCode::FORBIDDEN
        ) {
            warn!(
                "Download authorization expired for model {}, refreshing broker token",
                model_id
            );

            *broker_response = self.fetch_download_contract(client, model_id).await?;

            response = self
                .build_download_request(client, broker_response, resume_from)
                .send()
                .await
                .map_err(|e| {
                    anyhow::anyhow!(
                        "Failed to request model download after refreshing authorization: {}",
                        e
                    )
                })?;
        }

        Ok(response)
    }

    pub async fn download_model(&self, model_id: &str) -> Result<()> {
        let model_info = {
            let mut models = self.available_models.lock().unwrap();
            let model = models
                .get_mut(model_id)
                .ok_or_else(|| anyhow::anyhow!("Model not found: {}", model_id))?;
            pinned::select_medium_file(&self.models_dir, model);
            model.clone()
        };
        model_info
            .url
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("No download source configured for model"))?;
        let model_path = self.models_dir.join(&model_info.filename);
        let partial_path = self
            .models_dir
            .join(format!("{}.partial", model_info.filename));

        // Only one writer may own a model's resumable files, including during
        // cancellation while the previous task releases its handles.
        let cancel_flag = Arc::new(AtomicBool::new(false));
        {
            let mut flags = self.cancel_flags.lock().unwrap();
            if flags.contains_key(model_id) {
                anyhow::bail!("This model is already downloading. Please wait.");
            }
            flags.insert(model_id.to_string(), cancel_flag.clone());
        }
        let mut download_guard = DownloadStateGuard::new(self, model_id);

        if model_present(&model_path, &model_info.id, model_info.is_directory) {
            if pinned::files_for(&model_info).is_none() && partial_path.exists() {
                let _ = fs::remove_file(&partial_path);
            }
            self.update_download_status()?;
            return Ok(());
        }
        if let Some(model) = self.available_models.lock().unwrap().get_mut(model_id) {
            model.is_downloading = true;
        }

        if let Some(files) = pinned::files_for(&model_info) {
            let result = pinned::install(
                &self.app_handle,
                &self.models_dir,
                &model_info,
                files,
                &cancel_flag,
            )
            .await;
            if result.is_err() && cancel_flag.load(Ordering::Relaxed) {
                return Ok(());
            }
            result?;
            self.complete_download(model_id, &mut download_guard);
            return Ok(());
        }

        let mut resume_from = if partial_path.exists() {
            partial_path.metadata()?.len()
        } else {
            0
        };

        // Create HTTP client and fetch an authenticated download contract
        let client = reqwest::Client::new();
        let mut broker_response = self.fetch_download_contract(&client, model_id).await?;
        let mut response = self
            .send_download_request_with_refresh(
                &client,
                model_id,
                &mut broker_response,
                resume_from,
            )
            .await?;

        // If we tried to resume but server returned 200 (not 206 Partial Content),
        // the server doesn't support range requests. Delete partial file and restart
        // fresh to avoid file corruption (appending full file to partial).
        if resume_from > 0 && response.status() == reqwest::StatusCode::OK {
            warn!(
                "Server doesn't support range requests for model {}, restarting download",
                model_id
            );
            drop(response);
            let _ = fs::remove_file(&partial_path);

            // Reset resume_from since we're starting fresh
            resume_from = 0;

            // Restart download without range header
            response = self
                .send_download_request_with_refresh(&client, model_id, &mut broker_response, 0)
                .await?;
        }

        // Check for success or partial content status
        if !response.status().is_success()
            && response.status() != reqwest::StatusCode::PARTIAL_CONTENT
        {
            // Mark as not downloading on error
            {
                let mut models = self.available_models.lock().unwrap();
                if let Some(model) = models.get_mut(model_id) {
                    model.is_downloading = false;
                }
            }
            warn!(
                "Failed to download model {}: HTTP {}",
                model_id,
                response.status()
            );
            return Err(anyhow::anyhow!(
                "Download failed (HTTP {}). Try again.",
                response.status().as_u16()
            ));
        }

        let total_size = if resume_from > 0 {
            // For resumed downloads, add the resume point to content length
            resume_from + response.content_length().unwrap_or(0)
        } else {
            response.content_length().unwrap_or(0)
        };

        let mut downloaded = resume_from;
        let mut stream = response.bytes_stream();

        // Open file for appending if resuming, or create new if starting fresh
        let mut file = if resume_from > 0 {
            std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&partial_path)?
        } else {
            std::fs::File::create(&partial_path)?
        };

        // Emit initial progress
        let initial_progress = DownloadProgress {
            model_id: model_id.to_string(),
            downloaded,
            total: total_size,
            percentage: if total_size > 0 {
                (downloaded as f64 / total_size as f64) * 100.0
            } else {
                0.0
            },
        };
        let _ = self
            .app_handle
            .emit("model-download-progress", &initial_progress);

        // Throttle progress events to max 10/sec (100ms intervals)
        let mut last_emit = Instant::now();
        let throttle_duration = Duration::from_millis(100);

        // Download with progress
        while let Some(chunk) = stream.next().await {
            // Check if download was cancelled
            if cancel_flag.load(Ordering::Relaxed) {
                // Close the file before returning
                drop(file);
                info!("Download cancelled for: {}", model_id);

                // Keep partial file for resume functionality
                return Ok(());
            }

            let chunk = chunk.inspect_err(|_| {
                // Mark as not downloading on error
                {
                    let mut models = self.available_models.lock().unwrap();
                    if let Some(model) = models.get_mut(model_id) {
                        model.is_downloading = false;
                    }
                }
            })?;

            file.write_all(&chunk)?;
            downloaded += chunk.len() as u64;

            let percentage = if total_size > 0 {
                (downloaded as f64 / total_size as f64) * 100.0
            } else {
                0.0
            };

            // Emit progress event (throttled to avoid UI freeze)
            if last_emit.elapsed() >= throttle_duration {
                let progress = DownloadProgress {
                    model_id: model_id.to_string(),
                    downloaded,
                    total: total_size,
                    percentage,
                };
                let _ = self.app_handle.emit("model-download-progress", &progress);
                last_emit = Instant::now();
            }
        }

        // Emit final progress to ensure 100% is shown
        let final_progress = DownloadProgress {
            model_id: model_id.to_string(),
            downloaded,
            total: total_size,
            percentage: if total_size > 0 {
                (downloaded as f64 / total_size as f64) * 100.0
            } else {
                100.0
            },
        };
        let _ = self
            .app_handle
            .emit("model-download-progress", &final_progress);

        file.flush()?;
        drop(file); // Ensure file is closed before moving

        // Verify downloaded file size matches expected size
        if total_size > 0 {
            let actual_size = partial_path.metadata()?.len();
            if actual_size != total_size {
                // Download is incomplete/corrupted - delete partial and return error
                let _ = fs::remove_file(&partial_path);
                {
                    let mut models = self.available_models.lock().unwrap();
                    if let Some(model) = models.get_mut(model_id) {
                        model.is_downloading = false;
                    }
                }
                warn!(
                    "Download incomplete for model {}: expected {} bytes, got {} bytes",
                    model_id, total_size, actual_size
                );
                return Err(anyhow::anyhow!("The download was cut short. Try again."));
            }
        }

        let expected_sha256 = broker_response
            .sha256
            .as_deref()
            .or(model_info.sha256.as_deref());
        let verify_path = partial_path.clone();
        let verify_model_id = model_id.to_string();
        let verify_expected = expected_sha256.map(ToOwned::to_owned);
        tokio::task::spawn_blocking(move || {
            Self::verify_sha256(&verify_path, verify_expected.as_deref(), &verify_model_id)
        })
        .await
        .map_err(|e| anyhow::anyhow!("Download verification task failed: {}", e))??;

        // Handle directory-based models (extract tar.gz) vs file-based models
        if model_info.is_directory {
            // Track that this model is being extracted
            {
                let mut extracting = self.extracting_models.lock().unwrap();
                extracting.insert(model_id.to_string());
            }

            // Emit extraction started event
            let _ = self.app_handle.emit("model-extraction-started", model_id);
            info!("Extracting archive for directory-based model: {}", model_id);

            // Use a temporary extraction directory to ensure atomic operations
            let temp_extract_dir = self
                .models_dir
                .join(format!("{}.extracting", model_info.filename));
            let final_model_dir = self.models_dir.join(&model_info.filename);

            // Clean up any previous incomplete extraction
            if temp_extract_dir.exists() {
                let _ = fs::remove_dir_all(&temp_extract_dir);
            }

            // Create temporary extraction directory
            fs::create_dir_all(&temp_extract_dir)?;

            // Open the downloaded tar.gz file
            let tar_gz = File::open(&partial_path)?;
            let tar = GzDecoder::new(tar_gz);
            let mut archive = Archive::new(tar);

            // Extract to the temporary directory first
            archive.unpack(&temp_extract_dir).map_err(|e| {
                let error_msg = format!("Failed to extract archive: {}", e);
                // Clean up failed extraction
                let _ = fs::remove_dir_all(&temp_extract_dir);
                // Remove from extracting set
                {
                    let mut extracting = self.extracting_models.lock().unwrap();
                    extracting.remove(model_id);
                }
                let _ = self.app_handle.emit(
                    "model-extraction-failed",
                    &serde_json::json!({
                        "model_id": model_id,
                        "error": error_msg
                    }),
                );
                anyhow::anyhow!(error_msg)
            })?;

            // Find the actual extracted directory (archive might have a nested structure)
            let extracted_dirs: Vec<_> = fs::read_dir(&temp_extract_dir)?
                .filter_map(|entry| entry.ok())
                .filter(|entry| entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false))
                .collect();

            let extracted = if extracted_dirs.len() == 1 {
                extracted_dirs[0].path()
            } else {
                temp_extract_dir.clone()
            };
            if !model_present(&extracted, &model_info.id, true) {
                let _ = fs::remove_dir_all(&temp_extract_dir);
                let _ = fs::remove_file(&partial_path);
                self.extracting_models.lock().unwrap().remove(model_id);
                let _ = self.app_handle.emit(
                    "model-extraction-failed",
                    &serde_json::json!({"model_id":model_id,"error":"Incomplete engine files."}),
                );
                anyhow::bail!("Incomplete engine files. Download the model again.");
            }
            if extracted_dirs.len() == 1 {
                // Single directory extracted, move it to the final location
                let source_dir = extracted_dirs[0].path();
                if final_model_dir.exists() {
                    fs::remove_dir_all(&final_model_dir)?;
                }
                fs::rename(&source_dir, &final_model_dir)?;
                // Clean up temp directory
                let _ = fs::remove_dir_all(&temp_extract_dir);
            } else {
                // Multiple items or no directories, rename the temp directory itself
                if final_model_dir.exists() {
                    fs::remove_dir_all(&final_model_dir)?;
                }
                fs::rename(&temp_extract_dir, &final_model_dir)?;
            }

            info!("Successfully extracted archive for model: {}", model_id);
            // Remove from extracting set
            {
                let mut extracting = self.extracting_models.lock().unwrap();
                extracting.remove(model_id);
            }
            // Emit extraction completed event
            let _ = self.app_handle.emit("model-extraction-completed", model_id);

            // Remove the downloaded tar.gz file
            let _ = fs::remove_file(&partial_path);
        } else {
            // Move partial file to final location for file-based models
            if !model_present(&partial_path, &model_info.id, false) {
                let _ = fs::remove_file(&partial_path);
                anyhow::bail!("This file is not a usable engine. Download it again.");
            }
            fs::rename(&partial_path, &model_path)?;
        }

        self.complete_download(model_id, &mut download_guard);
        Ok(())
    }

    fn complete_download(&self, model_id: &str, guard: &mut DownloadStateGuard<'_>) {
        if let Some(model) = self.available_models.lock().unwrap().get_mut(model_id) {
            model.is_downloading = false;
            model.is_downloaded = true;
            model.partial_size = 0;
        }
        self.cancel_flags.lock().unwrap().remove(model_id);
        guard.disarm();
        let _ = self.app_handle.emit("model-download-complete", model_id);
        info!("Successfully downloaded model {}", model_id);
    }

    pub fn get_download_preflight(&self, model_id: &str) -> Result<ModelDownloadPreflight> {
        let model_info = {
            let models = self.available_models.lock().unwrap();
            models.get(model_id).cloned()
        };

        let model_info =
            model_info.ok_or_else(|| anyhow::anyhow!("Model not found: {}", model_id))?;

        let (model_size_bytes, partial_bytes, extraction_bytes) =
            download_sizes(&self.models_dir, &model_info);
        let remaining_download_bytes = model_size_bytes.saturating_sub(partial_bytes);
        let recommended_headroom_bytes = RECOMMENDED_DOWNLOAD_HEADROOM_BYTES;
        let required_bytes = remaining_download_bytes
            .saturating_add(extraction_bytes)
            .saturating_add(recommended_headroom_bytes);
        let free_bytes = fs4::available_space(&self.models_dir)
            .map_err(|e| anyhow::anyhow!("Failed to check free disk space: {}", e))?;

        Ok(ModelDownloadPreflight {
            model_id: model_id.to_string(),
            free_bytes,
            required_bytes,
            model_size_bytes,
            partial_bytes,
            recommended_headroom_bytes,
            has_enough_space: free_bytes >= required_bytes,
        })
    }

    pub fn delete_model(&self, model_id: &str) -> Result<()> {
        debug!("ModelManager: delete_model called for: {}", model_id);

        let model_info = {
            let models = self.available_models.lock().unwrap();
            models.get(model_id).cloned()
        };

        let model_info =
            model_info.ok_or_else(|| anyhow::anyhow!("Model not found: {}", model_id))?;

        debug!("ModelManager: Found model info: {:?}", model_info);

        let model_path = self.models_dir.join(&model_info.filename);
        let partial_path = self
            .models_dir
            .join(format!("{}.partial", model_info.filename));
        debug!("ModelManager: Model path: {:?}", model_path);
        debug!("ModelManager: Partial path: {:?}", partial_path);

        let flags = self.cancel_flags.lock().unwrap();
        if flags.contains_key(model_id) {
            anyhow::bail!("Pause the download before deleting this model.");
        }
        let mut deleted_something = false;
        if pinned::files_for(&model_info).is_some() {
            let temp = pinned::staging(&self.models_dir, &model_info)?;
            if temp.is_dir() {
                fs::remove_dir_all(temp)?;
                deleted_something = true;
            }
        }

        if model_info.is_directory {
            // Delete complete model directory if it exists
            if model_path.exists() && model_path.is_dir() {
                info!("Deleting model directory at: {:?}", model_path);
                fs::remove_dir_all(&model_path)?;
                info!("Model directory deleted successfully");
                deleted_something = true;
            }
        } else {
            // Delete complete model file if it exists
            if model_path.exists() {
                info!("Deleting model file at: {:?}", model_path);
                fs::remove_file(&model_path)?;
                info!("Model file deleted successfully");
                deleted_something = true;
            }
        }

        // Delete partial file if it exists (same for both types)
        if partial_path.exists() {
            info!("Deleting partial file at: {:?}", partial_path);
            fs::remove_file(&partial_path)?;
            info!("Partial file deleted successfully");
            deleted_something = true;
        }

        drop(flags);
        if !deleted_something {
            return Err(anyhow::anyhow!("No model files found to delete"));
        }

        // Custom models should be removed from the list entirely since they
        // have no download URL and can't be re-downloaded
        if model_info.is_custom {
            let mut models = self.available_models.lock().unwrap();
            models.remove(model_id);
            debug!("ModelManager: removed custom model from available models");
        } else {
            // Update download status (marks predefined models as not downloaded)
            self.update_download_status()?;
            debug!("ModelManager: download status updated");
        }

        // Emit event to notify UI
        let _ = self.app_handle.emit("model-deleted", model_id);

        Ok(())
    }

    pub fn get_model_path(&self, model_id: &str) -> Result<PathBuf> {
        let model_info = self
            .get_model_info(model_id)
            .ok_or_else(|| anyhow::anyhow!("Model not found: {}", model_id))?;

        if !model_info.is_downloaded {
            return Err(anyhow::anyhow!("Model not available: {}", model_id));
        }

        // Ensure we don't return partial files/directories
        if model_info.is_downloading {
            return Err(anyhow::anyhow!(
                "Model is currently downloading: {}",
                model_id
            ));
        }

        let model_path = self.models_dir.join(&model_info.filename);
        let partial_path = self
            .models_dir
            .join(format!("{}.partial", model_info.filename));

        if (pinned::files_for(&model_info).is_some() || !partial_path.exists())
            && model_present(&model_path, &model_info.id, model_info.is_directory)
        {
            Ok(model_path)
        } else {
            anyhow::bail!("This engine is incomplete. Download it again.");
        }
    }

    pub fn cancel_download(&self, model_id: &str) -> Result<()> {
        debug!("ModelManager: cancel_download called for: {}", model_id);

        // Set the cancellation flag to stop the download loop
        {
            let flags = self.cancel_flags.lock().unwrap();
            if let Some(flag) = flags.get(model_id) {
                flag.store(true, Ordering::Relaxed);
                info!("Cancellation flag set for: {}", model_id);
            } else {
                warn!("No active download found for: {}", model_id);
            }
        }

        // Update state immediately for UI responsiveness
        {
            let mut models = self.available_models.lock().unwrap();
            if let Some(model) = models.get_mut(model_id) {
                model.is_downloading = false;
            }
        }

        // Update download status to reflect current state
        self.update_download_status()?;

        // Emit cancellation event so all UI components can clear their state
        let _ = self.app_handle.emit("model-download-cancelled", model_id);

        info!("Download cancellation initiated for: {}", model_id);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;

    fn sources(root: &Path) -> HashMap<String, ModelInfo> {
        let mut models = HashMap::new();
        pinned::register(
            &mut models,
            root,
            &["hi".into(), "en".into()],
            &["en".into()],
        )
        .unwrap();
        models
    }

    #[test]
    fn direct_sources_pin_a_revision_and_hash_every_file() {
        let temp = TempDir::new().unwrap();
        let models = sources(temp.path());
        for (id, size) in [
            ("small", 487_601_967u64),
            ("medium", 539_212_467),
            ("turbo", 1_624_555_275),
            ("large", 1_081_140_203),
            ("base-q5", 59_707_625),
            ("small-q5", 190_085_487),
            ("parakeet-tdt-0.6b-v3", 660_162_990),
        ] {
            let model = &models[id];
            let files = pinned::files_for(model).unwrap();
            let prefix = if model.is_directory {
                "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/14bad591109f9512ad41f964d38c55b3c5d4a67e/"
            } else {
                "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/"
            };
            assert_eq!(download_sizes(temp.path(), model), (size, 0, 0));
            assert_eq!(model.size_mb, size.div_ceil(1_000_000));
            assert_eq!(files.len(), if model.is_directory { 4 } else { 1 });
            for file in files {
                assert_eq!(file.url, format!("{prefix}{}", file.path));
                assert_eq!(file.sha256.len(), 64);
                assert!(file.sha256.bytes().all(|c| c.is_ascii_hexdigit()));
                if !model.is_directory {
                    assert_eq!(model.url.as_ref(), Some(&file.url));
                    assert_eq!(model.sha256.as_ref(), Some(&file.sha256));
                }
            }
        }
        assert!(!models["turbo"].supports_translation);
        assert!(pinned::files("moonshine-base").is_none());
    }

    #[test]
    fn compact_engines_are_multilingual_manual_choices_only() {
        let temp = TempDir::new().unwrap();
        let mut models = sources(temp.path());
        for id in ["small-q5", "base-q5"] {
            let model = models.get_mut(id).unwrap();
            assert!(model.supports_translation && !model.is_recommended);
            assert!(model.supported_languages.iter().any(|l| l == "hi"));
            model.is_downloaded = true;
        }
        for language in ["en", "auto", "hi"] {
            assert!(preferred_installed(models.values(), language, true).is_none());
        }
    }

    #[test]
    fn old_medium_and_custom_compact_imports_keep_their_identity() -> Result<()> {
        let temp = TempDir::new()?;
        let root = temp.path();
        let legacy = root.join("whisper-medium-q4_1.bin");
        let mut file = File::create(&legacy)?;
        file.write_all(&0x67676d6cu32.to_le_bytes())?;
        file.set_len(1024 * 1024)?;
        drop(file);
        fs::write(root.join("ggml-base-q5_1.bin"), "custom")?;
        fs::write(root.join("small-q5.bin"), "custom")?;
        let mut models = sources(root);
        ModelManager::discover_custom_whisper_models(root, &mut models)?;
        for id in ["ggml-base-q5_1", "small-q5"] {
            assert!(models[id].is_custom);
            assert!(pinned::files_for(&models[id]).is_none());
        }
        let medium = models.get_mut("medium").unwrap();
        assert_eq!(medium.filename, "whisper-medium-q4_1.bin");
        assert!(medium.sha256.is_none());
        fs::remove_file(legacy)?;
        pinned::select_medium_file(root, medium);
        assert_eq!(medium.filename, "silkscribe-ggml-medium-q5_0.bin");
        assert!(medium.sha256.is_some());
        Ok(())
    }

    #[test]
    fn parakeet_resumes_only_its_four_graph_and_vocabulary_files() -> Result<()> {
        let temp = TempDir::new()?;
        let root = temp.path();
        let models = sources(root);
        let model = &models["parakeet-tdt-0.6b-v3"];
        let staging = pinned::staging(root, model)?;
        fs::create_dir(&staging)?;
        fs::write(
            root.join(format!("{}.partial", model.filename)),
            "legacy archive",
        )?;
        for name in [
            "encoder-model.int8.onnx",
            "decoder_joint-model.int8.onnx",
            "nemo128.onnx",
            "vocab.txt",
        ] {
            fs::write(staging.join(name), "123")?;
        }
        fs::write(staging.join("unrelated"), "ignored")?;
        assert_eq!(download_sizes(root, model), (660_162_990, 12, 0));
        assert!(!model_present(&root.join(&model.filename), &model.id, true));
        Ok(())
    }

    #[test]
    fn managed_whisper_rejects_invalid_headers_and_leaves_custom_files_alone() {
        let temp = TempDir::new().unwrap();
        let path = temp.path().join("model.bin");
        fs::write(&path, b"not-a-model").unwrap();
        assert!(!model_present(&path, "small", false));
        assert!(model_present(&path, "mine", false));
        fs::write(&path, 0x67676d6cu32.to_le_bytes()).unwrap();
        assert!(!model_present(&path, "medium", false));
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(1024 * 1024)
            .unwrap();
        assert!(model_present(&path, "medium", false));
    }

    #[test]
    fn parakeet_requires_a_nonempty_frontend() {
        let temp = TempDir::new().unwrap();
        let present = || model_present(temp.path(), "parakeet-tdt-0.6b-v3", true);
        for file in [
            "encoder-model.int8.onnx",
            "decoder_joint-model.int8.onnx",
            "vocab.txt",
        ] {
            fs::write(temp.path().join(file), b"example").unwrap();
        }
        assert!(!present());
        fs::write(temp.path().join("nemo128.onnx"), b"").unwrap();
        assert!(!present());
        fs::write(temp.path().join("nemo128.onnx"), b"example").unwrap();
        assert!(present());
    }

    #[test]
    fn test_discover_custom_whisper_models() {
        let temp_dir = TempDir::new().unwrap();
        let models_dir = temp_dir.path().to_path_buf();

        // Create test .bin files
        let mut custom_file = File::create(models_dir.join("my-custom-model.bin")).unwrap();
        custom_file.write_all(b"fake model data").unwrap();

        let mut another_file = File::create(models_dir.join("whisper_medical_v2.bin")).unwrap();
        another_file.write_all(b"another fake model").unwrap();

        // Create files that should be ignored
        File::create(models_dir.join(".hidden-model.bin")).unwrap(); // Hidden file
        File::create(models_dir.join("readme.txt")).unwrap(); // Non-.bin file
        File::create(models_dir.join("ggml-small.bin")).unwrap(); // Predefined filename
        fs::create_dir(models_dir.join("some-directory.bin")).unwrap(); // Directory

        // Set up available_models with a predefined Whisper model
        let mut models = HashMap::new();
        models.insert(
            "small".to_string(),
            ModelInfo {
                id: "small".to_string(),
                name: "Whisper Small".to_string(),
                description: "Test".to_string(),
                filename: "ggml-small.bin".to_string(),
                url: Some("https://example.com".to_string()),
                sha256: None,
                size_mb: 100,
                is_downloaded: false,
                is_downloading: false,
                partial_size: 0,
                is_directory: false,
                engine_type: EngineType::Whisper,
                accuracy_score: 0.5,
                speed_score: 0.5,
                supports_translation: true,
                is_recommended: false,
                supported_languages: vec!["en".to_string()],
                supports_language_selection: true,
                is_custom: false,
            },
        );

        // Discover custom models
        ModelManager::discover_custom_whisper_models(&models_dir, &mut models).unwrap();

        // Should have discovered 2 custom models (my-custom-model and whisper_medical_v2)
        assert!(models.contains_key("my-custom-model"));
        assert!(models.contains_key("whisper_medical_v2"));

        // Verify custom model properties
        let custom = models.get("my-custom-model").unwrap();
        assert_eq!(custom.name, "My Custom Model");
        assert_eq!(custom.filename, "my-custom-model.bin");
        assert!(custom.url.is_none()); // Custom models have no URL
        assert!(custom.is_downloaded);
        assert!(custom.is_custom);
        assert_eq!(custom.accuracy_score, 0.0);
        assert_eq!(custom.speed_score, 0.0);
        assert!(custom.supported_languages.is_empty());

        // Verify underscore handling
        let medical = models.get("whisper_medical_v2").unwrap();
        assert_eq!(medical.name, "Whisper Medical V2");

        // Should NOT have discovered hidden, non-.bin, predefined, or directories
        assert!(!models.contains_key(".hidden-model"));
        assert!(!models.contains_key("readme"));
        assert!(!models.contains_key("some-directory"));
    }

    #[test]
    fn test_discover_custom_models_empty_dir() {
        let temp_dir = TempDir::new().unwrap();
        let models_dir = temp_dir.path().to_path_buf();

        let mut models = HashMap::new();
        let count_before = models.len();

        ModelManager::discover_custom_whisper_models(&models_dir, &mut models).unwrap();

        // No new models should be added
        assert_eq!(models.len(), count_before);
    }

    #[test]
    fn test_discover_custom_models_nonexistent_dir() {
        let models_dir = PathBuf::from("/nonexistent/path/that/does/not/exist");

        let mut models = HashMap::new();
        let count_before = models.len();

        // Should not error, just return Ok
        let result = ModelManager::discover_custom_whisper_models(&models_dir, &mut models);
        assert!(result.is_ok());
        assert_eq!(models.len(), count_before);
    }
}
