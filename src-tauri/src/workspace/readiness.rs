use super::{packs, types::JobOptions, worker};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::Arc;
use tauri::Manager;
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct ReadinessIssue {
    pub capability: String,
    pub model: String,
    pub code: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct WorkflowAssessment {
    pub can_process: bool,
    pub issues: Vec<ReadinessIssue>,
    pub languages: Vec<String>,
    pub timing: String,
    pub transcription_model: String,
    pub available_memory_bytes: u64,
    pub notes_observation: Option<super::memory::MemoryObservation>,
}
pub const ALIGNED_LANGUAGES: &[&str] = &[
    "Chinese",
    "English",
    "Cantonese",
    "French",
    "German",
    "Italian",
    "Japanese",
    "Korean",
    "Portuguese",
    "Russian",
    "Spanish",
];
pub const QWEN_LANGUAGES: &[&str] = &[
    "Chinese",
    "English",
    "Cantonese",
    "Arabic",
    "German",
    "French",
    "Spanish",
    "Portuguese",
    "Indonesian",
    "Italian",
    "Korean",
    "Russian",
    "Thai",
    "Vietnamese",
    "Japanese",
    "Turkish",
    "Hindi",
    "Malay",
    "Dutch",
    "Swedish",
    "Danish",
    "Finnish",
    "Polish",
    "Czech",
    "Filipino",
    "Persian",
    "Greek",
    "Hungarian",
    "Macedonian",
    "Romanian",
];
pub fn transcription_model(options: &JobOptions) -> &str {
    if options.model == "qwen3-asr"
        && options.language != "auto"
        && !ALIGNED_LANGUAGES.contains(&qwen_language(&options.language))
    {
        "large"
    } else {
        &options.model
    }
}
pub fn qwen_language(language: &str) -> &str {
    QWEN_LANGUAGES
        .iter()
        .copied()
        .find(|name| super::language_code(name) == super::language_code(language))
        .unwrap_or(language)
}
fn processing_languages(model: &str, native_languages: Vec<String>) -> Vec<String> {
    if model == "qwen3-asr" {
        QWEN_LANGUAGES.iter().map(|s| s.to_string()).collect()
    } else {
        native_languages
    }
}
pub fn assess(app: &tauri::AppHandle, options: &JobOptions) -> anyhow::Result<WorkflowAssessment> {
    assess_steps(
        app,
        options,
        true,
        options.speakers,
        options.notes_model.is_some(),
    )
}
/// Run before copying an import, on a blocking worker. Native-only workflows
/// do not depend on either premium runtime and must remain available elsewhere.
pub fn verify_runtimes(
    app: &tauri::AppHandle,
    options: &JobOptions,
    cancelled: &std::sync::atomic::AtomicBool,
) -> anyhow::Result<()> {
    if super::hinglish::supported(&options.model) {
        super::hinglish::verify_runtime(app, &options.model)?;
        worker::health_cancellable(app, "translation", cancelled)?;
        if options.model != "indic-flex" {
            worker::health_cancellable(app, "hinglish", cancelled)?;
        }
    } else if needs_speech_runtime(options) {
        if options.speakers {
            worker::named_binary(app, "MeetingCore")?;
        }
        if transcription_model(options) != "qwen3-asr" {
            if options.notes_model.is_some() {
                worker::health_cancellable(app, "notes", cancelled)?;
            }
            return Ok(());
        }
        worker::health_cancellable(app, "speech", cancelled)?;
    }
    if options.notes_model.is_some() {
        worker::health_cancellable(app, "notes", cancelled)?;
    }
    Ok(())
}
fn needs_speech_runtime(options: &JobOptions) -> bool {
    transcription_model(options) == "qwen3-asr" || options.speakers
}
pub fn assess_steps(
    app: &tauri::AppHandle,
    options: &JobOptions,
    transcription: bool,
    speakers: bool,
    notes: bool,
) -> anyhow::Result<WorkflowAssessment> {
    let catalog = packs::catalog(app)?;
    let mut issues = Vec::new();
    let mut check = |id: &str, capability: &str| match catalog.iter().find(|p| p.id == id) {
        Some(pack) if pack.installed => (),
        Some(pack) => issues.push(ReadinessIssue {
            capability: capability.into(),
            model: id.into(),
            code: if pack.artifacts.is_empty() {
                "unpublished"
            } else {
                "download"
            }
            .into(),
        }),
        None => issues.push(ReadinessIssue {
            capability: capability.into(),
            model: id.into(),
            code: "unavailable".into(),
        }),
    };
    let speech_model = transcription_model(options);
    if transcription && speech_model == "qwen3-asr" {
        check("qwen3-asr", "transcription");
        check("qwen3-aligner", "transcription");
    }
    let hinglish = super::hinglish::supported(speech_model);
    let speaker_pack = options.speaker_model.unwrap_or_default().pack();
    if hinglish && transcription {
        check(speech_model, "transcription");
        check("indic-mt", "transcription");
    }
    if speakers || (hinglish && transcription) {
        check(speaker_pack, "speakers");
    }
    if notes {
        if let Some(id) = &options.notes_model {
            check(id, "notes");
        }
    }
    let models = app.state::<Arc<crate::managers::model::ModelManager>>();
    let selected = if speech_model == "native" {
        crate::settings::get_settings(app).selected_model
    } else {
        speech_model.into()
    };
    let native_info = models.get_model_info(&selected);
    let languages = processing_languages(
        speech_model,
        native_info
            .as_ref()
            .map(|m| m.supported_languages.clone())
            .unwrap_or_default(),
    );
    if transcription
        && !hinglish
        && selected != "qwen3-asr"
        && models.get_model_path(&selected).is_err()
    {
        issues.push(ReadinessIssue {
            capability: "transcription".into(),
            model: selected.clone(),
            code: "native_download".into(),
        });
    }
    // Automatic Qwen detection may need Whisper when the detected language cannot
    // be aligned. Prepare that dependency up front, never fetch during inference.
    if transcription
        && selected == "qwen3-asr"
        && options.language == "auto"
        && models.get_model_path("large").is_err()
    {
        issues.push(ReadinessIssue {
            capability: "transcription".into(),
            model: "Whisper large-v3".into(),
            code: "fallback_download".into(),
        });
    }
    if transcription
        && options.language != "auto"
        && ((!languages.is_empty()
            && !languages.contains(&options.language)
            && !languages
                .iter()
                .any(|l| super::language_code(l) == super::language_code(&options.language)))
            || (!hinglish
                && super::language_code(&options.language) == "hi"
                && native_info
                    .as_ref()
                    .is_some_and(|m| !m.supports_translation)))
    {
        issues.push(ReadinessIssue {
            capability: "transcription".into(),
            model: options.language.clone(),
            code: "language".into(),
        });
    }
    if hinglish && transcription && super::hinglish::verify_runtime(app, speech_model).is_err() {
        issues.push(ReadinessIssue {
            capability: "speech".into(),
            model: speech_model.into(),
            code: "runtime".into(),
        });
    }
    if !hinglish
        && ((transcription && speech_model == "qwen3-asr" && worker::binary(app, false).is_err())
            || (speakers && worker::named_binary(app, "MeetingCore").is_err()))
    {
        issues.push(ReadinessIssue {
            capability: "speech".into(),
            model: String::new(),
            code: "runtime".into(),
        });
    }
    if notes && worker::binary(app, true).is_err() {
        issues.push(ReadinessIssue {
            capability: "notes".into(),
            model: String::new(),
            code: "runtime".into(),
        });
    }
    let available_memory_bytes = super::memory::available();
    let pack = |id: &str| packs::path_from_catalog(app, &catalog, id).ok();
    let root = crate::portable::app_data_dir(app)?;
    let mut budget = |id: &str, worker: &str, companion: Option<&str>, capability: &str| {
        let (Some(model), Ok(runtime)) = (pack(id), worker::named_binary(app, worker)) else {
            return;
        };
        let other = companion.and_then(pack);
        let estimate = super::memory::estimate(&root, &model, &runtime, other.as_deref());
        if super::memory::admit(estimate.as_ref(), available_memory_bytes).is_err() {
            issues.push(ReadinessIssue {
                capability: capability.into(),
                model: id.into(),
                code: "memory".into(),
            });
        }
    };
    if speakers || (transcription && hinglish) {
        budget(speaker_pack, "MeetingCore", None, "speakers");
    }
    if transcription && hinglish {
        if speech_model == "indic-flex" {
            budget(
                "indic-flex",
                "MeetingCore",
                Some("indic-flex-kv"),
                "transcription",
            );
        } else {
            budget(speech_model, "hinglish-worker", None, "transcription");
        }
        budget("indic-mt", "translation-worker", None, "transcription");
    } else if transcription && speech_model == "qwen3-asr" {
        budget(
            speech_model,
            "speech-worker",
            Some("qwen3-aligner"),
            "transcription",
        );
    }
    let notes_paths = options
        .notes_model
        .as_ref()
        .and_then(|id| Some((pack(id)?, worker::binary(app, true).ok()?)));
    let notes_observation = notes_paths
        .as_ref()
        .and_then(|(model, runtime)| super::memory::observation(&root, model, runtime));
    let estimate = notes_observation.clone().or_else(|| {
        notes_paths
            .as_ref()
            .and_then(|(model, _)| super::memory::cold_estimate(model))
    });
    if notes
        && super::memory::admit(estimate.as_ref(), available_memory_bytes).is_err()
        && !notes_paths
            .as_ref()
            .is_some_and(|(model, runtime)| worker::resident(runtime, model))
    {
        issues.push(ReadinessIssue {
            capability: "notes".into(),
            model: options.notes_model.clone().unwrap_or_default(),
            code: "memory".into(),
        });
    }
    Ok(WorkflowAssessment {
        can_process: issues.is_empty(),
        issues,
        languages,
        available_memory_bytes,
        notes_observation,
        timing: if speech_model == "qwen3-asr" {
            if options.language == "auto" {
                "aligned_or_segments"
            } else {
                "aligned"
            }
        } else {
            "segments"
        }
        .into(),
        transcription_model: selected,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn speaker_preset_survives_round_trip_and_requires_a_matching_runtime() {
        use super::super::types::SpeakerModel;
        use serde_json::json;
        let mut legacy =
            json!({"model":"indic-flex","language":"auto","speakers":true,"notes_model":null});
        let options: JobOptions = serde_json::from_value(legacy.clone()).unwrap();
        let fast = options.speaker_model.unwrap_or_default();
        assert_eq!(fast.pack(), "nemotron-3");
        assert_eq!(fast.preset(), "fast128");
        assert!(fast.turns(json!({"turns":[]})).is_ok());
        legacy["speaker_model"] = json!("nemotron-3-offline");
        let options: JobOptions = serde_json::from_value(legacy.clone()).unwrap();
        let model = options.speaker_model.unwrap();
        assert_eq!(model, SpeakerModel::Offline);
        assert_eq!(model.pack(), "nemotron-3-offline");
        assert_eq!(model.preset(), "offline");
        assert_eq!(
            serde_json::to_value(options).unwrap()["speaker_model"],
            legacy["speaker_model"]
        );
        assert!(model.turns(json!({"turns":[]})).is_err());
        assert!(model.turns(json!({"turns":[],"preset":"fast128"})).is_err());
        assert!(model.turns(json!({"turns":[],"preset":"offline"})).is_ok());
        legacy["speaker_model"] = json!("unverified");
        assert!(serde_json::from_value::<JobOptions>(legacy).is_err());
    }

    #[test]
    fn native_imports_do_not_require_premium_speech_runtime() {
        let mut options = JobOptions {
            model: "large".into(),
            speakers: false,
            ..JobOptions::default()
        };
        assert!(!needs_speech_runtime(&options));
        options.model = "qwen3-asr".into();
        options.language = "Arabic".into();
        assert!(!needs_speech_runtime(&options));
        options.speakers = true;
        assert!(needs_speech_runtime(&options));
        options.speakers = false;
        options.language = "English".into();
        assert!(needs_speech_runtime(&options));
    }
    #[test]
    fn fallback_validates_against_the_selected_engines_languages() {
        let mut options = JobOptions {
            language: "Welsh".into(),
            ..JobOptions::default()
        };
        let model = transcription_model(&options);
        assert_eq!(model, "large");
        assert_eq!(processing_languages(model, vec!["cy".into()]), vec!["cy"]);
        assert!(!processing_languages("qwen3-asr", vec!["cy".into()]).contains(&"cy".into()));
        options.language = "en".into();
        assert_eq!(transcription_model(&options), "qwen3-asr");
        assert_eq!(qwen_language("en"), "English");
        assert_eq!(qwen_language("zh-Hant"), "Chinese");
    }
    #[test]
    fn explicit_language_selects_real_timestamp_capability() {
        let mut options = JobOptions {
            language: "English".into(),
            ..JobOptions::default()
        };
        assert_eq!(transcription_model(&options), "qwen3-asr");
        options.language = "Arabic".into();
        assert_eq!(transcription_model(&options), "large");
        options.language = "auto".into();
        assert_eq!(transcription_model(&options), "qwen3-asr");
        options.model = "native".into();
        assert_eq!(transcription_model(&options), "native");
        for language in ALIGNED_LANGUAGES {
            assert!(QWEN_LANGUAGES.contains(language));
        }
    }
}
