//! Look for faint, changing speech behind sustained noise. Analyze at most
//! six seconds on the processing thread. Never run in the audio callback.
use crate::audio_toolkit::VoiceActivityDetector;
use rustfft::{num_complex::Complex32, Fft, FftPlanner};
use std::sync::{Arc, LazyLock};

const FRAME: usize = 480;
const HOP: usize = FRAME / 2;
const BINS: usize = HOP + 1;
const EDGES: [usize; 10] = [8, 14, 21, 30, 42, 57, 76, 97, 125, 166];
const BANDS: usize = EDGES.len() - 1;

struct Plan {
    forward: Arc<dyn Fft<f32>>,
    inverse: Arc<dyn Fft<f32>>,
    window: [f32; FRAME],
}
static PLAN: LazyLock<Plan> = LazyLock::new(|| {
    let mut planner = FftPlanner::new();
    Plan {
        forward: planner.plan_fft_forward(FRAME),
        inverse: planner.plan_fft_inverse(FRAME),
        window: std::array::from_fn(|i| {
            (std::f32::consts::PI * (i as f32 + 0.5) / FRAME as f32).sin()
        }),
    }
});

fn percentile(values: &mut [f32], percent: usize) -> f32 {
    let i = (values.len() - 1) * percent / 100;
    *values.select_nth_unstable_by(i, f32::total_cmp).1
}

struct Spectrum {
    bins: [Complex32; FRAME],
    power: [f32; BINS],
}

impl Spectrum {
    fn new(samples: &[f32], center: usize) -> Self {
        let mut bins = std::array::from_fn(|i| {
            let sample = samples
                .get((center + i).wrapping_sub(HOP))
                .copied()
                .unwrap_or_default();
            Complex32::new(sample * PLAN.window[i], 0.)
        });
        PLAN.forward.process(&mut bins);
        let power = std::array::from_fn(|j| {
            (bins[j.saturating_sub(1)].norm_sqr()
                + 2. * bins[j].norm_sqr()
                + bins[j + 1].norm_sqr())
                * 0.25
        });
        Self { bins, power }
    }
}

struct Filtered {
    signal: Vec<f32>,
    bands: Vec<[f32; BANDS]>,
    rumble: bool,
}

// Estimate each bin independently from its quieter observations. A fan can
// overwhelm overall RMS without masking the upper bands of a whisper.
fn filter(samples: &[f32]) -> Option<Filtered> {
    let mut spectra: Vec<_> = (0..=samples.len())
        .step_by(HOP)
        .map(|center| Spectrum::new(samples, center))
        .collect();
    let mut room = Room::default();
    for spectrum in spectra.iter().skip(1).step_by(2) {
        room.add_spectrum(spectrum);
    }
    if room.possible_playback() {
        return None;
    }
    let mut scratch = Vec::with_capacity(spectra.len());
    let floor: [f32; BINS] = std::array::from_fn(|k| {
        scratch.clear();
        scratch.extend(spectra.iter().map(|s| s.power[k]));
        2. * percentile(&mut scratch, 20) + 1e-12
    });
    // Check for a strong continuous low band before normalizing each bin.
    // Fans mask pitch, while diffuse speech tends to fill the middle bands.
    let bass = floor[1..8].iter().sum::<f32>();
    let speech = floor[8..166].iter().sum::<f32>();
    let rumble = bass > speech * 2.8 && bass < speech * 60.;
    let mut bands: Vec<[f32; BANDS]> = spectra[1..]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| {
            std::array::from_fn(|b| {
                (EDGES[b]..EDGES[b + 1])
                    .map(|k| pair[0].power[k] + pair[1].power[k])
                    .sum::<f32>()
            })
        })
        .collect();
    for b in 0..BANDS {
        scratch.clear();
        scratch.extend(bands.iter().map(|row| row[b]));
        let noise = percentile(&mut scratch, 20).max(1e-10);
        for row in &mut bands {
            row[b] /= noise;
        }
    }
    // Smooth across three neighboring windows. A soft floor avoids cutting
    // quiet consonants to zero. Sine analysis + synthesis sums to unity.
    for frame in &mut spectra {
        for (p, noise) in frame.power.iter_mut().zip(floor) {
            *p = (1. - 1.4 * noise / p.max(1e-14)).max(0.14);
        }
    }
    let mut out = vec![0.; samples.len()];
    for j in 0..spectra.len() {
        let mut bins = spectra[j].bins;
        for k in 0..BINS {
            let weight = (spectra[j.saturating_sub(1)].power[k]
                + 2. * spectra[j].power[k]
                + spectra[(j + 1).min(spectra.len() - 1)].power[k])
                * 0.25;
            let rumble = [0., 0.03, 0.06, 0.17, 0.36, 0.54, 0.72, 0.9]
                .get(k)
                .copied()
                .unwrap_or(1.);
            bins[k] *= weight * rumble;
            if k > 0 && k < HOP {
                bins[FRAME - k] = bins[k].conj();
            }
        }
        PLAN.inverse.process(&mut bins);
        for (i, bin) in bins.iter().enumerate() {
            if let Some(sample) = out.get_mut((j * HOP + i).wrapping_sub(HOP)) {
                *sample += bin.re * PLAN.window[i] / FRAME as f32;
            }
        }
    }
    Some(Filtered {
        signal: out,
        bands,
        rumble,
    })
}

