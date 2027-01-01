//! Public, immutable dictation weights. No token exchange or model discovery request.
//! Verify each file before a visible installation. Leave existing user files alone.
use super::{model_present, DownloadProgress, EngineType, ModelInfo};
use crate::workspace::packs::{self, Artifact};
use anyhow::{bail, Context, Result};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock,
    },
};
use tauri::{AppHandle, Emitter};

static SOURCES: LazyLock<HashMap<String, Vec<Artifact>>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../resources/dictation-models.json"))
        .expect("invalid built-in dictation manifest")
});
const PARAKEET: &str = "parakeet-tdt-0.6b-v3";
const LEGACY_MEDIUM: &str = "whisper-medium-q4_1.bin";

pub(super) fn files(id: &str) -> Option<&'static [Artifact]> {
    SOURCES.get(id).map(Vec::as_slice)
}

pub(super) fn files_for(model: &ModelInfo) -> Option<&'static [Artifact]> {
    if model.is_custom {
        return None;
    }
    files(&model.id)
}

pub(super) fn manual_only(id: &str) -> bool {
    matches!(id, "base-q5" | "small-q5")
}

// Keep user-imported files named after upstream models discoverable as custom
// engines. Only reuse filenames for previously managed downloads.
fn name_on_disk(id: &str, first: &Artifact) -> String {
    match id {
        PARAKEET => "parakeet-tdt-0.6b-v3-int8".into(),
        "medium" | "base-q5" | "small-q5" => format!("silkscribe-{}", first.path),
        _ => first.path.clone(),
    }
}

pub(super) fn register(
    models: &mut HashMap<String, ModelInfo>,
    root: &Path,
    whisper: &[String],
    parakeet: &[String],
) -> Result<()> {
    for (id, name, description, accuracy_score, speed_score) in [
        (
            "small",
            "Whisper Small",
            "Fast and fairly accurate.",
            0.60,
            0.85,
        ),
        (
            "medium",
            "Whisper Medium",
            "Good accuracy, medium speed.",
            0.75,
            0.60,
        ),
        (
            "large",
            "Whisper Large",
            "Good accuracy, but slow.",
            0.85,
            0.30,
        ),
        (
            "turbo",
            "Whisper Turbo",
            "Balanced accuracy and speed.",
            0.80,
            0.40,
        ),
        // The UI hides score bars when both are zero. These options are
        // deliberately unrated until local measurements are available.
        (
            "base-q5",
            "Whisper Base Q5_1",
            "Compact multilingual model for short dictation.",
            0.,
            0.,
        ),
        (
            "small-q5",
            "Whisper Small Q5_1",
            "A smaller download of multilingual Whisper Small.",
            0.,
            0.,
        ),
        (
            PARAKEET,
            "Parakeet V3",
            "Fast and accurate. Supports 25 European languages.",
            0.80,
            0.85,
        ),
    ] {
        // A file called e.g. small-q5.bin was a custom model with this ID
        // before the compact entries existed. Preserve its selection.
        if manual_only(id) && root.join(format!("{id}.bin")).is_file() {
            continue;
        }
        let artifacts = files(id).context("Missing dictation manifest entry")?;
        let first = artifacts.first().context("Missing dictation model file")?;
        let directory = id == PARAKEET;
        let url = if directory {
            let (base, _) = first.url.rsplit_once('/').context("Invalid model source")?;
            base.replace("/resolve/", "/tree/")
        } else {
            first.url.clone()
        };
        let mut model = ModelInfo {
            id: id.into(),
            name: name.into(),
            description: description.into(),
            filename: name_on_disk(id, first),
            url: Some(url),
            sha256: (!directory).then(|| first.sha256.clone()),
            size_mb: bytes(artifacts).div_ceil(1_000_000),
            is_downloaded: false,
            is_downloading: false,
            partial_size: 0,
            is_directory: directory,
            engine_type: if directory {
                EngineType::Parakeet
            } else {
                EngineType::Whisper
            },
            accuracy_score,
            speed_score,
            supports_translation: !directory && id != "turbo",
            is_recommended: directory,
            supported_languages: if directory { parakeet } else { whisper }.to_vec(),
            supports_language_selection: !directory,
            is_custom: false,
        };
        select_medium_file(root, &mut model);
        models.insert(id.into(), model);
    }
    Ok(())
}

