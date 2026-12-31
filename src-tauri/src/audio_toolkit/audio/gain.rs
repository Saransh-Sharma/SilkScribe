//! Recognition-only conditioning. Never used for metering or playback.
const FRAME: usize = 480;
const MIN_RMS: f32 = 0.000_15;
const TARGET: f32 = 0.024;

pub struct SpeechGain {
    floor: f32,
    gain: f32,
    cap: f32,
}

impl Default for SpeechGain {
    fn default() -> Self {
        // Evaluate once, outside the decoder's audio loop. 12 dB is
        // reserved for the separate rejected-interval pass.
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

    pub fn process(&mut self, samples: &mut [f32]) {
        for frame in samples.chunks_mut(FRAME) {
            self.condition(frame);
        }
    }

    /// Return eligibility for a single second look. Quiet energy alone cannot
    /// authorize transcription. Both passes must still satisfy Silero.
    pub(super) fn condition(&mut self, frame: &mut [f32]) -> bool {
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
        let target = if weak {
            (TARGET / rms).min(self.cap).min(0.95 / peak)
        } else {
            1.
        };
        let target = target.max(1.);
        // Return to unity immediately for loud input. Never turn a transient
        // into a clipped peak while the envelope releases.
        let start = if peak >= 0.24 || rms >= TARGET {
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

#[cfg(test)]
mod tests {
    use super::*;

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