pub(crate) enum Decision {
    Background,
    Speech(Vec<bool>),
}

/// A second-order 175 Hz Butterworth high pass at 16 kHz. A whisper
/// carries little pitch energy. Use this only on a working copy so low
/// frequency handling noise cannot set the level of the entire phrase.
pub(super) fn remove_rumble(input: &mut [f32]) {
    let k = (std::f32::consts::PI * 175. / 16000.).tan();
    let q = std::f32::consts::SQRT_2 * k;
    let b = 1. / (1. + q + k * k);
    let a1 = 2. * (k * k - 1.) * b;
    let a2 = (1. - q + k * k) * b;
    let (mut z1, mut z2) = (0., 0.);
    for x in input {
        let v = b * *x;
        *x = v + z1;
        z1 = z2 - 2. * v - a1 * *x;
        z2 = v - a2 * *x;
    }
}

/// Confirm a possible continuation of a faint phrase. Require a stretch
/// of consecutive confident votes, ignoring pre-roll and hangover. This
/// pass cannot start a recording or bridge an arbitrary gap.
pub(super) fn continuation(
    signal: &mut [f32],
    vad: &mut dyn VoiceActivityDetector,
) -> Option<Vec<bool>> {
    if !(20 * FRAME..=200 * FRAME).contains(&signal.len()) || !signal.len().is_multiple_of(FRAME) {
        return None;
    }
    let peak = signal.iter().map(|v| v.abs()).fold(0f32, f32::max);
    if !(0.000_03..0.035).contains(&peak) {
        return None;
    }
    remove_rumble(signal);
    let (frames, _) = signal.as_chunks_mut::<FRAME>();
    let mut levels: Vec<_> = frames
        .iter()
        .map(|f| f.iter().map(|x| x * x).sum::<f32>() / FRAME as f32)
        .collect();
    let high = percentile(&mut levels, 90);
    if high < 1e-10 || high < 2.5 * percentile(&mut levels, 20) {
        return None;
    }
    let scale = (0.032 / high.sqrt()).min(360.).min(0.65 / peak);
    vad.reset();
    for _ in 0..15 {
        if vad.is_voice(&[0.; FRAME]).ok()? {
            return None;
        }
    }
    let n = levels.len();
    let mut keep = vec![false; n];
    let mut run = 0;
    let mut hits = 0;
    for (i, frame) in frames.iter_mut().enumerate() {
        for v in frame.iter_mut() {
            *v *= scale;
        }
        vad.push_frame(frame).ok()?;
        if vad.last_probability()? > 0.60 {
            run += 1;
            if run >= 5 {
                hits += 1;
                keep[i.saturating_sub(19)..(i + 16).min(n)].fill(true);
            }
        } else {
            run = 0;
        }
    }
    (hits >= 4 && keep[0]).then_some(keep)
}

