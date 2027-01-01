use super::gain::{recovery_scale, SpeechGain};
use crate::audio_toolkit::{vad::VadFrame, VoiceActivityDetector};
use std::{
    collections::VecDeque,
    ops::Range,
    sync::{Arc, Mutex},
    time::Instant,
};

pub(super) type Detector = Arc<Mutex<Box<dyn VoiceActivityDetector>>>;
const FRAME: usize = 480;
const WINDOW: usize = 6 * 16000 / FRAME;
// Leave enough unpublished context for two onset frames and the 450 ms prefill.
const CONTEXT: usize = 17;

#[derive(Debug)]
pub struct RecordedTake {
    pub samples: Vec<f32>,
    pub source_samples: usize,
    pub first_frame: Instant,
    pub retained: Vec<Range<usize>>,
    pub recovered_samples: usize,
    pub review_before_paste: bool,
}

impl RecordedTake {
    // Isolated events can be joined by the decoder into a plausible sentence.
    // Inspect their original spacing while we still have the source timeline.
    fn fragmented_recovery(&self) -> bool {
        const RATE: usize = crate::audio_toolkit::constants::WHISPER_SAMPLE_RATE as usize;
        self.source_samples >= 60 * RATE
            && self.retained.len() >= 3
            && self.samples.len() <= self.source_samples / 8
            && self.recovered_samples >= self.samples.len().div_ceil(2)
            && self.retained.iter().all(|part| part.len() <= 2 * RATE)
    }

    /// Some decoders need at least a second. This tail is never voice evidence.
    pub(crate) fn pad_for_recognition(&mut self) {
        const RATE: usize = crate::audio_toolkit::constants::WHISPER_SAMPLE_RATE as usize;
        if !self.samples.is_empty() && self.samples.len() < RATE {
            self.samples.resize(RATE * 5 / 4, 0.);
        }
    }

    fn append(&mut self, start: usize, samples: &[f32], recovered: bool) {
        let end = start + samples.len();
        let start = start.max(self.retained.last().map_or(0, |r| r.end));
        if start >= end {
            return;
        }
        if let Some(last) = self.retained.last_mut().filter(|r| r.end == start) {
            last.end = end;
        } else {
            self.retained.push(start..end);
        }
        self.samples
            .extend_from_slice(&samples[samples.len() - (end - start)..]);
        if recovered {
            self.recovered_samples += end - start;
        }
    }
}

struct DeferredFrame {
    start: usize,
    samples: [f32; FRAME],
    valid: usize,
    weak: bool,
}

/// Silero can mistake repeated short, broadband impacts for a phrase. Only
/// veto a take made entirely of such clicks, never a reply over a keyboard.
#[derive(Default)]
struct ImpulseCheck {
    clicks: usize,
    sustained: bool,
}

impl ImpulseCheck {
    fn observe(&mut self, input: &[f32]) {
        if self.sustained || input.len() != FRAME {
            return;
        }
        let mut blocks = [0f32; 6];
        let mut crossings = 0;
        let mut previous = input[0];
        for (energy, block) in blocks.iter_mut().zip(input.as_chunks::<80>().0) {
            for &v in block {
                *energy += v * v;
                crossings += usize::from(v.is_sign_positive() != previous.is_sign_positive());
                previous = v;
            }
        }
        let max = blocks.iter().copied().fold(0., f32::max);
        if max < 80. * 1e-10 {
            return;
        }
        let occupied = blocks.iter().filter(|&&p| p > max * 0.04).count();
        if occupied >= 4 && (2..=130).contains(&crossings) {
            self.sustained = true;
        } else if occupied <= 2 && crossings > 130 {
            self.clicks += 1;
        }
    }

    fn clicks_only(&self) -> bool {
        self.clicks >= 2 && !self.sustained
    }
}

pub(super) struct Retention {
    pub(super) take: RecordedTake,
    detector: Option<Detector>,
    rescue: Option<Detector>,
    gain: SpeechGain,
    impulses: ImpulseCheck,
    room: super::quiet::Room,
    pending: VecDeque<DeferredFrame>,
}

impl Retention {
    pub(super) fn new(
        first_frame: Instant,
        detector: Option<Detector>,
        rescue: Option<Detector>,
    ) -> Self {
        let rescue =
            rescue.filter(|_| std::env::var_os("SILKSCRIBE_DISABLE_SPEECH_RESCUE").is_none());
        for vad in [&detector, &rescue].into_iter().flatten() {
            vad.lock().unwrap().reset();
        }
        Self {
            take: RecordedTake {
                samples: Vec::new(),
                source_samples: 0,
                first_frame,
                retained: Vec::new(),
                recovered_samples: 0,
                review_before_paste: false,
            },
            detector,
            rescue,
            gain: SpeechGain::default(),
            impulses: ImpulseCheck::default(),
            room: super::quiet::Room::default(),
            pending: VecDeque::new(),
        }
    }

