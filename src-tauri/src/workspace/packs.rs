use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use specta::Type;
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};
use tauri::{Emitter, Manager};
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct Artifact {
    pub path: String,
    pub url: String,
    pub sha256: String,
    pub bytes: u64,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct ModelPack {
    pub id: String,
    pub name: String,
    pub purpose: String,
    pub revision: String,
    pub license: String,
    pub languages: Vec<String>,
    pub artifacts: Vec<Artifact>,
    pub minimum_memory_gb: u32,
    #[serde(default)]
    pub installed: bool,
    // Staged bytes are a progress estimate until the installer verifies hashes.
    #[serde(default)]
    pub staged_bytes: u64,
}
pub fn valid_relative(path: &str) -> bool {
    !path.is_empty()
        && Path::new(path)
            .components()
            .all(|c| matches!(c, std::path::Component::Normal(_)))
        && !path.contains('\\')
}
// Serialize the two directory renames with catalog reads and removal. After
// an interrupted swap, recover the old installation before exposing the pack.
static ACTIVATION: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub(crate) fn checked_child(root: &Path, relative: &str) -> Result<PathBuf> {
    if !valid_relative(relative) {
        bail!("Invalid model artifact path");
    }
    if root.symlink_metadata().is_ok_and(|m| m.is_symlink()) {
        bail!("Model storage contains a symbolic link");
    }
    let mut path = root.to_owned();
    for part in Path::new(relative).components() {
        path.push(part);
        match path.symlink_metadata() {
            Ok(m) if m.file_type().is_symlink() => bail!("Model storage contains a symbolic link"),
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.into()),
            _ => (),
        }
    }
    Ok(path)
}

fn recover(root: &Path, id: &str) -> Result<()> {
    let previous = checked_child(root, &format!(".{id}.previous"))?;
    let dest = checked_child(root, id)?;
    if !dest.exists() && previous.is_dir() {
        std::fs::rename(previous, dest)?;
    }
    Ok(())
}

pub(crate) fn activate(root: &Path, id: &str, temp: &Path) -> Result<()> {
    let _lock = ACTIVATION
        .lock()
        .map_err(|_| anyhow::anyhow!("Model storage is unavailable. Restart SilkScribe."))?;
    recover(root, id)?;
    let dest = root.join(id);
    let previous = root.join(format!(".{id}.previous"));
    if previous.exists() {
        std::fs::remove_dir_all(&previous)?;
    }
    if dest.exists() {
        std::fs::rename(&dest, &previous)?;
    }
    if let Err(error) = std::fs::rename(temp, &dest) {
        recover(root, id)?;
        return Err(error.into());
    }
    if previous.exists() {
        std::fs::remove_dir_all(previous)?;
    }
    Ok(())
}

pub(super) fn remove(root: &Path, id: &str) -> Result<()> {
    let _lock = ACTIVATION
        .lock()
        .map_err(|_| anyhow::anyhow!("Model storage is unavailable. Restart SilkScribe."))?;
    // Remove the backup first. A crash during removal cannot resurrect it.
    for entry in [
        format!(".{id}.previous"),
        format!(".{id}.download"),
        id.to_owned(),
    ] {
        let path = checked_child(root, &entry)?;
        if path.exists() {
            std::fs::remove_dir_all(path)?;
        }
    }
    Ok(())
}

fn resume_response(
    status: reqwest::StatusCode,
    range: Option<&str>,
    offset: u64,
    bytes: u64,
) -> Result<bool> {
    match status {
        reqwest::StatusCode::OK => Ok(false),
        reqwest::StatusCode::PARTIAL_CONTENT
            if offset < bytes
                && range == Some(format!("bytes {offset}-{}/{bytes}", bytes - 1).as_str()) =>
        {
            Ok(offset > 0)
        }
        _ => bail!("Invalid resumed download range"),
    }
}

pub(crate) fn staged_bytes(temp: &Path, files: &[Artifact]) -> u64 {
    if !temp.is_dir() {
        return 0;
    }
    files
        .iter()
        .filter_map(|artifact| {
            let file = checked_child(temp, &artifact.path).ok()?.metadata().ok()?;
            (file.is_file() && file.len() <= artifact.bytes).then_some(file.len())
        })
        .sum()
}