/// A model hit on filtered noise alone isn't evidence. Require sustained
/// model confidence *and* several local rises and falls in speech bands.
pub(crate) fn recover(samples: &[f32], vad: &mut dyn VoiceActivityDetector) -> Option<Decision> {
    let n = samples.len() / FRAME;
    if !(40..=200).contains(&n) || !samples.len().is_multiple_of(FRAME) {
        return None;
    }
    let mut levels: Vec<_> = samples
        .as_chunks::<FRAME>()
        .0
        .iter()
        .map(|f| f.iter().map(|v| v * v).sum::<f32>() / FRAME as f32)
        .collect();
    let rms = percentile(&mut levels, 90).sqrt();
    if !(0.000_006..0.009).contains(&rms) {
        return None;
    }
    let Filtered {
        signal: mut filtered,
        bands,
        rumble,
    } = filter(samples)?;
    // Diffuse conversations and steady airflow produce plenty of weak
    // model hits. Look for actual foreground excursions. When a bass-heavy
    // fan dominates, use contrast above the rumble instead of overall level.
    let excursions = |ratio| {
        bands
            .iter()
            .filter(|r| r.iter().any(|&p| p > ratio))
            .count()
    };
    if excursions(8.) < 3 || excursions(6.) * 10 < n && excursions(24.) < 3 {
        return Some(Decision::Background);
    }
    if excursions(50.) * 8 < n && !rumble {
        return if excursions(50.) * 18 < n {
            Some(Decision::Background)
        } else {
            None
        };
    }
    let mut levels: Vec<_> = filtered
        .as_chunks::<FRAME>()
        .0
        .iter()
        .map(|f| f.iter().map(|v| v * v).sum::<f32>() / FRAME as f32)
        .collect();
    let peak = filtered.iter().map(|v| v.abs()).fold(0f32, f32::max);
    let scale = (0.025 / percentile(&mut levels, 90).sqrt())
        .min(0.8 / peak)
        .clamp(1., 320.);
    if !(1e-6..=0.8).contains(&peak) {
        return None;
    }
    vad.reset();
    for _ in 0..15 {
        if vad.is_voice(&[0.; FRAME]).ok()? {
            return None;
        }
    }
    let mut votes = Vec::with_capacity(n);
    for frame in filtered.as_chunks_mut::<FRAME>().0 {
        for v in frame.iter_mut() {
            *v *= scale;
        }
        vad.push_frame(frame).ok()?;
        votes.push(vad.last_probability()?);
    }
    let mut pulses = 0;
    for i in 5..n - 5 {
        if votes[i] > 0.4
            && (0..BANDS).any(|b| {
                bands[i][b] > 8. && bands[i][b] > 6.3 * bands[i - 5][b].max(bands[i + 5][b])
            })
        {
            pulses += 1;
        }
    }
    if votes.iter().filter(|&&p| p > 0.5).count() < 35.max(n / 3)
        || votes.iter().filter(|&&p| p > 0.8).count() < 15.max(n / 8)
        || pulses < 9
    {
        return None;
    }
    let mut keep = vec![false; n];
    for (i, &p) in votes.iter().enumerate() {
        if p > 0.30 && bands[i].iter().any(|&v| v > 3.) {
            keep[i.saturating_sub(18)..(i + 19).min(n)].fill(true);
        }
    }
    Some(Decision::Speech(keep))
}

// A small per-take level histogram. Measure the room before any gain, every
// 90 ms. No enrollment, stored voiceprint, other app audio or idle listening.
#[derive(Default)]
pub(crate) struct Room {
    bands: [Distribution; 3],
    observations: usize,
}

struct Distribution([usize; 121]);

impl Default for Distribution {
    fn default() -> Self {
        Self([0; 121])
    }
}

impl Distribution {
    fn add(&mut self, power: f32) {
        let db = (120. + 10. * (power / (FRAME as f32 * FRAME as f32 * 0.25)).log10()).round();
        self.0[db.clamp(0., 120.) as usize] += 1;
    }
    fn at(&self, rank: usize) -> i32 {
        let mut seen = 0;
        let index = self
            .0
            .iter()
            .position(|&count| {
                seen += count;
                seen > rank
            })
            .unwrap_or(120);
        index as i32 - 120
    }
}

impl Room {
    #[cfg(test)]
    pub(super) fn measured(floors: [i32; 3], peaks: [i32; 3]) -> Self {
        let mut room = Room {
            observations: 800,
            ..Room::default()
        };
        for (i, band) in room.bands.iter_mut().enumerate() {
            band.0[(120 + floors[i]) as usize] += 400;
            band.0[(120 + peaks[i]) as usize] += 400;
        }
        room
    }

    pub(crate) fn observe(&mut self, samples: &[f32]) {
        self.add_spectrum(&Spectrum::new(samples, HOP));
    }