    pub(super) fn feed(&mut self, input: &[f32]) {
        let start = self.take.source_samples;
        self.take.source_samples += input.len();
        let Some(detector) = &self.detector else {
            self.take.append(start, input, false);
            return;
        };
        self.impulses.observe(input);
        if self.rescue.is_some() && (start / FRAME).is_multiple_of(3) && input.len() == FRAME {
            self.room.observe(input);
        }
        let mut frame = [0.; FRAME];
        frame[..input.len()].copy_from_slice(input);
        let raw = frame;
        let weak = self.gain.condition(&mut frame[..input.len()]);
        let mut vad = detector.lock().unwrap();
        // If the detector itself fails keep actual speech data available, but
        // never pass digital silence alone to a decoder.
        match vad.push_frame(&frame) {
            Ok(VadFrame::Speech(data)) => {
                let from = (start + FRAME).saturating_sub(data.len());
                while self.pending.back().is_some_and(|p| p.start >= from) {
                    self.pending.pop_back();
                }
                // Silero just confirmed the next phrase. Only connect a short
                // gap to a full second of preceding speech when the original
                // microphone signal also has sustained breath in that gap.
                // Recovered material cannot become the dominant evidence.
                if (2..=25).contains(&self.pending.len())
                    && self.take.recovered_samples * 2 + self.pending.len() * FRAME
                        < self.take.samples.len()
                    && self
                        .take
                        .retained
                        .last()
                        .is_some_and(|r| r.len() >= 16_000 && r.end == self.pending[0].start)
                    && self
                        .room
                        .breath_in_gap(self.pending.iter().map(|p| &p.samples[..p.valid]))
                {
                    for p in self.pending.drain(..) {
                        self.take.append(p.start, &p.samples[..p.valid], true);
                    }
                }
                Self::recover(
                    &mut self.take,
                    &self.rescue,
                    &self.room,
                    &mut self.pending,
                    0,
                );
                let valid = data.len() - (FRAME - input.len());
                self.take.append(from, &data[..valid], false);
            }
            Ok(VadFrame::Noise) => {
                if self.pending.len() == WINDOW {
                    Self::recover(
                        &mut self.take,
                        &self.rescue,
                        &self.room,
                        &mut self.pending,
                        CONTEXT,
                    );
                }
                self.pending.push_back(DeferredFrame {
                    start,
                    samples: raw,
                    valid: input.len(),
                    weak,
                });
            }
            Err(_) => {
                Self::recover(
                    &mut self.take,
                    &self.rescue,
                    &self.room,
                    &mut self.pending,
                    0,
                );
                if input.iter().any(|s| *s != 0.) {
                    self.take.append(start, input, false);
                }
            }
        }
    }

    /// For a brief isolated reply, preserve its envelope with a single bounded
    /// scale. Require several voiced-looking frames, changing energy, and a
    /// quiet peak. Constant room noise and a single click do not qualify.
    fn short_reply(pending: &VecDeque<DeferredFrame>, n: usize) -> Option<f32> {
        if !(3..=40).contains(&n) {
            return None;
        }
        let (mut weak, mut peak, mut low, mut high) = (0, 0f32, f32::MAX, 0f32);
        for f in pending.iter().take(n) {
            let mut power = 0.;
            let mut crossings = 0;
            let mut previous = f.samples[0];
            for &v in &f.samples[..f.valid] {
                peak = peak.max(v.abs());
                power += v * v;
                crossings += usize::from(previous.is_sign_positive() != v.is_sign_positive());
                previous = v;
            }
            if f.weak && (3..=110).contains(&crossings) {
                weak += 1;
                low = low.min(power);
                high = high.max(power);
            }
        }
        (weak >= 3 && high > 4. * low && peak < 0.16).then(|| (0.2 / peak).clamp(1., 4.))
    }

