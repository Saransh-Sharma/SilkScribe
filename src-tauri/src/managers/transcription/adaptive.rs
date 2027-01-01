//! Only model IDs, durations and counts live here. Never retain audio or text.
use super::LoadedEngine;
use std::{
    collections::{HashMap, VecDeque},
    time::{Duration, Instant},
};
pub const PARA: &str = "parakeet-tdt-0.6b-v3";
const GIB: u64 = 1 << 30;
pub(super) fn candidates(language: &str, noisy: bool) -> &'static [&'static str] {
    match language {
        "en" if noisy => &[PARA, "turbo", "small"],
        "en" => &["turbo", "small", PARA],
        // A language guess must never make a mixed passage untranslatable.
        "hi" | "auto" | "" => &["small", "large", "medium"],
        _ => &[],
    }
}

#[derive(Clone)]
struct Use {
    id: String,
    at: Instant,
    capture_ms: u64,
}
#[derive(Default)]
struct Stats {
    loads: VecDeque<u64>,
    bytes: u64,
}
struct Spare {
    engine: LoadedEngine,
    since: Instant,
}
#[derive(Default)]
pub(super) struct Pool {
    recent: VecDeque<Use>,
    stats: HashMap<String, Stats>,
    spare: HashMap<String, Spare>,
    challenger: Option<String>,
}