    fn add_spectrum(&mut self, spectrum: &Spectrum) {
        for (bucket, range) in self.bands.iter_mut().zip([1..6, 6..166, 166..237]) {
            bucket.add(spectrum.bins[range].iter().map(|x| x.norm_sqr()).sum());
        }
        self.observations += 1;
    }

    pub(crate) fn review(&self, retained: usize, total: usize, bursts: usize) -> bool {
        // A sub-second blip or a few disconnected fragments in long, noisy
        // input are unreliable even if a decoder finds a plausible phrase.
        self.possible_playback()
            || self.distant_playback()
            || (self.diffuse() && (retained < total / 2 || self.treble_rolloff()))
            || (self.observations >= 334
                && (bursts >= 2 || (bursts == 1 && retained < 16_000))
                && retained < total / 20
                && self.bands[1].at(self.observations / 5) > -100)
    }

    // A nearby whisper over a fan can have very little dynamic range. Only
    // hold a sustained, low-contrast take when the ambient high band also
    // falls well below the speech band, as with a distant crowd.
    fn treble_rolloff(&self) -> bool {
        let rank = self.observations / 5;
        self.bands[1].at(rank) - self.bands[2].at(rank) >= 20
    }

    fn diffuse(&self) -> bool {
        if self.observations < 334 {
            return false;
        }
        let [low, mid, high] = self.bands.each_ref().map(|b| b.at(self.observations / 5));
        let [bass, speech, air] = self
            .bands
            .each_ref()
            .map(|b| b.at(self.observations * 95 / 100));
        mid > -100 && high > -119 && speech - mid <= 9 && bass - low <= 10 && air - high <= 16
    }

    // This is permission to ask the independent detector about a gap in
    // established speech. It cannot open a take. Measure the original
    // breath band before gain, independently of the low-frequency floor.
    pub(super) fn faint_breath(&self) -> bool {
        if self.observations < 32 {
            return false;
        }
        let [_, mid, high] = self.bands.each_ref().map(|b| b.at(self.observations / 5));
        let [_, speech, air] = self
            .bands
            .each_ref()
            .map(|b| b.at(self.observations * 95 / 100));
        speech < -41
            && speech - mid >= 6
            && (4..=18).contains(&(speech - air))
            && air - high >= 12
            && !self.diffuse()
    }

    /// A foreground breath can rise above crowd noise in the upper band
    /// while the speech band barely moves. Require a measurable room floor
    /// and contrast in both bands. A loudspeaker with rolled-off treble,
    /// a flat crowd and a clean whisper use the usual path.
    fn whisper_in_noise(&self) -> bool {
        if self.observations < 32 {
            return false;
        }
        let [_, mid, high] = self.bands.each_ref().map(|b| b.at(self.observations / 5));
        let [_, speech, air] = self
            .bands
            .each_ref()
            .map(|b| b.at(self.observations * 95 / 100));
        high > -119
            && speech < -41
            && (6..=16).contains(&(speech - mid))
            && (4..=14).contains(&(speech - air))
            && air - high >= 16
            && mid - high <= 25
            && !self.diffuse()
            && !self.distant_playback()
    }