    /// Evaluate only the unpublished interval, on a bounded buffer. The independent
    /// recurrent state cannot affect live detection or a later turn.
    fn recover(
        take: &mut RecordedTake,
        rescue: &Option<Detector>,
        room: &super::quiet::Room,
        pending: &mut VecDeque<DeferredFrame>,
        keep: usize,
    ) {
        let n = pending.len().saturating_sub(keep);
        if n == 0 {
            return;
        }
        let Some(rescue) = rescue else {
            pending.drain(..n);
            return;
        };
        let mut vad = rescue.lock().unwrap();
        let mut diffuse = false;
        if n >= 40 {
            let raw: Vec<_> = pending
                .iter()
                .take(n)
                .flat_map(|p| p.samples.iter().copied())
                .collect();
            if let Some(decision) = super::quiet::recover(&raw, vad.as_mut()) {
                match decision {
                    // Filter only for detection. Passing the spectral mask on to
                    // recognition can erase the breath sounds of a whisper.
                    super::quiet::Decision::Speech(mask) => {
                        for (p, voiced) in pending.drain(..n).zip(mask) {
                            if voiced {
                                take.append(p.start, &p.samples[..p.valid], true);
                            }
                        }
                        return;
                    }
                    super::quiet::Decision::Background => diffuse = true,
                }
            }
        }
        let scale = recovery_scale(pending.iter().take(n).map(|p| &p.samples[..p.valid]))
            .or_else(|| Self::short_reply(pending, n));
        // Never look beyond a confirmed phrase when no near-field breath
        // motion was measured. Keep originals for both inference passes.
        let extra = (n >= 20
            && room.faint_breath()
            && take
                .retained
                .last()
                .is_some_and(|r| r.end == pending[0].start && r.len() >= 16000))
        .then(|| {
            pending
                .iter()
                .take(n)
                .flat_map(|f| f.samples)
                .collect::<Vec<_>>()
        });
        let frames = pending.drain(..n);
        let mut gain = SpeechGain::with_cap(4.);
        let mut started = false;
        if scale.is_some() {
            vad.reset();
            // Prime only the detector, never append synthetic samples. Never
            // trigger an onset by padding the end with additional silent frames.
            for _ in 0..15 {
                if !matches!(vad.push_frame(&[0.; FRAME]), Ok(VadFrame::Noise)) {
                    return;
                }
            }
        }
        let mut frames: Vec<_> = frames.collect();
        let mut mask = vec![false; n];
        let mut confident = 0;
        let mut first = None;
        for (i, p) in frames.iter_mut().enumerate() {
            if let Some(scale) = scale {
                for x in &mut p.samples[..p.valid] {
                    *x *= scale;
                }
            } else {
                if !started {
                    if !p.weak {
                        continue;
                    }
                    vad.reset();
                    started = true;
                }
                gain.process(&mut p.samples[..p.valid]);
            }
            let from = *first.get_or_insert(i);
            if let Ok(VadFrame::Speech(data)) = vad.push_frame(&p.samples) {
                let begin = (i + 1).saturating_sub(data.len() / FRAME).max(from);
                mask[begin..=i].fill(true);
                confident += usize::from(vad.last_probability().is_none_or(|p| p > 0.55));
            }
        }
        // In diffuse room noise a cold onset and its hangover can look like
        // a word. Require evidence beyond the padded ends, while allowing a
        // sustained reply over the same crowd through the original detector.
        // A quiet trailing syllable can share the same pattern. Keep the
        // usual detector decision when it directly continues a sentence
        // into a short pause. It cannot start a take on its own.
        let continuation = n < 100
            && mask[0]
            && take.retained.last().is_some_and(|previous| {
                previous.end == frames[0].start && previous.len() >= 2 * 16_000
            });
        let corroborated = extra
            .filter(|_| !mask.iter().all(|&v| v))
            .and_then(|mut input| super::quiet::continuation(&mut input, vad.as_mut()));
        let continuation = continuation || corroborated.is_some();
        if let Some(new) = corroborated {
            for (old, added) in mask.iter_mut().zip(new) {
                *old |= added;
            }
        }
        if !continuation && diffuse && confident < 8 {
            return;
        }
        // A machine starting up can excite the cold recurrent state for
        // just an instant. If the only hit is at the start of a long block
        // (shorter than pre-roll + onset + hangover), check the actual votes.
        // Preserve brief replies in silence and short push-to-talk takes.
        if !continuation
            && n >= 70
            && confident < 6
            && mask[0]
            && !mask[32..].contains(&true)
            && frames[32..]
                .iter()
                .filter(|p| p.samples.iter().any(|x| x.abs() > 0.00002))
                .count()
                * 5
                > (n - 32) * 4
        {
            return;
        }
        for (mut p, voiced) in frames.into_iter().zip(mask) {
            if !voiced {
                continue;
            }
            if let Some(scale) = scale.filter(|&s| s > 4.) {
                for sample in &mut p.samples[..p.valid] {
                    *sample /= scale;
                }
            }
            take.append(p.start, &p.samples[..p.valid], true);
        }
    }

