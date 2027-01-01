//! Keep the acoustic context bounded during long dictation. Decode every
//! retained sample once, before applying dictionary rules to the complete text.
use anyhow::Result;
use transcribe_rs::{
    onnx::parakeet::{ParakeetModel, ParakeetParams, TimestampGranularity},
    TranscriptionResult,
};

const RATE: usize = 16_000;
const LIMIT: usize = 16 * RATE;
// Even clear dictation needs an upper bound on encoder memory. A long
// alternating take can contain both bright whispers and normal speech.
const SINGLE_PASS_LIMIT: usize = 120 * RATE;

fn break_at(input: &[f32]) -> usize {
    if input.len() <= LIMIT {
        return input.len();
    }
    // Prefer a quiet 100 ms internal pause. First differences avoid choosing
    // a consonant just because low-frequency room noise is briefly quieter.
    const WIDTH: usize = RATE / 10;
    let energy = |frame: &[f32]| frame.windows(2).map(|w| (w[1] - w[0]).powi(2)).sum::<f32>();
    let (index, _) = input[9 * RATE..15 * RATE]
        .as_chunks::<WIDTH>()
        .0
        .iter()
        .enumerate()
        .map(|(i, frame)| (i, energy(frame)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .unwrap();
    9 * RATE + index * WIDTH + WIDTH / 2
}

// Leave ordinary clear speech on the existing single-pass path. Count
// sustained energy rather than a single loud key press or handling noise.
fn has_normal_level(input: &[f32]) -> bool {
    let (frames, _) = input.as_chunks::<480>();
    let mut loud = 0;
    let mut bright = 0;
    for frame in frames {
        let energy = frame.iter().map(|x| x * x).sum::<f32>();
        loud += usize::from(energy > 480. * 0.032_f32.powi(2));
        // Breath sounds may stay well below normal speech level even when
        // clearly audible. Keep their context when sustained across the take.
        if energy > 480. * 0.002_f32.powi(2) {
            let change = frame.windows(2).map(|x| (x[1] - x[0]).powi(2)).sum::<f32>();
            bright += usize::from(change > 0.24 * energy);
        }
        if loud * 5 > frames.len() || bright * 2 > frames.len() {
            return true;
        }
    }
    false
}

#[derive(Default)]
pub(crate) struct Prefix {
    samples: Vec<f32>,
    blocks: Vec<TranscriptionResult>,
}
impl Prefix {
    pub(crate) fn len(&self) -> usize {
        self.samples.len()
    }
    // The look-ahead is strictly larger than the split search window.
    // Do not speculate on a mutable recovery tail or an incomplete block.
    pub(super) fn prepare(&mut self, tail: &[f32], model: &mut ParakeetModel) -> Result<()> {
        if tail.len() < LIMIT + 6 * RATE {
            return Ok(());
        }
        let block = &tail[..break_at(tail)];
        let params = ParakeetParams {
            timestamp_granularity: Some(TimestampGranularity::Segment),
            ..Default::default()
        };
        let result = run_block(block, &mut |samples| {
            model
                .transcribe_with(samples, &params)
                .map_err(|e| anyhow::anyhow!("{e}"))
        })?;
        self.samples.extend_from_slice(block);
        self.blocks.push(result);
        Ok(())
    }
}
fn run_block(
    part: &[f32],
    transcribe: &mut impl FnMut(&[f32]) -> Result<TranscriptionResult>,
) -> Result<TranscriptionResult> {
    let peak = part.iter().map(|v| v.abs()).fold(0f32, f32::max);
    if peak > 0. && peak < 0.08 {
        let scale = (0.18 / peak).min(96.);
        transcribe(&part.iter().map(|v| v * scale).collect::<Vec<_>>())
    } else {
        transcribe(part)
    }
}
#[cfg(test)]
fn decode(
    input: &[f32],
    transcribe: impl FnMut(&[f32]) -> Result<TranscriptionResult>,
) -> Result<TranscriptionResult> {
    finish(input, None, transcribe)
}
fn finish(
    input: &[f32],
    prefix: Option<&Prefix>,
    mut transcribe: impl FnMut(&[f32]) -> Result<TranscriptionResult>,
) -> Result<TranscriptionResult> {
    if input.len() <= LIMIT || (input.len() <= SINGLE_PASS_LIMIT && has_normal_level(input)) {
        return transcribe(input);
    }
    let mut ready = prefix
        .filter(|p| input.starts_with(&p.samples))
        .into_iter()
        .flat_map(|p| p.blocks.iter());
    let mut text = Vec::new();
    let mut segments = Vec::new();
    let mut offset = 0;
    while offset < input.len() {
        let end = offset + break_at(&input[offset..]);
        let part = &input[offset..end];
        let mut result = match ready.next() {
            Some(block) => block.clone(),
            None => run_block(part, &mut transcribe)?,
        };
        result.offset_timestamps(offset as f32 / RATE as f32);
        if !result.text.trim().is_empty() {
            text.push(result.text.trim().to_owned());
        }
        segments.extend(result.segments.unwrap_or_default());
        offset = end;
    }
    Ok(TranscriptionResult {
        text: text.join(" "),
        segments: Some(segments),
    })
}

#[allow(dead_code)]
pub(crate) fn parakeet(
    model: &mut ParakeetModel,
    input: &[f32],
    dictation: bool,
) -> Result<TranscriptionResult> {
    parakeet_with_prefix(model, input, dictation, None)
}
pub(super) fn parakeet_with_prefix(
    model: &mut ParakeetModel,
    input: &[f32],
    dictation: bool,
    prefix: Option<&Prefix>,
) -> Result<TranscriptionResult> {
    let params = ParakeetParams {
        timestamp_granularity: Some(TimestampGranularity::Segment),
        ..Default::default()
    };
    let mut run = |samples: &[f32]| {
        model
            .transcribe_with(samples, &params)
            .map_err(|e| anyhow::anyhow!("Parakeet transcription failed: {}", e))
    };
    if dictation && std::env::var_os("SILKSCRIBE_DISABLE_SPEECH_GAIN").is_none() {
        finish(input, prefix, run)
    } else {
        run(input)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use transcribe_rs::TranscriptionSegment;

    fn response(word: &str) -> TranscriptionResult {
        TranscriptionResult {
            text: format!(" {word} "),
            segments: Some(vec![TranscriptionSegment {
                start: 0.,
                end: 1.,
                text: word.into(),
            }]),
        }
    }

    #[test]
    fn reuse_requires_the_exact_audio_and_unchanged_split() {
        let mut samples = vec![0.0001; 32 * RATE];
        let split = break_at(&samples);
        let prepared = Prefix {
            samples: samples[..split].to_vec(),
            blocks: vec![response("early")],
        };
        assert!(finish(&samples, Some(&prepared), |_| Ok(response("final")))
            .unwrap()
            .text
            .starts_with("early "));
        samples[8] = 0.01;
        assert!(
            !finish(&samples, Some(&prepared), |_| Ok(response("final")))
                .unwrap()
                .text
                .contains("early")
        );
        let clear = vec![0.4; 32 * RATE];
        assert_eq!(
            finish(&clear, Some(&prepared), |_| Ok(response("once")))
                .unwrap()
                .text
                .trim(),
            "once"
        );
    }

    #[test]
    fn quiet_passages_join_at_the_pause_without_lost_samples_or_timestamp_drift() {
        let mut input: Vec<_> = (0..25 * RATE + 17)
            .map(|i| if i % 64 < 32 { 0.005 } else { -0.005 })
            .collect();
        input[12 * RATE..12 * RATE + RATE / 10].fill(0.);
        let original = input.clone();
        let mut lengths = vec![];
        let result = decode(&input, |chunk| {
            lengths.push(chunk.len());
            assert!(chunk.iter().any(|x| *x > 0.17));
            Ok(response(if lengths.len() == 1 {
                "First."
            } else {
                "Last."
            }))
        })
        .unwrap();
        assert_eq!(lengths, [12 * RATE + RATE / 20, 13 * RATE - RATE / 20 + 17]);
        assert_eq!(result.text, "First. Last.");
        let segments = result.segments.unwrap();
        assert_eq!(segments.len(), 2);
        assert_eq!(segments[1].start, 12.05);
        assert_eq!(segments[1].end, 13.05);
        assert_eq!(input, original);
    }

    #[test]
    fn long_normal_dictation_cannot_bypass_the_encoder_budget() {
        let input = vec![0.08; SINGLE_PASS_LIMIT + RATE];
        let mut seen = 0;
        decode(&input, |chunk| {
            assert!(chunk.len() <= LIMIT);
            assert_eq!(chunk, &input[seen..seen + chunk.len()]);
            seen += chunk.len();
            Ok(response("More."))
        })
        .unwrap();
        assert_eq!(seen, input.len());
    }

    #[test]
    fn ordinary_and_short_takes_stay_single_pass_and_failures_are_atomic() {
        for take in [vec![0.08; RATE * 40], vec![0.001; LIMIT]] {
            let mut calls = 0;
            decode(&take, |chunk| {
                calls += 1;
                assert_eq!(chunk, take);
                Ok(response("Hi"))
            })
            .unwrap();
            assert_eq!(calls, 1);
        }
        let mut calls = 0;
        let mut input = vec![0.00001; RATE * 35];
        input[10] = 0.7;
        let result = decode(&input, |_| {
            calls += 1;
            anyhow::ensure!(calls < 2, "decoder unavailable");
            Ok(response("First"))
        });
        assert!(result.is_err());
        assert_eq!(calls, 2);
    }
}
