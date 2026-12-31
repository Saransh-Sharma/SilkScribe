use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

/// Observations from this machine, not a quality benchmark or guaranteed bound.
#[derive(Clone, Debug, Serialize, Deserialize, specta::Type)]
pub struct MemoryObservation {
    pub peak_bytes: u64,
    pub samples: u32,
}

pub fn available() -> u64 {
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn ss_model_headroom() -> u64;
        }
        // SAFETY: the linked Swift bridge takes no pointers and returns a scalar.
        let bytes = unsafe { ss_model_headroom() };
        if bytes > 0 {
            return bytes;
        }
    }
    let mut system = sysinfo::System::new();
    system.refresh_memory_specifics(sysinfo::MemoryRefreshKind::nothing().with_ram());
    // Preserve 0 for an unavailable query, never for an exhausted known system.
    system
        .available_memory()
        .max(u64::from(system.total_memory() != 0))
}

/// Optional workers are the first to yield. A large, stable swap file on an
/// otherwise idle Mac is different from the OS actively paging out new data.
#[derive(Default)]
struct PressureWindow {
    last: Option<(std::time::Instant, u64)>,
    until: Option<std::time::Instant>,
}
impl PressureWindow {
    fn permits(&mut self, now: std::time::Instant, swap: Option<u64>) -> bool {
        let rising = self.last.is_some_and(|(time, bytes)| {
            now.duration_since(time).as_secs() <= 15
                && swap.is_some_and(|s| s.saturating_sub(bytes) >= 128 * 1024 * 1024)
        });
        if self
            .last
            .is_none_or(|(time, _)| now.duration_since(time).as_secs() >= 10)
        {
            self.last = swap.map(|s| (now, s));
        }
        if swap.is_none() || rising {
            self.until = Some(now + std::time::Duration::from_secs(30));
        }
        self.until.is_none_or(|until| now >= until)
    }
}
pub fn optional_allowed() -> bool {
    static PRESSURE: std::sync::OnceLock<std::sync::Mutex<PressureWindow>> =
        std::sync::OnceLock::new();
    #[cfg(target_os = "macos")]
    let swap = {
        unsafe extern "C" {
            fn ss_inference_pressure() -> u64;
        }
        // SAFETY: linked Swift scalar query. Zero denotes unavailable or pressured.
        unsafe { ss_inference_pressure() }.checked_sub(1)
    };
    #[cfg(not(target_os = "macos"))]
    let swap = None;
    PRESSURE
        .get_or_init(Default::default)
        .lock()
        .is_ok_and(|mut window| window.permits(std::time::Instant::now(), swap))
}
fn key(model: &Path, runtime: &Path, companion: Option<&Path>) -> Result<String> {
    let metadata = std::fs::metadata(runtime)?;
    let mut signature = serde_json::json!({
        "model": std::fs::read_to_string(model.join("installed.json"))?,
        "runtime_bytes": metadata.len(), "runtime_modified": format!("{:?}", metadata.modified()?),
        // Produced after signing from every shipped runtime file. Older development
        // bundles still use executable metadata until they are repackaged.
        "runtime_manifest": runtime.parent().and_then(|dir|
            std::fs::read_to_string(dir.join("runtime-manifest.json")).ok()),
        "os": std::env::consts::OS, "arch": std::env::consts::ARCH,
    });
    if let Some(other) = companion {
        signature["companion"] = std::fs::read_to_string(other.join("installed.json"))?.into();
    }
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&signature)?)
    ))
}
pub fn observation(root: &Path, model: &Path, runtime: &Path) -> Option<MemoryObservation> {
    observed_peak(root, model, runtime, None)
}

fn observed_peak(
    root: &Path,
    model: &Path,
    runtime: &Path,
    companion: Option<&Path>,
) -> Option<MemoryObservation> {
    let path = root
        .join("workspace-metrics")
        .join(format!("{}.json", key(model, runtime, companion).ok()?));
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}
/// Before the first local measurement the pinned weight files are a lower
/// bound for a cold load. Do not double-count a healthy resident engine.
pub fn cold_estimate(model: &Path) -> Option<MemoryObservation> {
    let pack: super::packs::ModelPack =
        serde_json::from_slice(&std::fs::read(model.join("installed.json")).ok()?).ok()?;
    let weights = pack
        .artifacts
        .iter()
        .filter(|f| {
            f.path.ends_with(".safetensors")
                || f.path.ends_with("/weights/weight.bin")
                || f.path.ends_with(".onnx")
        })
        .fold(0u64, |n, f| n.saturating_add(f.bytes));
    (weights > 0).then_some(MemoryObservation {
        peak_bytes: weights,
        samples: 0,
    })
}
/// A decoder or aligner loads alongside its recognizer. In contrast, separation,
/// recognition and translation run sequentially and need independent budgets.
pub fn estimate(
    root: &Path,
    model: &Path,
    runtime: &Path,
    companion: Option<&Path>,
) -> Option<MemoryObservation> {
    observed_peak(root, model, runtime, companion).or_else(|| {
        let mut estimate = cold_estimate(model)?;
        if let Some(path) = companion {
            estimate.peak_bytes = estimate
                .peak_bytes
                .saturating_add(cold_estimate(path)?.peak_bytes);
        }
        Some(estimate)
    })
}