pub(super) fn select_medium_file(root: &Path, model: &mut ModelInfo) {
    if model.id != "medium" {
        return;
    }
    let file = &SOURCES["medium"][0];
    let current = name_on_disk("medium", file);
    let legacy = root.join(LEGACY_MEDIUM);
    if !root.join(&current).exists() && model_present(&legacy, "medium", false) {
        model.filename = LEGACY_MEDIUM.into();
        model.sha256 = None; // Its hash is not the pinned Q5_0 hash.
        model.size_mb = legacy
            .metadata()
            .map_or(492, |m| m.len().div_ceil(1_000_000));
    } else {
        model.filename = current;
        model.sha256 = Some(file.sha256.clone());
        model.size_mb = file.bytes.div_ceil(1_000_000);
    }
}

pub(super) fn bytes(artifacts: &[Artifact]) -> u64 {
    artifacts.iter().map(|f| f.bytes).sum()
}

pub(super) fn staging(root: &Path, model: &ModelInfo) -> Result<PathBuf> {
    packs::checked_child(root, &format!(".{}.download", model.filename))
}

pub(super) fn partial(root: &Path, model: &ModelInfo, files: &[Artifact]) -> u64 {
    staging(root, model).map_or(0, |dir| packs::staged_bytes(&dir, files))
}

pub(super) async fn install(
    app: &AppHandle,
    root: &Path,
    model: &ModelInfo,
    files: &[Artifact],
    cancelled: &AtomicBool,
) -> Result<()> {
    let temp = staging(root, model)?;
    packs::checked_child(root, &model.filename)?;
    fs::create_dir_all(&temp)?;
    packs::download_artifacts(&temp, files, 0, cancelled, |downloaded, total, _| {
        let _ = app.emit(
            "model-download-progress",
            DownloadProgress {
                model_id: model.id.clone(),
                downloaded,
                total,
                percentage: 100.0 * downloaded as f64 / total as f64,
            },
        );
    })
    .await
    .map_err(|error| {
        // A redirected CDN URL may contain a short-lived signature. Never
        // include it in the application's failure event or logs.
        match error.downcast::<reqwest::Error>() {
            Ok(http) => anyhow::Error::new(http.without_url()),
            Err(other) => other,
        }
    })?;
    if cancelled.load(Ordering::Relaxed) {
        bail!("Download paused. Resume anytime.");
    }
    activate(root, model, files)
}

fn activate(root: &Path, model: &ModelInfo, files: &[Artifact]) -> Result<()> {
    let temp = staging(root, model)?;
    let dest = packs::checked_child(root, &model.filename)?;
    let first = files.first().context("Missing model artifact")?;
    if model.filename != name_on_disk(&model.id, first) {
        bail!("Model destination changed. Try again.");
    }
    for file in files {
        let metadata = packs::checked_child(&temp, &file.path)?.metadata()?;
        if !metadata.is_file() || metadata.len() != file.bytes {
            bail!("Incomplete engine files. Download the model again.");
        }
    }
    let candidate = if model.is_directory {
        if fs::read_dir(&temp)?.count() != files.len() {
            bail!("Unexpected files in the model download folder.");
        }
        temp.clone()
    } else {
        temp.join(&first.path)
    };
    if !model_present(&candidate, &model.id, model.is_directory) {
        bail!("The downloaded files are incompatible with this engine.");
    }
    if model.is_directory {
        packs::activate(root, &model.filename, &temp)?;
    } else {
        fs::rename(candidate, dest)?;
        let _ = fs::remove_dir(temp);
    }
    Ok(())
}