// Only the exclusive installer cleans staging. Catalog reads never delete
// files. Reclaim oversized remnants before measuring available space, so
// they cannot prevent their own replacement on a near-full disk.
fn prepare_staging(temp: &Path, files: &[Artifact]) -> Result<u64> {
    let mut existing = 0;
    for artifact in files {
        if !valid_relative(&artifact.path)
            || artifact.path == "installed.json"
            || artifact.sha256.len() != 64
            || !artifact.url.starts_with("https://")
        {
            bail!("Invalid model artifact manifest");
        }
        let path = checked_child(temp, &artifact.path)?;
        match path.metadata() {
            Ok(meta) if !meta.is_file() => bail!("Invalid staged model file"),
            Ok(meta) if meta.len() > artifact.bytes => std::fs::remove_file(path)?,
            Ok(meta) => existing += meta.len(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(e.into()),
        }
    }
    Ok(existing)
}

pub fn catalog(app: &tauri::AppHandle) -> Result<Vec<ModelPack>> {
    let path = app.path().resolve(
        "resources/local-models.json",
        tauri::path::BaseDirectory::Resource,
    )?;
    let mut packs: Vec<ModelPack> = serde_json::from_slice(&std::fs::read(path)?)?;
    let root = crate::portable::app_data_dir(app)?.join("local-models");
    let _lock = ACTIVATION
        .lock()
        .map_err(|_| anyhow::anyhow!("Model storage is unavailable. Restart SilkScribe."))?;
    for pack in &mut packs {
        if !valid_relative(&pack.id) || pack.id.contains('/') {
            bail!("Invalid model pack identifier");
        }
        // A damaged pack must not hide healthy, unrelated engines.
        pack.installed = recover(&root, &pack.id)
            .and_then(|_| checked_child(&root.join(&pack.id), "installed.json"))
            .ok()
            .and_then(|path| std::fs::read(path).ok())
            .and_then(|s| serde_json::from_slice::<ModelPack>(&s).ok())
            .is_some_and(|p| {
                p.id == pack.id
                    && p.revision == pack.revision
                    && !p.artifacts.is_empty()
                    && p.artifacts.len() == pack.artifacts.len()
                    && p.artifacts
                        .iter()
                        .zip(&pack.artifacts)
                        .all(|(installed, expected)| {
                            installed.path == expected.path
                                && installed.sha256 == expected.sha256
                                && installed.bytes == expected.bytes
                                && valid_relative(&expected.path)
                                && checked_child(&root.join(&pack.id), &expected.path).is_ok_and(
                                    |file| {
                                        file.metadata()
                                            .is_ok_and(|m| m.is_file() && m.len() == expected.bytes)
                                    },
                                )
                        })
            });
        // During repair, a same-size damaged installation can still have
        // a valid marker. Its paused replacement lives in staging as usual.
        pack.staged_bytes = checked_child(&root, &format!(".{}.download", pack.id))
            .map(|temp| staged_bytes(&temp, &pack.artifacts))
            .unwrap_or(0);
    }
    Ok(packs)
}
pub fn model_path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf> {
    let packs = catalog(app)?;
    path_from_catalog(app, &packs, id)
}

/// Reuse one checked inventory for all the dependencies of a job. A full
/// inventory stats every artifact in every installed pack.
pub(super) fn path_from_catalog(
    app: &tauri::AppHandle,
    packs: &[ModelPack],
    id: &str,
) -> Result<PathBuf> {
    let pack = packs
        .iter()
        .find(|p| p.id == id)
        .context("Unknown engine.")?;
    if !pack.installed {
        bail!(
            "Download {} in Settings under Engines or Meetings & notes first.",
            pack.name
        );
    }
    Ok(crate::portable::app_data_dir(app)?
        .join("local-models")
        .join(id))
}
// Keep the same request future alive across polls. Dropping it on pause
// cancels even an idle connection without waiting for the network timeout.
async fn cancellable<F: std::future::Future>(
    future: F,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<F::Output> {
    let mut pending = std::pin::pin!(future);
    loop {
        if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
            bail!("Download paused. Resume anytime.");
        }
        if let Ok(result) =
            tokio::time::timeout(std::time::Duration::from_millis(250), pending.as_mut()).await
        {
            return Ok(result);
        }
    }
}

pub async fn install(
    app: tauri::AppHandle,
    id: String,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<()> {
    let pack = catalog(&app)?
        .into_iter()
        .find(|p| p.id == id)
        .context("Unknown engine.")?;
    if pack.artifacts.is_empty() {
        log::warn!(
            "Model pack {} has no artifacts. Publish the generated model manifest with its download URLs first.",
            pack.id
        );
        bail!("This engine isn't available for download yet.");
    }
    let added_engine = super::engines::install(&app, &pack, cancelled).await?;
    if added_engine > 0 && pack.installed && pack.staged_bytes == 0 {
        return Ok(());
    }
    let root = crate::portable::app_data_dir(&app)?.join("local-models");
    std::fs::create_dir_all(&root)?;
    let temp = checked_child(&root, &format!(".{}.download", pack.id))?;
    std::fs::create_dir_all(&temp)?;
    download(
        &app,
        &id,
        &temp,
        &pack.artifacts,
        TransferStage::Model {
            engine: added_engine,
        },
        cancelled,
    )
    .await?;
    // The committed metadata must not vary with the number of download attempts.
    let mut pack = pack;
    pack.staged_bytes = 0;
    let marker = checked_child(&temp, "installed.json")?;
    let file = std::fs::File::create(marker)?;
    serde_json::to_writer_pretty(&file, &pack)?;
    file.sync_all()?;
    drop(file);
    activate(&root, &pack.id, &temp)
}

pub(super) enum TransferStage {
    Engine {
        reserve: u64,
        model: u64,
        staged: u64,
    },
    Model {
        engine: u64,
    },
}

impl TransferStage {
    // The model may already be partially staged when a shared engine changes.
    fn combined(&self, downloaded: u64, total: u64) -> (u64, u64, &'static str) {
        match self {
            Self::Engine { model, staged, .. } => {
                (downloaded + staged.min(model), total + model, "engine")
            }
            Self::Model { engine } => (downloaded + engine, total + engine, "model"),
        }
    }
}

#[test]
fn transfer_carries_engine_and_resumed_model_bytes_across_phases() {
    let engine = TransferStage::Engine {
        reserve: 100,
        model: 775,
        staged: 147,
    };
    let model = TransferStage::Model { engine: 39 };
    assert_eq!(engine.combined(39, 39), (186, 814, "engine"));
    assert_eq!(model.combined(147, 775), (186, 814, "model"));
    assert_eq!(model.combined(775, 775), (814, 814, "model"));
}

pub(super) async fn download(
    app: &tauri::AppHandle,
    id: &str,
    temp: &Path,
    files: &[Artifact],
    stage: TransferStage,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<()> {
    let extra_space = match &stage {
        TransferStage::Engine { reserve, .. } => *reserve,
        TransferStage::Model { .. } => 0,
    };
    download_artifacts(temp, files, extra_space, cancelled, |downloaded, total, verifying| {
        let (downloaded, total, phase) = stage.combined(downloaded, total);
        let _ = app.emit(
            "workspace-download",
            serde_json::json!({"id":id,"downloaded":downloaded,"total":total,"verifying":verifying,"phase":phase}),
        );
    }).await
}

// Dictation and meeting packs use the same range checks and file verification.
// Callers own progress events and only promote the staging area after success.
pub(crate) async fn download_artifacts(
    temp: &Path,
    files: &[Artifact],
    extra_space: u64,
    cancelled: &std::sync::atomic::AtomicBool,
    report: impl Fn(u64, u64, bool),
) -> Result<()> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .timeout(std::time::Duration::from_secs(1800))
        .build()?;
    let total = files.iter().map(|a| a.bytes).sum::<u64>();
    let existing = prepare_staging(temp, files)?;
    if fs4::available_space(temp)?
        < total.saturating_sub(existing) + extra_space + 512 * 1024 * 1024
    {
        bail!("Not enough disk space. Free some up and try again — your progress is saved.");
    }

    // Publish at most eight chunk updates a second across the entire pack.
    // Keep resumed bytes in the total, even in later artifacts. Verification
    // gets a separate status so a long hash pass doesn't look stalled.
    let mut downloaded = existing;
    let mut last_progress: Option<std::time::Instant> = None;
    report(existing, total, false);
    for (index, artifact) in files.iter().enumerate() {
        if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
            bail!("Download paused. Resume anytime.");
        }
        let path = checked_child(temp, &artifact.path)?;
        std::fs::create_dir_all(path.parent().context("Invalid model storage path")?)?;
        let mut offset = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if offset > artifact.bytes {
            std::fs::remove_file(&path)?;
            offset = 0;
        }
        if offset < artifact.bytes {
            let mut request = client.get(&artifact.url);
            if offset > 0 {
                request = request.header(reqwest::header::RANGE, format!("bytes={offset}-"));
            }
            let mut response = cancellable(request.send(), cancelled)
                .await??
                .error_for_status()?;
            let append = resume_response(
                response.status(),
                response
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|h| h.to_str().ok()),
                offset,
                artifact.bytes,
            )?;
            if !append {
                downloaded = downloaded.saturating_sub(offset);
                offset = 0;
            }
            let mut file = std::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .append(append)
                .truncate(!append)
                .open(&path)?;
            while let Some(chunk) = cancellable(response.chunk(), cancelled).await?? {
                if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
                    file.sync_all()?;
                    bail!("Download paused. Resume anytime.");
                }
                if chunk.len() as u64 > artifact.bytes.saturating_sub(offset) {
                    bail!("Model download exceeds its manifest size");
                }
                file.write_all(&chunk)?;
                offset += chunk.len() as u64;
                downloaded += chunk.len() as u64;
                if downloaded < total
                    && last_progress
                        .is_none_or(|time| time.elapsed() >= std::time::Duration::from_millis(125))
                {
                    report(downloaded, total, false);
                    last_progress = Some(std::time::Instant::now());
                }
            }
            file.sync_all()?;
        }
        if artifact.bytes >= 8 * 1024 * 1024 || index + 1 == files.len() {
            report(downloaded, total, true);
            last_progress = None;
        }
        if offset < artifact.bytes {
            bail!("The download ended early. Resume to finish downloading.");
        }
        let mut file = std::fs::File::open(&path)?;
        let mut hash = Sha256::new();
        let mut buffer = vec![0u8; 65536];
        let mut verified = 0u64;
        loop {
            if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
                bail!("Download paused. Resume anytime.");
            }
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
            verified += n as u64;
            if verified.is_multiple_of(4 * 1024 * 1024) {
                tokio::task::yield_now().await;
            }
        }
        if verified != artifact.bytes
            || format!("{:x}", hash.finalize()) != artifact.sha256.to_lowercase()
        {
            std::fs::remove_file(&path)?;
            bail!("The download was damaged. Try again.");
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fully_staged_artifacts_are_reverified_offline_and_cancellable() -> Result<()> {
        use std::sync::atomic::AtomicBool;
        let temp = tempfile::tempdir()?;
        let path = temp.path().join("weights");
        let files = [Artifact {
            path: "weights".into(),
            bytes: 4,
            url: "https://example.invalid/weights".into(),
            sha256: format!("{:x}", Sha256::digest(b"good")),
        }];
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()?;
        let verify = |paused| {
            runtime.block_on(download_artifacts(
                temp.path(),
                &files,
                0,
                &AtomicBool::new(paused),
                |n, total, _| {
                    assert_eq!((n, total), (4, 4));
                },
            ))
        };
        std::fs::write(&path, b"good")?;
        assert!(verify(true).unwrap_err().to_string().contains("paused"));
        verify(false)?;
        std::fs::write(&path, b"fail")?;
        assert!(verify(false).unwrap_err().to_string().contains("damaged"));
        assert!(!path.exists());
        Ok(())
    }

    #[test]
    fn staged_progress_counts_only_resumable_regular_files() {
        let dir = tempfile::tempdir().unwrap();
        let artifact = |path: &str| Artifact {
            path: path.into(),
            bytes: 5,
            url: String::new(),
            sha256: String::new(),
        };
        std::fs::write(dir.path().join("part"), b"123").unwrap();
        std::fs::write(dir.path().join("done"), b"12345").unwrap();
        std::fs::write(dir.path().join("invalid"), b"123456").unwrap();
        assert_eq!(
            staged_bytes(
                dir.path(),
                &[
                    artifact("part"),
                    artifact("done"),
                    artifact("invalid"),
                    artifact("absent")
                ]
            ),
            8
        );
    }

    #[test]
    fn installer_reclaims_oversized_files_before_computing_free_space() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path();
        let files = ["part", "stale", "missing"].map(|name| Artifact {
            path: name.into(),
            bytes: 5,
            url: "https://example.invalid/model".into(),
            sha256: "0".repeat(64),
        });
        std::fs::write(path.join("part"), b"123")?;
        std::fs::write(path.join("stale"), b"123456")?;
        assert_eq!(staged_bytes(path, &files), 3);
        assert!(path.join("stale").exists());
        assert_eq!(prepare_staging(path, &files)?, 3);
        assert!(!path.join("stale").exists());
        assert_eq!(std::fs::read(path.join("part"))?, b"123");
        Ok(())
    }

    #[test]
    fn stalled_connections_are_pausable() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap();
        runtime.block_on(async {
            let cancelled = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            let signal = cancelled.clone();
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                signal.store(true, std::sync::atomic::Ordering::Relaxed);
            });
            let stalled = cancellable(std::future::pending::<()>(), &cancelled);
            let err = tokio::time::timeout(std::time::Duration::from_secs(2), stalled)
                .await
                .unwrap()
                .unwrap_err();
            assert!(err.to_string().contains("paused"));
        });
    }
    #[test]
    fn validate_full_resumed_range_or_restart_from_zero() {
        use reqwest::StatusCode as S;
        assert!(!resume_response(S::OK, None, 3, 8).unwrap());
        assert!(resume_response(S::PARTIAL_CONTENT, Some("bytes 3-7/8"), 3, 8).unwrap());
        for header in ["bytes 3-7/9", "bytes 3-6/8", "bytes 2-7/8", "bytes 3-7/*"] {
            assert!(resume_response(S::PARTIAL_CONTENT, Some(header), 3, 8).is_err());
        }
        assert!(resume_response(S::PARTIAL_CONTENT, None, 0, 8).is_err());
    }

    #[test]
    fn interrupted_pack_switch_and_failed_repair_keep_last_good_revision() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let backup = root.join(".flex.previous");
        let staging = root.join(".flex.download");
        let marker = root.join("flex/installed.json");
        std::fs::create_dir(&backup).unwrap();
        std::fs::write(backup.join("installed.json"), "old").unwrap();
        recover(root, "flex").unwrap();
        assert_eq!(std::fs::read_to_string(&marker).unwrap(), "old");
        assert!(activate(root, "flex", &staging).is_err());
        assert_eq!(std::fs::read_to_string(&marker).unwrap(), "old");
        std::fs::create_dir(&staging).unwrap();
        std::fs::write(staging.join("installed.json"), "new").unwrap();
        activate(root, "flex", &staging).unwrap();
        assert_eq!(std::fs::read_to_string(marker).unwrap(), "new");
        std::fs::create_dir(&backup).unwrap();
        std::fs::create_dir(&staging).unwrap();
        std::fs::write(staging.join("weights"), "partial").unwrap();
        remove(root, "flex").unwrap();
        assert!(!staging.exists());
        recover(root, "flex").unwrap();
        assert!(!root.join("flex").exists());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_linked_artifacts_and_directories() {
        let tmp = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(tmp.path(), tmp.path().join("linked")).unwrap();
        assert!(checked_child(tmp.path(), "linked/weights").is_err());
        assert!(checked_child(tmp.path(), "linked").is_err());
        let linked = tmp.path().join("linked");
        assert!(checked_child(&linked, "weights").is_err());
        assert!(recover(&linked, "any").is_err());
        assert!(remove(&linked, "any").is_err());
    }

    #[test]
    fn confines_artifact_paths() {
        for p in ["../weights", "/tmp/x", "weights/../../x", "a\\b", ""] {
            assert!(!valid_relative(p));
        }
        assert!(valid_relative("embedding/model.safetensors"));
    }
}

