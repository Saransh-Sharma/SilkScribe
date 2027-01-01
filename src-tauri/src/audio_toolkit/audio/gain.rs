//! Recognition-only conditioning. Never used for metering or playback.
const FRAME: usize = 480;
const MIN_RMS: f32 = 0.000_15;
const TARGET: f32 = 0.024;

pub(super) struct SpeechGain {
    floor: f32,
    gain: f32,
    cap: f32,
}

impl Default for SpeechGain {
    fn default() -> Self {
        // Evaluate once, outside the audio loop.
        static CAP: std::sync::LazyLock<f32> = std::sync::LazyLock::new(|| {
            if std::env::var_os("SILKSCRIBE_DISABLE_SPEECH_GAIN").is_some() {
                1.
            } else {
                2.
            }
        });
        Self::with_cap(*CAP)
    }
}

impl SpeechGain {
    pub(super) fn with_cap(cap: f32) -> Self {
        Self {
            floor: MIN_RMS,
            gain: 1.,
            cap,
        }
    }

    pub(super) fn process(&mut self, samples: &mut [f32]) {
        for frame in samples.chunks_mut(FRAME) {
            self.condition(frame);
        }
    }

    // A wholly quiet take can have syllables from both detectors. Give
    // them the same scale so recognition does not drop the softer half.
    pub(super) fn level_take(&self, samples: &mut [f32]) {
        if self.cap > 1. && samples.iter().all(|v| v.abs() < 0.02) {
            if let Some(scale) = recovery_scale(samples.chunks(FRAME)) {
                for sample in samples {
                    *sample *= scale;
                }
            }
        }
    }

    /// Return eligibility for a single second look. Quiet energy alone cannot
    /// authorize transcription. Both passes must still satisfy Silero.
    pub(super) fn condition(&mut self, frame: &mut [f32]) -> bool {
        self.apply(frame, None)
    }

    fn apply(&mut self, frame: &mut [f32], scale: Option<f32>) -> bool {
        if frame.is_empty() {
            return false;
        }
        let mut peak = 0f32;
        let mut sum = 0f32;
        let mut dc = 0f32;
        for &x in frame.iter() {
            sum += x * x;
            dc += x;
            peak = peak.max(x.abs());
        }
        if peak == 0. {
            self.gain = 1.;
            return false;
        }
        let rms = (sum / frame.len() as f32).sqrt();
        let weak = rms >= self.floor.max(MIN_RMS) * 2.0
            && rms < TARGET
            && peak > rms * 1.55
            && dc.abs() < rms * frame.len() as f32 * 0.5;
        // Follow falling room noise faster than rises. Don't learn sustained
        // speech as a new noise floor, or use zeros as a noise observation.
        if !weak || rms < self.floor {
            let rate = if rms < self.floor { 0.2 } else { 0.025 };
            self.floor += (rms.min(0.003) - self.floor) * rate;
        }
        let target = if let Some(scale) = scale {
            scale.min(0.95 / peak)
        } else if weak {
            (TARGET / rms).min(self.cap).min(0.95 / peak)
        } else {
            1.
        };
        let target = target.max(1.);
        // Return to unity immediately for loud input. Never turn a transient
        // into a clipped peak while the envelope releases.
        let start = if peak >= 0.24
            || rms >= TARGET
            || (self.gain > self.cap && scale.is_none() && rms >= 0.006)
        {
            1.
        } else {
            self.gain.min(0.95 / peak).max(1.)
        };
        let next = start + (target - start) * if target > start { 0.8 } else { 0.65 };
        let step = (next - start) / frame.len() as f32;
        for (i, x) in frame.iter_mut().enumerate() {
            *x *= start + (i + 1) as f32 * step;
        }
        self.gain = next;
        weak
    }
}

// Estimate a single scale from the louder syllables. A frame must contain
// sustained, changing sound. Steady fans, DC, isolated taps and broadband
// noise should not independently open the high gain path.
#[derive(Clone, Copy, Default)]
struct Level {
    rms: f32,
    peak: f32,
    crossings: usize,
    brightness: f32,
    candidate: bool,
}

impl Level {
    fn measure(frame: &[f32]) -> Self {
        let mut level = Self::default();
        let mut sum = 0.;
        let mut dc = 0.;
        let mut previous = frame.first().copied().unwrap_or_default();
        let mut delta = 0.;
        let mut occupied = 0;
        for chunk in frame.chunks(80) {
            let mut power = 0.;
            for &v in chunk {
                level.peak = level.peak.max(v.abs());
                level.crossings += usize::from(v * previous < 0.);
                delta += (v - previous) * (v - previous);
                previous = v;
                power += v * v;
                dc += v;
            }
            sum += power;
            occupied += usize::from(power > 80. * 1e-10);
        }
        if frame.len() == FRAME {
            level.rms = (sum / FRAME as f32).sqrt();
            // Ratio of first-difference energy to signal energy. It is
            // independent of volume, unlike the fan envelope or mic gain.
            level.brightness = delta / sum.max(f32::MIN_POSITIVE);
            level.candidate = occupied >= 4
                && (0.000_018..0.006).contains(&level.rms)
                && (2..=160).contains(&level.crossings)
                && level.peak > level.rms * 1.6
                && dc.abs() < level.rms * FRAME as f32 * 0.5;
        }
        level
    }
}

