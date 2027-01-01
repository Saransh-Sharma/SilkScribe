//! Opt-in local replay. Never read the user's library or open an audio device.
use super::*;
use crate::audio_toolkit::{vad::SmoothedVad, SileroVad};
use std::{io::Write, path::Path};
use transcribe_rs::onnx::{parakeet::ParakeetModel, Quantization};

#[test]
#[ignore = "opt-in long recordings and background noise with optional Parakeet"]
fn replay_long_recordings() -> anyhow::Result<()> {
    let dir = std::env::var("SILKSCRIBE_REPLAY_DIR")?;
    let mut output = std::fs::File::create(std::env::var("SILKSCRIBE_REPLAY_OUTPUT")?)?;
    let mut engine = std::env::var_os("SILKSCRIBE_TEST_PARAKEET")
        .map(|p| ParakeetModel::load(Path::new(&p), &Quantization::Int8))
        .transpose()?;
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("resources/models/silero_vad_v4.onnx");
    let detector = || -> anyhow::Result<Detector> {
        Ok(Arc::new(Mutex::new(Box::new(SmoothedVad::new(
            Box::new(SileroVad::new(&path, 0.3)?),
            15,
            15,
            2,
        )))))
    };
    let (main, rescue) = (detector()?, detector()?);
    let mut paths = std::fs::read_dir(dir)?.collect::<Result<Vec<_>, _>>()?;
    paths.sort_by_key(|p| p.file_name());
    for entry in paths {
        let path = entry.path();
        if path.extension().is_none_or(|e| e != "wav") {
            continue;
        }
        let name = path.file_stem().unwrap().to_string_lossy();
        let mut reader = hound::WavReader::open(&path)?;
        let spec = reader.spec();
        anyhow::ensure!(spec.channels == 1 && spec.sample_rate == 16000);
        let samples = match (spec.sample_format, spec.bits_per_sample) {
            (hound::SampleFormat::Float, 32) => {
                reader.samples().collect::<Result<Vec<f32>, _>>()?
            }
            (hound::SampleFormat::Int, 16) => reader
                .samples::<i16>()
                .map(|x| x.map(|v| v as f32 / 32768.))
                .collect::<Result<Vec<_>, _>>()?,
            _ => anyhow::bail!("Use mono float or PCM16 audio"),
        };
        let start = Instant::now();
        let mut capture = Retention::new(start, Some(main.clone()), Some(rescue.clone()));
        for frame in samples.chunks(FRAME) {
            capture.feed(frame);
            assert!(capture.pending.len() <= WINDOW);
        }
        let take = capture.finish();
        let elapsed = start.elapsed().as_millis();
        assert_eq!(take.source_samples, samples.len());
        assert!(take.samples.iter().all(|x| x.is_finite() && x.abs() <= 1.));
        assert_eq!(
            take.retained.iter().map(Range::len).sum::<usize>(),
            take.samples.len()
        );
        assert!(take.retained.windows(2).all(|w| w[0].end < w[1].start));
        assert!(take.retained.iter().all(|w| w.end <= samples.len()));
        let mut text = String::new();
        if let Some(model) = engine.as_mut().filter(|_| !take.samples.is_empty()) {
            text =
                crate::managers::transcription::passage::parakeet(model, &take.samples, true)?.text;
        }
        let retry = crate::audio_toolkit::text::implausible_speech(
            &text,
            take.samples.len() as f64 / 16_000.,
        );
        let review = take.review_before_paste
            || crate::audio_toolkit::audio::quiet::sparse_recovery(
                &text,
                take.source_samples,
                take.samples.len(),
                take.recovered_samples,
            );
        writeln!(
            output,
            "{}",
            serde_json::json!({
                "name": name, "samples": samples.len(), "kept": take.samples.len(),
                "ranges": take.retained, "recovered": take.recovered_samples,
                "detector_ms": elapsed, "text": text, "review": review, "retry": retry
            })
        )?;
    }
    Ok(())
}
