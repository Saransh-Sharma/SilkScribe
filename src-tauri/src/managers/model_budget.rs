//! Conservative Mac recommendation filter. Samples of this process's resident
//! growth are lower bounds, not GPU measurements or model quality rankings.
use super::model::ModelInfo;
use crate::settings::AppSettings;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

fn resident_bytes() -> Option<u64> {
    resident_for(sysinfo::get_current_pid().ok()?)
}
pub(super) fn resident_for(pid: sysinfo::Pid) -> Option<u64> {
    let mut system = System::new();
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        false,
        ProcessRefreshKind::nothing().with_memory(),
    );
    let bytes = system.process(pid)?.memory();
    (bytes > 0).then_some(bytes)
}

fn metric(path: &Path, settings: &AppSettings) -> Option<PathBuf> {
    let metadata = path.metadata().ok()?;
    let version = format!(
        "{}:{:?}:{}:{:?}:{:?}:{:?}:{}",
        env!("CARGO_PKG_VERSION"),
        path.file_name()?,
        metadata.len(),
        metadata.modified().ok()?,
        System::os_version(),
        settings.whisper_accelerator,
        settings.whisper_gpu_device
    );
    Some(
        path.parent()?
            .parent()?
            .join("workspace-metrics")
            .join(format!(
                "voice-{:x}.bytes",
                Sha256::digest(version.as_bytes())
            )),
    )
}

fn prior(file: &Path) -> u64 {
    std::fs::read_to_string(file)
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(0)
}

pub(super) struct Probe {
    before: u64,
    growth: u64,
    file: PathBuf,
}

impl Probe {
    pub(super) fn begin(model: &ModelInfo, path: &Path, app: &tauri::AppHandle) -> Option<Self> {
        if model.is_custom || !model.supports_translation {
            return None;
        }
        Some(Self {
            before: resident_bytes()?,
            growth: 0,
            file: metric(path, &crate::settings::get_settings(app))?,
        })
    }

    pub(super) fn loaded(mut self) -> Self {
        self.growth = resident_bytes().unwrap_or(0).saturating_sub(self.before);
        self
    }

    pub(super) fn finish(self) {
        let peak = self
            .growth
            .max(resident_bytes().unwrap_or(0).saturating_sub(self.before));
        if peak == 0 {
            return;
        }
        // Keep filesystem writes off the inference path.
        std::thread::spawn(move || {
            if peak <= prior(&self.file) {
                return;
            }
            let Some(dir) = self.file.parent() else {
                return;
            };
            if std::fs::create_dir_all(dir).is_ok() {
                let temp = self.file.with_extension("partial");
                if std::fs::write(&temp, peak.to_string()).is_ok() {
                    let _ = std::fs::rename(temp, self.file);
                }
            }
        });
    }
}

fn fits(weight_bytes: u64, observed: u64, headroom: u64) -> bool {
    // Before a local observation, reserve another model's worth of working
    // space. Keep at least 20% above measured process growth thereafter.
    let working = if observed == 0 {
        weight_bytes.saturating_mul(2)
    } else {
        weight_bytes.max(observed)
    };
    headroom > 0 && working.saturating_mul(6) / 5 <= headroom
}

pub(super) fn eligible(
    model: &ModelInfo,
    dir: &Path,
    settings: &AppSettings,
    headroom: u64,
) -> bool {
    if !model.supports_translation || model.is_custom {
        return false;
    }
    let path = dir.join(&model.filename);
    let weights = if model.is_downloaded {
        path.metadata().map_or(u64::MAX, |m| m.len())
    } else {
        model.size_mb.saturating_mul(1024 * 1024)
    };
    let observed = metric(&path, settings).map_or(0, |file| prior(&file));
    fits(weights, observed, headroom)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_unknown_or_overcommitted_recommendation() {
        assert!(!fits(100, 0, 0));
        assert!(!fits(100, 0, 200));
        assert!(fits(100, 0, 240));
        assert!(fits(100, 150, 180));
        assert!(!fits(100, 151, 180));
        assert!(!fits(100, 400, 240));
    }
}