    pub(super) fn breath_in_gap<'a>(&self, frames: impl Iterator<Item = &'a [f32]>) -> bool {
        if !self.whisper_in_noise() {
            return false;
        }
        // Require 60 ms of upper-band activity at least 9 dB above the
        // measured room floor. A single click cannot carry a phrase.
        let db = self.bands[2].at(self.observations / 5) + 9;
        let threshold = 10f32.powf(db as f32 / 10.) * (FRAME as f32 * FRAME as f32 * 0.25);
        let mut previous = false;
        for frame in frames {
            let spectrum = Spectrum::new(frame, HOP);
            let active = spectrum.bins[166..237]
                .iter()
                .map(|s| s.norm_sqr())
                .sum::<f32>()
                >= threshold;
            if active && previous {
                return true;
            }
            previous = active;
        }
        false
    }

    /// The speaker-to-mic path can add bass and attenuate the upper part
    /// of speech even during the quieter parts of the take. Check both
    /// tails of the distribution. This is a review decision for the whole
    /// take, never a reason to discard a short word or a meeting speaker.
    fn distant_playback(&self) -> bool {
        if self.observations < 150 {
            return false;
        }
        let [bass, speech, air] = self
            .bands
            .each_ref()
            .map(|b| b.at(self.observations * 95 / 100));
        let [low, mid, high] = self.bands.each_ref().map(|b| b.at(self.observations / 5));
        // Some broadcasts retain more treble than a distant loudspeaker.
        // Require at least 30 s of quiet speech with a narrow bass envelope
        // and treble roll-off at both levels. At very low input levels the
        // high-band floor can be censored by the histogram's -120 dB limit.
        // The peaks must still rise well above it. This only holds delivery.
        if self.observations >= 334
            && low > -110
            && speech < -46
            && speech - mid >= 11
            && speech - bass >= -3
            && mid - high >= 24
            && speech - air >= 15
            && bass - low <= 15
            && (12..=28).contains(&(air - high))
        {
            return true;
        }
        // Require a measurable floor, sustained treble roll-off and a
        // moving (but limited) high band. Steady fans have a nearly flat
        // high band. A nearby whisper has much stronger breath peaks.
        low > -115
            && high > -120
            && speech < -39
            && speech - mid >= 7
            && speech - bass >= -6
            && mid - high >= 28
            && speech - air >= 20
            && bass - low <= 18
            && (6..=26).contains(&(air - high))
    }

    // A distant loudspeaker can put clear words in the speech band while
    // both sides stay at the ambient floor. Never discard on that basis.
    // Restrict automatic insertion only for sustained, quiet, narrow speech
    // over a measurable room floor. Very short replies stay on the usual path.
    pub(crate) fn possible_playback(&self) -> bool {
        if self.observations < 100 {
            return false;
        }
        let [bass, speech, air] = self
            .bands
            .each_ref()
            .map(|b| b.at(self.observations * 95 / 100));
        let [low, mid, high] = self.bands.each_ref().map(|b| b.at(self.observations / 5));
        speech < -32
            && speech - mid >= 13
            && speech - bass >= 8
            && speech - air >= 28
            && bass - low <= 15
            && air - high <= 21
            && low > -115
            && high > -120
    }
}

/// Long stretches of overlapping chatter can trigger either detector
/// but yield only scattered words. Use the decoder as a second opinion before
/// delivering the text. A slow speaker taking long pauses should still pass
/// when there are enough words for the *retained* audio.
pub(crate) fn sparse_recovery(
    text: &str,
    source: usize,
    samples: &[f32],
    recovered: usize,
) -> bool {
    const RATE: usize = crate::audio_toolkit::constants::WHISPER_SAMPLE_RATE as usize;
    let kept = samples.len();
    if kept == 0 || source < 4 * RATE {
        return false;
    }
    // Limit the additional acoustic check to brief, mostly rescued sounds.
    // The user may genuinely have paused before a quiet reply.
    let brief = kept <= 3 * RATE && kept <= source * 2 / 5 && recovered >= kept - kept / 5;
    if source < 60 * RATE && !brief {
        return false;
    }
    let words = text
        .split_whitespace()
        .filter(|s| s.chars().any(char::is_alphanumeric))
        .count();
    if words == 0 {
        return false;
    }
    // Don't interpret long compounds, identifiers or unspaced writing as a
    // single short word. Neither the script nor any token leaves the device.
    let units = words.max(
        text.chars()
            .filter(|c| c.is_alphanumeric())
            .count()
            .div_ceil(12),
    );
    if source < 60 * RATE {
        return units <= 2 && !has_syllable(samples);
    }
    // A repeated sound can give the decoder the same short answer in each
    // isolated burst. Preserve repetitions in an otherwise coherent sentence.
    if kept < source / 5 && recovered >= kept.div_ceil(2) {
        if units <= 2 {
            return true;
        }
        if words >= 4 {
            let mut tokens = text
                .split(|c: char| !c.is_alphanumeric())
                .filter(|s| !s.is_empty());
            if let Some(first) = tokens.next() {
                if tokens.all(|s| first.eq_ignore_ascii_case(s)) {
                    return true;
                }
            }
        }
    }
    // Even the primary path should not insert an isolated interjection
    // decoded from half a minute of sustained, allegedly voiced frames.
    (units <= 2 && kept >= 30 * RATE)
        || (recovered >= kept - kept / 5
            && kept >= 16 * RATE
            && units.saturating_mul(4 * RATE) < kept)
}

