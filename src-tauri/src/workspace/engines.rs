//! Optional executables for the direct Apple silicon distribution. The signed
//! application pins the exact archives, independent of the application version.
use super::packs::{self, Artifact, ModelPack};
use anyhow::{bail, ensure, Context, Result};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock,
    },
};

#[derive(Deserialize)]
struct Engine {
    archive: Artifact,
    manifest: String,
    unpacked: u64,
}

static ENGINES: LazyLock<HashMap<String, Engine>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../engines.json")).expect("Invalid engine catalog")
});

fn required(id: &str) -> Option<&'static str> {
    // The existing meeting setup installs indic-mt alongside Flex, Maya and
    // Trelis. Only the two alternatives need the large Python ASR worker.
    match id {
        "indic-mt" => Some("translation"),
        "maya" | "trelis" => Some("hinglish"),
        "qwen3-asr" | "qwen3-aligner" => Some("speech"),
        "qwen3.5-2b" | "qwen3.5-9b" | "qwen3.6-27b" => Some("notes"),
        "smolvlm" => Some("vision"),
        _ => None,
    }
}

fn root(app: &tauri::AppHandle) -> Result<PathBuf> {
    ensure!(
        cfg!(all(
            target_os = "macos",
            target_arch = "aarch64",
            not(feature = "mac-app-store")
        )),
        "Meeting engines require the direct Apple silicon build."
    );
    Ok(crate::portable::app_data_dir(app)?.join("local-engines"))
}

impl Engine {
    fn directory(&self, kind: &str) -> String {
        format!("{kind}-{}", self.manifest)
    }

    fn binary(&self, dir: &Path, kind: &str) -> Result<PathBuf> {
        let manifest = packs::checked_child(dir, "runtime-manifest.json")?;
        let executable = packs::checked_child(dir, &format!("{kind}-worker"))?;
        ensure!(
            executable.is_file()
                && fs::metadata(&manifest)?.len() < 16_000_000
                && format!("{:x}", Sha256::digest(fs::read(manifest)?)) == self.manifest,
            "Missing or incompatible meeting engine"
        );
        Ok(executable)
    }

    fn unpack(
        &self,
        kind: &str,
        archive: &Path,
        dest: &Path,
        cancelled: &AtomicBool,
    ) -> Result<()> {
        let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(fs::File::open(archive)?));
        let mut remaining = self.unpacked;
        for entry in tar.entries()? {
            if cancelled.load(Ordering::Relaxed) {
                bail!("Download paused. Resume anytime.")
            }
            let mut entry = entry?;
            ensure!(
                entry.header().entry_type().is_file(),
                "Unexpected entry in engine"
            );
            remaining = remaining
                .checked_sub(entry.size())
                .context("Oversized engine")?;
            let rel = entry.path()?;
            let path = packs::checked_child(dest, rel.to_str().context("Invalid engine path")?)?;
            ensure!(
                !path.exists() && entry.unpack_in(dest)?,
                "Invalid engine archive"
            );
        }
        ensure!(remaining == 0, "Incomplete engine");
        let binary = self.binary(dest, kind)?;
        // The archive hash covers the entire dependency tree from the verified
        // notarized build. Also require a valid Developer ID on the entry point.
        const REQUIREMENT: &str = concat!(
            r#"=anchor apple generic and certificate leaf[subject.OU] = "CJ43UNM3AR" "#,
            "and certificate leaf[field.1.2.840.113635.100.6.1.13] exists"
        );
        let status = std::process::Command::new("/usr/bin/codesign")
            .args(["--verify", "--strict", "-R", REQUIREMENT])
            .arg(binary)
            .status()?;
        ensure!(status.success(), "The meeting engine signature is invalid");
        Ok(())
    }
}

pub(super) fn installed(app: &tauri::AppHandle, name: &str) -> Result<PathBuf> {
    let kind = name.strip_suffix("-worker").context("Unknown worker")?;
    let engine = ENGINES.get(kind).context("Unknown meeting engine")?;
    let dir = packs::checked_child(&root(app)?, &engine.directory(kind))?;
    engine
        .binary(&dir, kind)
        .context("Download the meeting engine in Settings first.")
}

fn missing(app: &tauri::AppHandle, pack: &ModelPack) -> Option<(&'static str, &'static Engine)> {
    let kind = required(&pack.id)?;
    if super::worker::named_binary(app, &format!("{kind}-worker")).is_ok() {
        return None;
    }
    Some((kind, &ENGINES[kind]))
}