    pub(super) fn finish(mut self) -> RecordedTake {
        Self::recover(
            &mut self.take,
            &self.rescue,
            &self.room,
            &mut self.pending,
            0,
        );
        if self.impulses.clicks_only() || self.take.samples.iter().all(|v| *v == 0.) {
            self.take.samples.clear();
            self.take.retained.clear();
            self.take.recovered_samples = 0;
        } else if self.detector.is_some() {
            self.gain.level_take(&mut self.take.samples);
        }
        let review = self.take.fragmented_recovery()
            || self.room.review(
                self.take.samples.len(),
                self.take.source_samples,
                self.take.retained.len(),
            );
        RecordedTake {
            samples: std::mem::take(&mut self.take.samples),
            source_samples: self.take.source_samples,
            first_frame: self.take.first_frame,
            retained: std::mem::take(&mut self.take.retained),
            recovered_samples: self.take.recovered_samples,
            review_before_paste: review,
        }
    }
}

impl Drop for Retention {
    fn drop(&mut self) {
        for detector in [&self.detector, &self.rescue].into_iter().flatten() {
            detector.lock().unwrap().reset();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio_toolkit::{vad::SmoothedVad, SileroVad};

    struct Threshold(f32);
    impl VoiceActivityDetector for Threshold {
        fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> anyhow::Result<VadFrame<'a>> {
            Ok(if frame.iter().any(|v| v.abs() > self.0) {
                VadFrame::Speech(frame)
            } else {
                VadFrame::Noise
            })
        }
    }

    fn threshold(value: f32) -> Option<Detector> {
        Some(Arc::new(Mutex::new(Box::new(SmoothedVad::new(
            Box::new(Threshold(value)),
            15,
            15,
            2,
        )))))
    }

    #[test]
    fn a_breath_can_bridge_confirmed_phrases_but_not_start_or_extend_a_take() {
        let run = |preceding: usize, rescued: bool, gap: usize, following: bool| {
            let detector: Detector = Arc::new(Mutex::new(Box::new(Threshold(0.01))));
            let mut capture = Retention::new(Instant::now(), Some(detector), threshold(1.));
            capture.room = super::super::quiet::Room::measured([-73, -71, -95], [-56, -60, -71]);
            let start = preceding * FRAME;
            capture.take.append(0, &vec![0.02; start], rescued);
            capture.take.source_samples = start;
            let breath: [f32; FRAME] = std::array::from_fn(|i| {
                (std::f32::consts::TAU * 6400. * i as f32 / 16000.).sin() * 0.0005
            });
            for _ in 0..gap {
                capture.feed(&breath);
            }
            if following {
                capture.feed(&[0.02; FRAME]);
            }
            capture.finish()
        };
        let full = run(40, false, 8, true);
        assert_eq!(full.retained.len(), 1);
        assert_eq!(full.retained[0], 0..49 * FRAME);
        assert_eq!(full.samples.len(), full.source_samples);
        assert_eq!(full.recovered_samples, 8 * FRAME);
        assert_eq!(run(0, false, 8, true).recovered_samples, 0);
        assert_eq!(run(20, false, 8, true).recovered_samples, 0);
        assert_eq!(run(40, true, 8, true).recovered_samples, 40 * FRAME);
        assert_eq!(run(40, false, 26, true).recovered_samples, 0);
        assert_eq!(run(40, false, 8, false).recovered_samples, 0);
    }

    #[test]
    fn dispersed_recovery_requires_review_but_connected_speech_does_not() {
        let mut take = Retention::new(Instant::now(), None, None).finish();
        take.source_samples = 80 * 16000;
        for second in [4, 30, 59, 66] {
            take.append(second * 16000, &vec![0.001; 16000], true);
        }
        assert!(take.fragmented_recovery());
        take.recovered_samples = 0;
        assert!(!take.fragmented_recovery());
        take.recovered_samples = take.samples.len();
        take.append(67 * 16000, &vec![0.001; 32000], true);
        assert!(!take.fragmented_recovery());
    }

    #[test]
    fn recognizer_padding_does_not_change_the_source_timeline() {
        let mut take = Retention::new(Instant::now(), None, None).finish();
        take.pad_for_recognition();
        assert!(take.samples.is_empty());
        take.source_samples = 32000;
        take.append(24000, &vec![0.001; 8000], true);
        take.pad_for_recognition();
        assert_eq!(take.samples.len(), 20000);
        assert_eq!(take.retained.len(), 1);
        assert_eq!(take.retained[0], 24000..32000);
        assert_eq!(take.recovered_samples, 8000);
        assert!(take.samples[8000..].iter().all(|&x| x == 0.));
    }

    #[test]
    fn bounded_recovery_preserves_source_ranges_and_partial_tail() {
        let mut capture = Retention::new(Instant::now(), threshold(0.012), threshold(0.012));
        let mut weak = [0.; FRAME];
        for chunk in weak.chunks_mut(8) {
            chunk[0] = 0.004;
            chunk[1] = -0.004;
        }
        for _ in 0..8 {
            capture.feed(&weak);
        }
        for _ in 0..WINDOW + 12 {
            capture.feed(&[0.; FRAME]);
            assert!(capture.pending.len() <= WINDOW);
        }
        for _ in 0..3 {
            capture.feed(&[0.2; FRAME]);
        }
        capture.feed(&[0.2; 7]);
        let out = capture.finish();
        assert_eq!(out.source_samples, (8 + WINDOW + 12 + 3) * FRAME + 7);
        assert_eq!(out.retained.len(), 2);
        assert!(out.recovered_samples >= 8 * FRAME);
        assert_eq!(out.retained[0].start, 0);
        assert!(out.retained[0].end < out.retained[1].start);
        assert_eq!(out.retained[1].end, out.source_samples);
        assert_eq!(
            out.retained.iter().map(Range::len).sum::<usize>(),
            out.samples.len()
        );
    }

    #[test]
    fn zeros_and_steady_dc_never_request_recovery() {
        let mut capture = Retention::new(Instant::now(), threshold(0.012), threshold(0.));
        for _ in 0..100 {
            capture.feed(&[0.; FRAME]);
            capture.feed(&[0.001; FRAME]);
        }
        assert!(capture.finish().samples.is_empty());
    }

    #[test]
    fn repeated_impacts_are_not_an_utterance_and_cannot_hide_a_reply() {
        let click: Vec<_> = (0..FRAME)
            .map(|i| {
                if i < 80 {
                    if i % 2 == 0 {
                        0.12
                    } else {
                        -0.12
                    }
                } else {
                    0.
                }
            })
            .collect();
        let mut check = ImpulseCheck::default();
        // A brief broadband burst followed by low-level room noise.
        let mut impulse = click;
        for (i, s) in impulse[80..].iter_mut().enumerate() {
            *s = if i % 2 == 0 { 1.0e-5 } else { -1.0e-5 };
        }
        check.observe(&impulse);
        assert!(!check.clicks_only());
        check.observe(&impulse);
        assert!(check.clicks_only());
        check.observe(
            &(0..FRAME)
                .map(|i| 0.002 * (i as f32 * 0.08).sin())
                .collect::<Vec<_>>(),
        );
        assert!(!check.clicks_only());
    }

    #[test]
    fn bounded_short_reply_priming_never_publishes_synthetic_frames() {
        let mut capture = Retention::new(Instant::now(), threshold(0.012), threshold(0.012));
        for rms in [0.001, 0.002, 0.004, 0.004, 0.002, 0.001] {
            let mut samples = [0.; FRAME];
            for group in samples.chunks_mut(32) {
                group[0] = rms;
                group[1] = -rms;
                group[2] = rms;
                group[3] = -rms;
            }
            capture.feed(&samples);
        }
        let out = capture.finish();
        assert_eq!(out.samples.len(), 6 * FRAME);
        assert_eq!(out.recovered_samples, out.samples.len());
        assert_eq!(out.samples[0], 0.004);
        assert_eq!(out.retained.len(), 1);
        assert_eq!(out.retained[0], 0..6 * FRAME);
    }

    // A deliberately separate reference reproduces the previous smoothing
    // behavior, including its duplicate prefill. No system microphone is opened.
    fn reference(input: &[f32], mut detector: SileroVad) -> anyhow::Result<Vec<f32>> {
        let mut buffer = VecDeque::new();
        let (mut speech, mut onset, mut hangover) = (false, 0, 0);
        let mut result = Vec::new();
        for samples in input.chunks(FRAME) {
            let mut frame = [0.; FRAME];
            frame[..samples.len()].copy_from_slice(samples);
            buffer.push_back(frame);
            if buffer.len() > 16 {
                buffer.pop_front();
            }
            let voice = detector.is_voice(&frame)?;
            if voice && !speech {
                onset += 1;
                if onset == 2 {
                    for stored in &buffer {
                        result.extend_from_slice(stored);
                    }
                    speech = true;
                    onset = 0;
                    hangover = 15;
                }
            } else if speech && (voice || hangover > 0) {
                hangover = if voice { 15 } else { hangover - 1 };
                result.extend_from_slice(&frame);
            } else {
                speech = false;
                onset = 0;
            }
        }
        Ok(result)
    }

    /// Use only a fictional test utterance. --nocapture prints its transcript
    /// when the optional local model directory is provided.
    #[test]
    #[ignore = "opt-in synthetic speech fixture and optional on-device Parakeet"]
    fn compare_quiet_speech() -> anyhow::Result<()> {
        use transcribe_rs::onnx::{
            parakeet::{ParakeetModel, ParakeetParams},
            Quantization,
        };
        let input = std::env::var("SILKSCRIBE_TEST_WAV")?;
        let mut wav = hound::WavReader::open(input)?;
        let spec = wav.spec();
        anyhow::ensure!(
            spec.channels == 1
                && spec.sample_rate == 16_000
                && spec.bits_per_sample == 16
                && spec.sample_format == hound::SampleFormat::Int,
            "Use mono PCM16 at 16 kHz"
        );
        let pcm = wav.samples::<i16>().collect::<Result<Vec<_>, _>>()?;
        anyhow::ensure!(!pcm.is_empty(), "No fixture samples");
        let mut engine = std::env::var_os("SILKSCRIBE_TEST_PARAKEET")
            .map(|p| ParakeetModel::load(std::path::Path::new(&p), &Quantization::Int8))
            .transpose()?;
        let mut decode = |mut v: Vec<f32>| -> anyhow::Result<String> {
            let Some(engine) = engine.as_mut() else {
                return Ok(String::new());
            };
            if v.is_empty() {
                return Ok(String::new());
            }
            if v.len() < 16000 {
                v.resize(20000, 0.);
            }
            Ok(engine.transcribe_with(&v, &ParakeetParams::default())?.text)
        };
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources/models/silero_vad_v4.onnx");
        let detector = || -> anyhow::Result<Detector> {
            Ok(Arc::new(Mutex::new(Box::new(SmoothedVad::new(
                Box::new(SileroVad::new(&path, 0.3)?),
                15,
                15,
                2,
            )))))
        };
        let main = detector()?;
        let rescue = detector()?;
        for level in [0, -12, -24, -36, -42, -48, -54, -60, -66, -120] {
            let scale = if level == -120 {
                0.
            } else {
                10f32.powf(level as f32 / 20.) / 32768.
            };
            let samples: Vec<_> = pcm.iter().map(|x| *x as f32 * scale).collect();
            let before = reference(&samples, SileroVad::new(&path, 0.3)?)?;
            let mut capture =
                Retention::new(Instant::now(), Some(main.clone()), Some(rescue.clone()));
            for frame in samples.chunks(FRAME) {
                capture.feed(frame);
            }
            let after = capture.finish();
            assert_eq!(after.source_samples, samples.len());
            assert!(after.samples.len() <= after.source_samples);
            assert_eq!(
                after.retained.iter().map(Range::len).sum::<usize>(),
                after.samples.len()
            );
            assert!(after.retained.windows(2).all(|w| w[0].end <= w[1].start));
            assert!(after.retained.iter().all(|s| s.end <= after.source_samples));
            assert!(after.samples.iter().all(|x| x.is_finite() && x.abs() <= 1.));
            let (before_ms, after_ms) = (before.len() / 16, after.samples.len() / 16);
            let before_text = decode(before)?;
            let after_text = decode(after.samples)?;
            if std::env::var_os("SILKSCRIBE_EXPECT_SILENCE").is_some() {
                assert!(
                    after.retained.is_empty() && after_text.is_empty(),
                    "False activation at {level} dB"
                );
            }
            if scale == 0. {
                assert!(after.retained.is_empty() && after.recovered_samples == 0);
                assert!(before_text.is_empty() && after_text.is_empty());
            }
            println!("level={} source_ms={} before_ms={before_ms} after_ms={after_ms} recovered_ms={} before={before_text:?} after={after_text:?}",
              if scale == 0. {"silence".to_owned()} else {format!("{level}dB")},
              samples.len()/16, after.recovered_samples/16);
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "long_replay.rs"]
mod long_replay;