pub fn admit(observed: Option<&MemoryObservation>, headroom: u64) -> Result<()> {
    if let Some(observed) = observed {
        // Keep a 20% allowance above the largest observed worker allocation.
        if headroom > 0 && observed.peak_bytes.saturating_mul(6) / 5 > headroom {
            bail!(
                "Not enough free memory for this engine. Close some apps, or pick a smaller one."
            );
        }
    }
    Ok(())
}
pub fn record(
    root: &Path,
    model: &Path,
    runtime: &Path,
    companion: Option<&Path>,
    metrics: &serde_json::Value,
) -> Result<()> {
    let peak = metrics["peak_rss_bytes"]
        .as_u64()
        .unwrap_or(0)
        .max(metrics["peak_device_bytes"].as_u64().unwrap_or(0));
    if peak == 0 {
        return Ok(());
    }
    let mut observed =
        observed_peak(root, model, runtime, companion).unwrap_or(MemoryObservation {
            peak_bytes: 0,
            samples: 0,
        });
    observed.peak_bytes = observed.peak_bytes.max(peak);
    observed.samples = observed.samples.saturating_add(1);
    let dir = root.join("workspace-metrics");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{}.json", key(model, runtime, companion)?));
    let temp = path.with_extension("partial");
    let file = std::fs::File::create(&temp)?;
    serde_json::to_writer(&file, &observed)?;
    file.sync_all()?;
    std::fs::rename(temp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cooldown_distinguishes_existing_swap_from_new_pressure() {
        let mut w = PressureWindow::default();
        let now = std::time::Instant::now();
        let at = |n| now + std::time::Duration::from_secs(n);
        let gb = 1024 * 1024 * 1024u64;
        assert!(w.permits(at(0), Some(20 * gb)));
        assert!(w.permits(at(2), Some(20 * gb)));
        assert!(!w.permits(at(5), Some(21 * gb)));
        assert!(!w.permits(at(12), Some(21 * gb)));
        assert!(w.permits(at(45), Some(21 * gb)));
        assert!(!w.permits(at(46), None));
        assert!(!w.permits(at(47), Some(21 * gb)));
    }
    #[test]
    fn admission_uses_observations_and_never_substitutes_models() {
        let observed = MemoryObservation {
            peak_bytes: 1000,
            samples: 2,
        };
        assert!(admit(Some(&observed), 1199).is_err());
        assert!(admit(Some(&observed), 1200).is_ok());
        assert!(admit(None, 100).is_ok());
        assert!(admit(Some(&observed), 0).is_ok());
    }
    #[test]
    fn cold_estimate_uses_only_weights_and_reserves_room_for_generation() {
        let dir = tempfile::tempdir().unwrap();
        assert!(cold_estimate(dir.path()).is_none());
        let packs: Vec<super::super::packs::ModelPack> =
            serde_json::from_str(include_str!("../../resources/local-models.json")).unwrap();
        for id in ["indic-flex", "indic-mt", "nemotron-3"] {
            let pack = packs.iter().find(|p| p.id == id).unwrap();
            std::fs::write(
                dir.path().join("installed.json"),
                serde_json::to_vec(pack).unwrap(),
            )
            .unwrap();
            assert!(cold_estimate(dir.path()).unwrap().peak_bytes > 100_000_000);
        }
        for pack in packs
            .iter()
            .filter(|p| p.id == "qwen3.5-9b" || p.id == "qwen3.6-27b")
        {
            std::fs::write(
                dir.path().join("installed.json"),
                serde_json::to_vec(pack).unwrap(),
            )
            .unwrap();
            let estimate = cold_estimate(dir.path()).unwrap();
            assert_eq!(estimate.samples, 0);
            assert!(estimate.peak_bytes > 5_000_000_000);
            assert!(admit(Some(&estimate), 2_000_000_000).is_err());
            assert!(admit(Some(&estimate), 32_000_000_000).is_ok());
        }
    }
    #[test]
    fn observation_is_invalidated_by_model_or_runtime_changes() {
        let dir = tempfile::tempdir().unwrap();
        let model = dir.path().join("model");
        std::fs::create_dir(&model).unwrap();
        std::fs::write(model.join("installed.json"), "revision1").unwrap();
        let runtime = dir.path().join("worker");
        std::fs::write(&runtime, "worker1").unwrap();
        record(
            dir.path(),
            &model,
            &runtime,
            None,
            &serde_json::json!({"peak_rss_bytes":1000,"peak_device_bytes":2000}),
        )
        .unwrap();
        assert_eq!(
            observation(dir.path(), &model, &runtime)
                .unwrap()
                .peak_bytes,
            2000
        );
        let decoder = dir.path().join("decoder");
        std::fs::create_dir(&decoder).unwrap();
        std::fs::write(decoder.join("installed.json"), "cached-v1").unwrap();
        let cached = || estimate(dir.path(), &model, &runtime, Some(&decoder));
        assert!(cached().is_none());
        record(
            dir.path(),
            &model,
            &runtime,
            Some(&decoder),
            &serde_json::json!({"peak_rss_bytes":3000}),
        )
        .unwrap();
        assert_eq!(cached().unwrap().peak_bytes, 3000);
        assert_eq!(
            observation(dir.path(), &model, &runtime)
                .unwrap()
                .peak_bytes,
            2000
        );
        std::fs::write(decoder.join("installed.json"), "cached-v2").unwrap();
        assert!(cached().is_none());
        std::fs::write(dir.path().join("runtime-manifest.json"), "dependencies-v2").unwrap();
        assert!(observation(dir.path(), &model, &runtime).is_none());
        std::fs::remove_file(dir.path().join("runtime-manifest.json")).unwrap();
        assert!(observation(dir.path(), &model, &runtime).is_some());
        std::fs::write(model.join("installed.json"), "revision2").unwrap();
        assert!(observation(dir.path(), &model, &runtime).is_none());
    }
}