// Only change the presentation copy. Never put executable artifacts into a
// weights marker, which must stay valid across engine updates.
pub(super) fn downloads(app: &tauri::AppHandle) -> Result<Vec<ModelPack>> {
    let mut packs = packs::catalog(app)?;
    let Ok(root) = root(app) else {
        return Ok(packs);
    };
    for pack in &mut packs {
        if let Some((kind, engine)) = missing(app, pack) {
            if pack.artifacts.is_empty() {
                continue;
            }
            if pack.installed && pack.staged_bytes == 0 {
                pack.artifacts.clear();
            }
            pack.installed = false;
            let dir =
                packs::checked_child(&root, &format!(".{}.download", engine.directory(kind)))?;
            pack.staged_bytes += packs::staged_bytes(&dir, std::slice::from_ref(&engine.archive));
            pack.artifacts.push(engine.archive.clone());
        }
    }
    Ok(packs)
}

pub(super) async fn install(
    app: &tauri::AppHandle,
    pack: &ModelPack,
    cancelled: &AtomicBool,
) -> Result<u64> {
    let Some((kind, engine)) = missing(app, pack) else {
        return Ok(0);
    };
    let root = root(app)?;
    fs::create_dir_all(&root)?;
    let id = engine.directory(kind);
    let temp = packs::checked_child(&root, &format!(".{id}.download"))?;
    fs::create_dir_all(&temp)?;
    packs::download(
        app,
        &pack.id,
        &temp,
        std::slice::from_ref(&engine.archive),
        packs::TransferStage::Engine {
            reserve: engine.unpacked,
            model: if pack.installed && pack.staged_bytes == 0 {
                0
            } else {
                pack.artifacts.iter().map(|a| a.bytes).sum()
            },
            staged: pack.staged_bytes,
        },
        cancelled,
    )
    .await?;
    let archive = packs::checked_child(&temp, &engine.archive.path)?;
    let extracted = tempfile::Builder::new()
        .prefix(".unpack-")
        .tempdir_in(&root)?;
    engine.unpack(kind, &archive, extracted.path(), cancelled)?;
    if cancelled.load(Ordering::Relaxed) {
        bail!("Download paused. Resume anytime.")
    }
    packs::activate(&root, &id, extracted.path())?;
    if let Err(e) = fs::remove_dir_all(temp) {
        log::warn!("Failed to clear staged engine: {e}");
    }
    Ok(engine.archive.bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dependencies_are_scoped_to_selected_features() {
        assert_eq!(required("indic-flex"), None);
        assert_eq!(required("nemotron-3"), None);
        assert_eq!(required("indic-mt"), Some("translation"));
        assert_eq!(required("smolvlm"), Some("vision"));
        assert_eq!(required("maya"), Some("hinglish"));
        assert_eq!(required("trelis"), required("maya"));
        assert_eq!(required("qwen3.5-2b"), Some("notes"));
        assert_eq!(required("qwen3-asr"), Some("speech"));
        assert_eq!(ENGINES.len(), 5);
        for (kind, engine) in ENGINES.iter() {
            assert_eq!(engine.manifest.len(), 64);
            assert_eq!(engine.archive.sha256.len(), 64);
            assert!(engine
                .archive
                .url
                .ends_with(&format!("/SilkScribe-{kind}-arm64.tar.gz")));
            assert!(engine.unpacked > engine.archive.bytes);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "requires signed release archives"]
    fn signed_archives_work_offline() -> Result<()> {
        let base = PathBuf::from(std::env::var("SILKSCRIBE_TEST_ENGINES")?);
        for (kind, engine) in ENGINES.iter() {
            let archive = base.join(&engine.archive.path);
            let mut hash = Sha256::new();
            std::io::copy(&mut fs::File::open(&archive)?, &mut hash)?;
            assert_eq!(format!("{:x}", hash.finalize()), engine.archive.sha256);
            let dest = tempfile::tempdir()?;
            engine.unpack(kind, &archive, dest.path(), &AtomicBool::new(false))?;
            let status = std::process::Command::new("python3")
                .args(["../scripts/local-models/verify-runtime.py"])
                .arg(dest.path())
                .args(["--team", "CJ43UNM3AR", "--offline-health", "--output"])
                .arg(base.join(format!("{kind}.json")))
                .status()?;
            assert!(status.success(), "{kind}");
        }
        Ok(())
    }
}