fn percentile(values: impl Iterator<Item = u64>, p: usize) -> u64 {
    let mut sorted: Vec<_> = values.collect();
    sorted.sort_unstable();
    if sorted.is_empty() {
        return 0;
    }
    sorted[(sorted.len() - 1) * p / 100]
}
fn memory_budget(ram: u64) -> (usize, u64) {
    (
        if ram >= 64 * GIB {
            3
        } else if ram >= 16 * GIB {
            2
        } else {
            1
        },
        (ram / 8).min(8 * GIB),
    )
}
pub(super) fn floor(id: &str, mb: u64) -> u64 {
    let mib = match id {
        PARA => 3300,
        "turbo" | "large" => 2150,
        "small" | "medium" => 1100,
        "base-q5" => 320,
        "small-q5" => 576,
        _ => mb.saturating_mul(2),
    };
    mib.max(mb).saturating_mul(1 << 20)
}
impl Pool {
    pub(super) fn record(&mut self, id: &str, capture_ms: u64) {
        if self.recent.len() == 32 {
            self.recent.pop_front();
        }
        self.recent.push_back(Use {
            id: id.into(),
            at: Instant::now(),
            capture_ms,
        });
    }
    pub(super) fn loaded(&mut self, id: &str, bytes: u64, ms: u64) {
        let stat = self.stats.entry(id.into()).or_default();
        stat.bytes = stat.bytes.max(bytes);
        if stat.loads.len() == 16 {
            stat.loads.pop_front();
        }
        stat.loads.push_back(ms);
    }
    pub(super) fn observe(&mut self, id: &str, bytes: u64) {
        let stat = self.stats.entry(id.into()).or_default();
        stat.bytes = stat.bytes.max(bytes.saturating_mul(6) / 5);
    }
    pub(super) fn clear(&mut self) {
        self.spare.clear();
        self.challenger = None;
    }
    pub(super) fn ttl(&self, id: &str) -> Duration {
        let count = self
            .recent
            .iter()
            .rev()
            .take_while(|r| r.at.elapsed().as_secs() < 300)
            .filter(|r| r.id == id)
            .count();
        Duration::from_secs(match count {
            0 | 1 => 90,
            2..=4 => 300,
            _ => 900,
        })
    }
    fn switching(&self) -> bool {
        let mut recent = self
            .recent
            .iter()
            .rev()
            .take_while(|r| r.at.elapsed().as_secs() < 300);
        let mut previous = recent.next();
        let mut switches = 0;
        for r in recent {
            if previous.is_some_and(|p| p.id != r.id) {
                switches += 1;
            }
            previous = Some(r);
        }
        switches >= 2
    }
    fn value(&self, id: &str) -> f64 {
        let Some(stats) = self.stats.get(id) else {
            return 0.0;
        };
        let before = self.recent.back().map(|r| &r.id);
        let (mut next, mut total) = (1, 2);
        for (a, b) in self.recent.iter().zip(self.recent.iter().skip(1)) {
            if Some(&a.id) == before {
                total += 1;
                if b.id == id && b.at.duration_since(a.at).as_secs() <= 120 {
                    next += 1;
                }
            }
        }
        let load = percentile(stats.loads.iter().copied(), 75);
        let capture = percentile(
            self.recent
                .iter()
                .filter(|r| r.id == id)
                .map(|r| r.capture_ms),
            25,
        );
        next as f64 / total as f64 * load.saturating_sub(capture) as f64 * GIB as f64
            / stats.bytes.max(1) as f64
    }
    pub(super) fn sweep(&mut self, active: &str, ram: u64, free: u64) -> bool {
        let (limit, cap) = memory_budget(ram);
        let size = |id: &str| self.stats.get(id).map_or(cap + 1, |s| s.bytes);
        let keep = free >= 2 * GIB && size(active) <= cap;
        if !keep {
            self.clear();
            return false;
        }
        let stale: Vec<_> = self
            .spare
            .iter()
            .filter(|(k, s)| s.since.elapsed() >= self.ttl(k).min(Duration::from_secs(600)))
            .map(|(k, _)| k.clone())
            .collect();
        for k in stale {
            self.spare.remove(&k);
        }
        while self.spare.len() >= limit
            || self
                .spare
                .keys()
                .fold(size(active), |a, k| a.saturating_add(size(k)))
                > cap
        {
            let Some(low) = self.lowest() else { break };
            self.spare.remove(&low);
        }
        true
    }
    fn lowest(&self) -> Option<String> {
        self.spare
            .keys()
            .min_by(|a, b| self.value(a).total_cmp(&self.value(b)))
            .cloned()
    }
    pub(super) fn switch(
        &mut self,
        current: Option<(String, LoadedEngine)>,
        wanted: &str,
        reserve: u64,
        ram: u64,
        free: u64,
    ) -> Option<LoadedEngine> {
        let hit = self.spare.remove(wanted).map(|s| s.engine);
        let current = current.filter(|(id, _)| id != wanted);
        let (limit, cap) = memory_budget(ram);
        // Budget resident engines separately from transient load allocations.
        let reserve = self
            .stats
            .get(wanted)
            .map_or(reserve, |s| s.bytes.max(reserve));
        let cost = if hit.is_some() {
            0
        } else {
            reserve.saturating_mul(6) / 5
        };
        if !self.switching() || limit <= 1 || free < cost.saturating_add(2 * GIB) {
            self.clear();
            return hit;
        }
        if let Some((id, engine)) = current {
            let size = self.stats.get(&id).map_or(cap + 1, |s| s.bytes);
            if reserve.saturating_add(size) > cap {
                self.clear();
                return hit;
            }
            if self.spare.len() >= limit - 1 {
                let low = self.lowest().unwrap();
                if self.value(&id) <= self.value(&low) * 1.5 {
                    self.challenger = None;
                    return hit;
                }
                if self.challenger.as_ref() != Some(&id) {
                    self.challenger = Some(id);
                    return hit;
                }
                self.spare.remove(&low);
                self.challenger = None;
            }
            self.spare.insert(
                id,
                Spare {
                    engine,
                    since: Instant::now(),
                },
            );
        }
        let mut sum = reserve;
        self.spare.retain(|id, _| {
            let size = self.stats.get(id).map_or(cap + 1, |s| s.bytes);
            if sum.saturating_add(size) > cap {
                false
            } else {
                sum += size;
                true
            }
        });
        hit
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn language_safety() {
        for lang in ["auto", "hi", ""] {
            for noisy in [true, false] {
                assert_eq!(candidates(lang, noisy), ["small", "large", "medium"]);
            }
        }
        assert_eq!(candidates("en", true)[0], PARA);
        assert_eq!(candidates("en", false)[0], "turbo");
        assert!(candidates("fr", false).is_empty());
    }
    #[test]
    fn bounded_admission_and_reuse() {
        let mut pool = Pool::default();
        assert_eq!(memory_budget(48 * GIB), (2, 6 * GIB));
        assert!(floor(PARA, 696) + floor("turbo", 1550) <= memory_budget(48 * GIB).1);
        assert!(floor(PARA, 696) + floor("turbo", 1550) > memory_budget(16 * GIB).1);
        assert_eq!(memory_budget(8 * GIB), (1, GIB));
        assert_eq!(memory_budget(96 * GIB), (3, 8 * GIB));
        pool.loaded("a", GIB, 1500);
        pool.loaded("b", GIB, 400);
        pool.record("a", 500);
        assert_eq!(pool.ttl("a").as_secs(), 90);
        pool.record("b", 500);
        assert!(!pool.switching());
        pool.record("a", 500);
        assert!(pool.switching());
        assert_eq!(pool.ttl("a").as_secs(), 300);
        assert!(pool.value("a") > pool.value("b"));
        assert!(!pool.sweep("a", 48 * GIB, 0));
        for _ in 0..40 {
            pool.record("a", 500);
        }
        assert_eq!(pool.recent.len(), 32);
        assert!(!pool.switching());
        assert_eq!(pool.ttl("a").as_secs(), 900);
    }
}