fn quiet_scale(levels: impl Iterator<Item = Level>) -> Option<f32> {
    let (mut low, mut high, mut peak) = (f32::MAX, 0f32, 0f32);
    let (mut dull, mut bright) = (f32::MAX, 0f32);
    let (mut count, mut slow, mut fast) = (0, usize::MAX, 0);
    for level in levels {
        peak = peak.max(level.peak);
        if level.candidate {
            count += 1;
            low = low.min(level.rms);
            high = high.max(level.rms);
            dull = dull.min(level.brightness);
            bright = bright.max(level.brightness);
            slow = slow.min(level.crossings);
            fast = fast.max(level.crossings);
        }
    }
    if count < 3 || high < low * 1.65 || fast < slow + 4 || bright < 0.025 || bright < 2. * dull {
        return None;
    }
    let scale = (0.014 / high).min(0.8 / peak).min(96.);
    (scale > 2.).then_some(scale)
}

pub(super) fn recovery_scale<'a>(frames: impl Iterator<Item = &'a [f32]>) -> Option<f32> {
    quiet_scale(frames.map(Level::measure))
}

/// Meetings have no stop-time buffer. Use the last half second of this
/// channel only, keeping the ramp and peak limiter across real frame edges.
#[derive(Default)]
pub struct MeetingGain {
    normal: SpeechGain,
    recent: [Level; 16],
    next: usize,
}

impl MeetingGain {
    pub fn process(&mut self, samples: &mut [f32]) {
        if self.normal.cap <= 1. {
            return;
        }
        for frame in samples.chunks_mut(FRAME) {
            let level = Level::measure(frame);
            self.recent[self.next] = level;
            self.next = (self.next + 1) % self.recent.len();
            let scale = if level.rms >= 0.006 || level.peak >= 0.04 {
                self.recent.fill(Level::default());
                None
            } else {
                quiet_scale(self.recent.iter().copied())
            };
            self.normal.apply(frame, scale);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_syllables_need_spectral_change_and_never_clip_a_loud_transition() {
        let samples = |freq: f32, level: f32| -> [f32; FRAME] {
            std::array::from_fn(|i| {
                let x = std::f32::consts::TAU * i as f32 * freq / 16000.;
                (x.sin() + 0.56 * (2. * x).sin()) * level
            })
        };
        let fan = [0.00003, 0.0002, 0.0001, 0.00007].map(|v| samples(115., v));
        assert!(recovery_scale(fan.iter().map(|v| v.as_slice())).is_none());
        let speech = [
            samples(180., 0.00004),
            samples(660., 0.0002),
            samples(340., 0.00008),
            samples(820., 0.0001),
        ];
        let scale = recovery_scale(speech.iter().map(|v| v.as_slice())).unwrap();
        assert!((40.0..=96.0).contains(&scale));
        let mut gain = MeetingGain {
            normal: SpeechGain::with_cap(2.),
            ..Default::default()
        };
        let mut take = speech.concat();
        let raw = take.clone();
        gain.normal.level_take(&mut take);
        assert_eq!(take.len(), raw.len());
        for (&before, &after) in raw.iter().zip(take.iter()) {
            assert_eq!(after, before * scale);
        }
        let mut mixed = raw.clone();
        mixed.push(0.3);
        gain.normal.level_take(&mut mixed);
        assert_eq!(mixed[..raw.len()], raw);
        let mut stream = speech.concat();
        gain.process(&mut stream);
        assert!(stream.iter().any(|x| x.abs() > 0.002));
        let mut normal = [0.35; FRAME];
        gain.process(&mut normal);
        assert_eq!(normal, [0.35; FRAME]);
        let mut silent = [0.; FRAME];
        gain.process(&mut silent);
        assert_eq!(silent, [0.; FRAME]);
    }

    #[test]
    fn gain_is_bounded_and_never_normalizes_silence_or_loud_input() {
        let input = (0..FRAME)
            .map(|i| match i % 4 {
                0 => 0.005,
                1 => -0.002,
                _ => 0.,
            })
            .collect::<Vec<f32>>();
        for cap in [1., 2., 4.] {
            let mut gain = SpeechGain::with_cap(cap);
            for _ in 0..8 {
                let mut y = input.clone();
                assert!(gain.condition(&mut y));
                assert!((0.005..=0.005 * cap).contains(&y[0]));
                if cap > 1. {
                    assert!(y[FRAME - 4] > input[FRAME - 4]);
                }
            }
            for level in [0.9, 0., 1e-5, 0.004] {
                let mut y = [level; FRAME];
                assert!(!gain.condition(&mut y));
                assert_eq!(y, [level; FRAME]);
            }
        }
    }
}