// A tick can have a high peak. A motor can have sustained energy. Look for
// both a sustained middle band and a change in level, relative to this take.
// At most 100 frames, off the capture thread. Ignore the decoder's padding.
fn has_syllable(samples: &[f32]) -> bool {
    let mut energy = [0_f32; 100];
    let frames = samples.as_chunks::<FRAME>().0;
    let mut peak = 0_f32;
    for (slot, frame) in energy.iter_mut().zip(frames) {
        let spectrum = Spectrum::new(frame, HOP);
        *slot = spectrum.bins[6..150].iter().map(|v| v.norm_sqr()).sum();
        peak = peak.max(*slot);
    }
    let mut run = 0;
    let mut longest = 0;
    let mut quieter = 0;
    for &power in energy.iter().take(frames.len()) {
        if power > peak * 0.04 {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
        if power < peak * 0.25 {
            quieter += 1;
        }
    }
    longest >= 5 && quieter >= frames.len().div_ceil(8)
}

/// Level a very quiet meeting interval only after corroboration. Keep the
/// original timeline, silence and unresolved portions bit for bit. Ramps
/// prevent a sudden gain step at an edit, pause or end of the window.
pub(crate) fn level_meeting(
    samples: &mut [f32],
    detector: &mut dyn VoiceActivityDetector,
) -> Option<Vec<bool>> {
    let full = samples.len() / FRAME * FRAME;
    let peak = samples.iter().map(|x| x.abs()).fold(0f32, f32::max);
    if full < 40 * FRAME || !(0.000_01..0.05).contains(&peak) {
        return None;
    }
    let Decision::Speech(keep) = recover(&samples[..full], detector)? else {
        return None;
    };
    let gain = (0.08 / peak).min(96.);
    for (i, frame) in samples.as_chunks_mut::<FRAME>().0.iter_mut().enumerate() {
        if !keep[i] {
            continue;
        }
        let start = if i > 0 && keep[i - 1] { gain } else { 1. };
        let end = if keep.get(i + 1) == Some(&true) {
            gain
        } else {
            1.
        };
        for (j, x) in frame.iter_mut().enumerate() {
            *x *= start + (end - start) * j as f32 / (FRAME - 1) as f32;
        }
    }
    Some(keep)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio_toolkit::vad::VadFrame;

    struct Vote(f32);
    impl VoiceActivityDetector for Vote {
        fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> anyhow::Result<VadFrame<'a>> {
            anyhow::ensure!(self.0.is_finite(), "failed detector");
            Ok(if frame.iter().any(|x| x.abs() > 0.) {
                VadFrame::Speech(frame)
            } else {
                VadFrame::Noise
            })
        }
        fn last_probability(&self) -> Option<f32> {
            Some(self.0)
        }
    }

    #[test]
    fn no_rescue_for_steady_noise_silence_short_blocks_or_unsupported_sizes() {
        let mut detector = Vote(1.);
        for n in [0, 1, FRAME * 39, FRAME * 100, FRAME * 200 + 1] {
            let mut audio = vec![0.; n];
            assert!(recover(&audio, &mut detector).is_none());
            for (i, x) in audio.iter_mut().enumerate() {
                *x = 0.001 * (i as f32 * std::f32::consts::TAU / 32.).sin();
            }
            let original = audio.clone();
            assert!(level_meeting(&mut audio, &mut detector).is_none());
            assert_eq!(audio, original);
        }
    }

    #[test]
    fn band_motion_needs_model_confirmation_and_leveling_preserves_edges() {
        let original: Vec<_> = (0..FRAME * 160 + 47)
            .map(|i| {
                let f = i / FRAME;
                if (24..120).contains(&f) && f % 10 < 4 {
                    0.0003 * (i as f32 * 0.51).sin()
                } else {
                    0.
                }
            })
            .collect();
        let mut audio = original.clone();
        for p in [0.25, f32::NAN] {
            assert!(level_meeting(&mut audio, &mut Vote(p)).is_none());
            assert_eq!(audio, original);
        }
        let mask = level_meeting(&mut audio, &mut Vote(0.98)).unwrap();
        assert_eq!(mask.len(), 160);
        assert!(audio.iter().any(|v| v.abs() > 0.02));
        for (i, (&x, &y)) in audio.iter().zip(&original).enumerate() {
            assert!(x.abs() <= y.abs() * 96.);
            if !mask.get(i / FRAME).is_some_and(|x| *x) {
                assert_eq!(x, y);
            }
        }
    }

    #[test]
    fn sparse_decoding_distinguishes_short_replies_from_long_false_onsets() {
        let check = |text: &str, duration: usize, retained: usize, recovered: usize| {
            let mut voice = vec![0.; retained * 16000];
            for (i, x) in voice.iter_mut().take(6400).enumerate() {
                *x = (0.25 * i as f32).sin();
            }
            sparse_recovery(text, duration * 16000, &voice, recovered * 16000)
        };
        assert!(check("Yes.", 300, 2, 2));
        assert!(check("All the way to the other side.", 300, 90, 89));
        assert!(!check("Yes.", 6, 2, 2));
        assert!(!check("Yes.", 300, 2, 0));
        assert!(!check("Call the office.", 300, 2, 2));
        assert!(!check("CorrectTheTranscriptionEngine", 300, 2, 2));
        assert!(!check("Please call the office at ten.", 300, 24, 22));
        assert!(!check("Please call the office.", 300, 90, 40));
        assert!(check("Oh yeah.", 91, 70, 0));
        assert!(check("Thank you", 80, 9, 8));
        assert!(check("OK", 80, 5, 3));
        assert!(!check("Please hold on", 80, 5, 3));
        assert!(check("What? WHAT. What, what! What?", 80, 6, 6));
        assert!(!check("What? What? What happened?", 80, 6, 6));
        assert!(!check("Yes.", 91, 10, 0));
        assert!(!check("Yes.", 40, 30, 0));
        assert!(!check("", 300, 90, 90));
    }

    #[test]
    fn short_recovered_replies_need_both_duration_and_contrast() {
        let check = |sound: &[f32], recovered| sparse_recovery("Yes.", 80_000, sound, recovered);
        let mut sound = vec![0.; FRAME * 50];
        for (i, x) in sound.iter_mut().enumerate() {
            *x = (0.3 * i as f32).sin() * 0.00002;
        }
        assert!(check(&sound, sound.len()));
        assert!(!check(&sound, 0));
        sound[12 * FRAME..].fill(0.);
        assert!(!check(&sound, sound.len()));
        sound[2 * FRAME..].fill(0.);
        assert!(check(&sound, sound.len()));
        assert!(!sparse_recovery(
            "Thank you very much",
            80_000,
            &sound,
            sound.len()
        ));
        assert!(!sparse_recovery("Thanks", 32_000, &sound, sound.len()));
    }

    #[test]
    fn room_contrast_separates_crowds_from_nearby_whispers() {
        let room = |n: usize, floor: [usize; 3], peaks: [usize; 3]| {
            let mut r = Room {
                observations: n,
                ..Room::default()
            };
            for (i, b) in r.bands.iter_mut().enumerate() {
                b.0[floor[i]] += n / 2;
                b.0[peaks[i]] += n - n / 2;
            }
            r
        };
        let crowd = room(1000, [55, 56, 32], [63, 64, 45]);
        assert!(crowd.review(240_000, 1_456_000, 2));
        assert!(!crowd.faint_breath());
        let breath = room(1000, [39, 40, 22], [48, 48, 35]);
        assert!(breath.diffuse());
        assert!(!breath.review(1_120_000, 1_456_000, 4));
        assert!(breath.review(240_000, 1_456_000, 4));
        assert!(!room(100, [55, 56, 32], [63, 64, 45]).diffuse());
        let voice = room(1000, [38, 39, 15], [56, 50, 39]);
        assert!(voice.faint_breath());
        assert!(!voice.review(1_120_000, 1_232_000, 3));
        assert!(!room(1000, [35, 25, 5], [54, 51, 17]).faint_breath());
    }

    #[test]
    fn moving_treble_needs_both_a_room_floor_and_a_foreground_voice() {
        // Rounded 20th and 95th percentile dBFS from the same 138-second
        // café, restaurant and TV controls with and without a real whisper.
        let qualifies = |floors: [i32; 3], peaks: [i32; 3], shift: i32| {
            Room::measured(floors.map(|x| x + shift), peaks.map(|x| x + shift)).whisper_in_noise()
        };
        for shift in [0, -16] {
            assert!(qualifies([-73, -71, -95], [-56, -60, -71], shift));
            assert!(qualifies([-77, -69, -88], [-56, -60, -70], shift));
            assert!(!qualifies([-74, -73, -97], [-66, -65, -84], shift));
            assert!(!qualifies([-79, -70, -89], [-72, -63, -79], shift));
            assert!(!qualifies([-77, -78, -104], [-65, -65, -81], shift));
        }
        assert!(!qualifies([-73, -71, -95], [-56, -60, -71], 20));
        assert!(!qualifies([-89, -82, -109], [-56, -61, -71], 0));
        let room = Room::measured([-73, -71, -95], [-56, -60, -71]);
        let treble: [f32; FRAME] = std::array::from_fn(|i| {
            (std::f32::consts::TAU * 6400. * i as f32 / 16000.).sin() * 0.0005
        });
        let quiet = [0.; FRAME];
        assert!(!room.breath_in_gap([&treble[..], &quiet, &treble].into_iter()));
        assert!(room.breath_in_gap([&quiet[..], &treble, &treble].into_iter()));
    }

    #[test]
    fn high_pass_rejects_rumble_and_continuations_require_an_early_run() {
        let tone = |hz: f32| {
            (0..FRAME * 60)
                .map(|i| {
                    (std::f32::consts::TAU * hz * i as f32 / 16000.).sin()
                        * if (i / FRAME) % 7 < 4 { 0.002 } else { 0.0003 }
                })
                .collect::<Vec<_>>()
        };
        let mut low = tone(45.);
        let mut high = tone(1250.);
        remove_rumble(&mut low);
        remove_rumble(&mut high);
        let power = |s: &[f32]| s.iter().map(|x| x * x).sum::<f32>();
        assert!(power(&low) < power(&high) * 0.03);
        struct Votes(usize, usize);
        impl VoiceActivityDetector for Votes {
            fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> anyhow::Result<VadFrame<'a>> {
                if frame.iter().any(|v| v.abs() > 0.) {
                    self.0 += 1;
                }
                Ok(VadFrame::Noise)
            }
            fn last_probability(&self) -> Option<f32> {
                Some(if (self.1..self.1 + 12).contains(&self.0) {
                    0.88
                } else {
                    0.08
                })
            }
        }
        let mask = continuation(&mut tone(1250.), &mut Votes(0, 2)).unwrap();
        assert!(mask[0] && !mask[59]);
        assert!(continuation(&mut tone(1250.), &mut Votes(0, 35)).is_none());
        assert!(continuation(&mut tone(1250.), &mut Votes(0, 80)).is_none());
        assert!(continuation(&mut [0.; FRAME * 20], &mut Votes(0, 1)).is_none());
    }

    #[test]
    fn loudspeaker_through_a_mic_can_restore_bass_without_restoring_treble() {
        // Rounded dB distributions from two independent acoustic captures.
        // No audio or transcripts are required for this regression test.
        for (floor, upper) in [
            ([-67, -68, -102], [-58, -58, -84]),
            ([-67, -67, -98], [-55, -53, -80]),
            // A wider-band bulletin over the living room at two levels.
            ([-76, -78, -104], [-65, -65, -81]),
            ([-92, -94, -120], [-81, -81, -97]),
        ] {
            let mut r = Room::measured(floor, upper);
            assert!(!r.possible_playback());
            assert!(r.review(1_120_000, 1_232_000, 1));
            r.observations = 60;
            assert!(!r.distant_playback());
        }
        for (floor, upper) in [
            ([-63, -61, -84], [-50, -42, -62]), // mixed quiet speech
            ([-63, -60, -91], [-42, -35, -57]), // changing rooms
            ([-77, -83, -99], [-66, -70, -96]), // voice over fan
            ([-64, -64, -90], [-47, -49, -74]), // voice over café
        ] {
            assert!(!Room::measured(floor, upper).review(1_120_000, 1_232_000, 1));
        }
    }

    #[test]
    fn only_sustained_band_limited_speech_or_sparse_noise_needs_review() {
        fn room(n: usize, highs: usize) -> Room {
            let mut room = Room {
                observations: n,
                ..Room::default()
            };
            for (bucket, top) in room.bands.iter_mut().zip([53, 74, highs]) {
                bucket.0[30] = n / 2;
                bucket.0[top] = n - n / 2;
            }
            room.bands[0].0[45] = n / 2;
            room.bands[0].0[30] = 0;
            room
        }
        assert!(!room(50, 40).review(80, 100, 2));
        assert!(room(110, 40).review(80, 100, 2));
        let normal = room(600, 65);
        assert!(!normal.review(80, 100, 2));
        assert!(!normal.review(32_000, 960_000, 1));
        assert!(normal.review(14_400, 960_000, 1));
        assert!(normal.review(3, 100, 3));
        assert!(!Room::default().review(0, 100, 0));
    }
}