#[derive(Serialize, specta::Type)]
pub struct PackVerification {
    pub valid: bool,
    pub damaged: Vec<String>,
}
pub fn verify_at(root: &Path, pack: &ModelPack) -> Result<PackVerification> {
    let mut damaged = Vec::new();
    for artifact in &pack.artifacts {
        if !valid_relative(&artifact.path) {
            bail!("Invalid model artifact path");
        }
        let valid = (|| -> Result<bool> {
            let mut file = std::fs::File::open(checked_child(root, &artifact.path)?)?;
            if file.metadata()?.len() != artifact.bytes {
                return Ok(false);
            }
            let mut hash = Sha256::new();
            let mut buffer = [0u8; 65536];
            loop {
                let n = file.read(&mut buffer)?;
                if n == 0 {
                    break;
                }
                hash.update(&buffer[..n]);
            }
            Ok(format!("{:x}", hash.finalize()) == artifact.sha256.to_lowercase())
        })()
        .unwrap_or(false);
        if !valid {
            damaged.push(artifact.path.clone());
        }
    }
    Ok(PackVerification {
        valid: !pack.artifacts.is_empty() && damaged.is_empty(),
        damaged,
    })
}
#[cfg(test)]
mod verification_tests {
    use super::*;
    #[test]
    fn same_size_corruption_fails_verification() {
        let dir = tempfile::tempdir().unwrap();
        let artifact = Artifact {
            path: "model.bin".into(),
            url: "https://example.test/model.bin".into(),
            sha256: format!("{:x}", Sha256::digest(b"good")),
            bytes: 4,
        };
        let pack = ModelPack {
            id: "test".into(),
            name: "Test".into(),
            purpose: "notes".into(),
            revision: "one".into(),
            license: "test".into(),
            languages: vec![],
            artifacts: vec![artifact],
            minimum_memory_gb: 1,
            installed: true,
            staged_bytes: 0,
        };
        std::fs::write(dir.path().join("model.bin"), b"good").unwrap();
        assert!(verify_at(dir.path(), &pack).unwrap().valid);
        std::fs::write(dir.path().join("model.bin"), b"oops").unwrap();
        assert!(!verify_at(dir.path(), &pack).unwrap().valid);
    }
}
