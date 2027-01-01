//! Incremental decoder: bounded buffers, never load an entire imported file into RAM.
use crate::audio_toolkit::{
    audio::{quiet, MeetingGain},
    SileroVad,
};
use anyhow::{bail, Result};
use std::{
    fs::File,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use symphonia::core::{
    audio::SampleBuffer, codecs::DecoderOptions, formats::FormatOptions, io::MediaSourceStream,
    meta::MetadataOptions, probe::Hint,
};

/// Undecodable packets in a row after which a file counts as unreadable.
const MAX_BAD_PACKETS: u32 = 100;

#[derive(serde::Serialize, specta::Type)]
pub struct FileInspection {
    pub path: String,
    pub bytes: u64,
    pub duration: Option<f64>,
    pub error: Option<String>,
}
pub fn inspect(input: &Path) -> Result<(u64, Option<f64>)> {
    let extension = input
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !["wav", "mp3", "m4a", "flac", "ogg"].contains(&extension.as_str()) {
        bail!("This audio format isn't supported.");
    }
    let file = File::open(input)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() == 0 {
        bail!("This file is empty.");
    }
    let source = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    hint.with_extension(&extension);
    let reader = symphonia::default::get_probe()
        .format(
            &hint,
            source,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )?
        .format;
    let track = reader
        .default_track()
        .ok_or_else(|| anyhow::anyhow!("No audio found in this file."))?;
    symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default())?;
    let duration = track
        .codec_params
        .n_frames
        .zip(track.codec_params.sample_rate)
        .filter(|(_, rate)| *rate > 0)
        .map(|(frames, rate)| frames as f64 / rate as f64);
    Ok((metadata.len(), duration))
}

/// A plain average can cancel an inverted stereo pair entirely or halve
/// speech on a single populated channel. Preserve ordinary stereo downmix.
fn stereo_weights(samples: &[f32], channels: usize) -> Option<(f32, f32)> {
    if channels != 2 {
        return None;
    }
    let (mut a, mut b, mut dot) = (0f64, 0f64, 0f64);
    for pair in samples.as_chunks::<2>().0 {
        let (x, y) = (f64::from(pair[0]), f64::from(pair[1]));
        a += x * x;
        b += y * y;
        dot += x * y;
    }
    if a == 0. {
        return Some((0., 1.));
    }
    if b == 0. {
        return Some((1., 0.));
    }
    if dot < -0.95 * (a * b).sqrt() {
        return Some((0.5, -0.5));
    }
    Some((0.5, 0.5))
}

pub(super) enum SpeechCopy {
    Source(PathBuf),
    Processed(tempfile::TempPath),
}

impl SpeechCopy {
    pub(super) fn path(&self) -> &Path {
        match self {
            Self::Source(p) => p,
            Self::Processed(p) => p,
        }
    }
}

fn limited_mix(a: f32, b: f32) -> f32 {
    let sum = a + b;
    let excess = sum.abs() - 0.75;
    if excess <= 0. {
        sum
    } else {
        (0.75 + excess / (1. + 4. * excess)).copysign(sum)
    }
}

/// Avoid amplifying a strongly correlated, attenuated copy of recent call
/// audio on the mic. This only vetoes extra gain, never drops samples or
/// deduplicates words. Unrelated quiet speech remains eligible during crosstalk.
#[derive(Default)]
struct EchoReference {
    recent: std::collections::VecDeque<Vec<f32>>,
}

impl EchoReference {
    fn observe(&mut self, microphone: &[f32], system: &[f32]) -> bool {
        if self.recent.len() >= 7 {
            self.recent.pop_front();
        }
        self.recent.push_back(system.to_vec());
        if microphone.len() < 160 {
            return false;
        }
        let power = microphone.iter().map(|v| v * v).sum::<f32>();
        if power <= 1e-8 || power >= 0.024 * 0.024 * microphone.len() as f32 {
            return false;
        }
        self.recent.iter().any(|src| {
            if src.len() != microphone.len() {
                return false;
            }
            let reference = src.iter().map(|v| v * v).sum::<f32>();
            if reference < power * 4. {
                return false;
            }
            let dot = microphone.iter().zip(src).map(|(a, b)| a * b).sum::<f32>();
            dot * dot > 0.96 * power * reference
        })
    }
}

/// Use a separate recurrent state for confirmation. A missing or disabled
/// detector must not prevent recording, playback or final processing.
pub(super) fn quiet_detector(app: &tauri::AppHandle) -> Option<SileroVad> {
    use tauri::Manager;
    if std::env::var_os("SILKSCRIBE_DISABLE_SPEECH_GAIN").is_some()
        || std::env::var_os("SILKSCRIBE_DISABLE_SPEECH_RESCUE").is_some()
    {
        return None;
    }
    let path = app
        .path()
        .resolve(
            "resources/models/silero_vad_v4.onnx",
            tauri::path::BaseDirectory::Resource,
        )
        .ok()?;
    SileroVad::new(path, 0.3).ok()
}

/// Never replace the playable recording. Use the authorized mix if a sidecar
/// cannot be verified, if storage is constrained, or if no frame changed.
pub(super) fn speech_copy(
    mix: &Path,
    isolated_tracks_allowed: bool,
    breaks: Option<&[f64]>,
    mut detector: Option<SileroVad>,
    cancelled: &AtomicBool,
) -> Result<SpeechCopy> {
    let mut reader = hound::WavReader::open(mix)?;
    let spec = reader.spec();
    let dir = mix.parent().unwrap_or_else(|| Path::new("."));
    if spec.channels != 1
        || spec.sample_rate != 16000
        || spec.sample_format != hound::SampleFormat::Float
        || fs4::available_space(dir).unwrap_or_default()
            < reader.duration() as u64 * 4 + 64 * 1024 * 1024
    {
        return Ok(SpeechCopy::Source(mix.to_owned()));
    }
    let track = |suffix| {
        let path = mix.with_extension(suffix);
        if !isolated_tracks_allowed || path.is_symlink() || !path.is_file() {
            return None;
        }
        let side = hound::WavReader::open(path).ok()?;
        (side.spec() == spec && side.duration() <= reader.duration())
            .then(|| side.into_samples::<f32>())
    };
    let mut tracks = track("wav.mic.wav").zip(track("wav.system.wav"));
    let prefix = format!(
        "{}.speech-",
        mix.file_name().unwrap_or_default().to_string_lossy()
    );
    let tmp = tempfile::Builder::new()
        .prefix(&prefix)
        .suffix(".partial.wav")
        .tempfile_in(dir)?;
    let (file, path) = tmp.into_parts();
    let mut output = hound::WavWriter::new(std::io::BufWriter::new(file), spec)?;
    let mut gains = [MeetingGain::default(), MeetingGain::default()];
    let mut echo = EchoReference::default();
    let mut positions = breaks
        .unwrap_or_default()
        .iter()
        .map(|t| (t * 16000.).round() as usize)
        .peekable();
    let (mut input, mut left, mut right) = ([0f32; 480], [0f32; 480], [0f32; 480]);
    let (mut changed, mut cursor) = (false, 0);
    let len = reader.duration() as usize;
    let mut stream = reader.samples::<f32>();
    let mut block = Vec::with_capacity(160 * 480);
    let mut echo_in_block = false;
    while cursor < len {
        if cancelled.load(Ordering::Relaxed) {
            bail!("Cancelled");
        }
        while positions.peek().is_some_and(|&at| at <= cursor) {
            positions.next();
            echo = EchoReference::default();
            gains = [MeetingGain::default(), MeetingGain::default()];
        }
        let n = 480.min(positions.peek().copied().unwrap_or(len).min(len) - cursor);
        for value in &mut input[..n] {
            *value = stream
                .next()
                .ok_or_else(|| anyhow::anyhow!("Incomplete recording"))??;
            if !value.is_finite() {
                bail!("Invalid audio samples");
            }
        }
        if let Some((a, b)) = &mut tracks {
            let mut valid = true;
            for i in 0..n {
                left[i] = a.next().unwrap_or(Ok(0.)).unwrap_or(f32::NAN);
                right[i] = b.next().unwrap_or(Ok(0.)).unwrap_or(f32::NAN);
                // Fail closed if an old track disagrees with the current mix.
                valid &= limited_mix(left[i], right[i]) == input[i];
            }
            if !valid {
                tracks = None;
                gains = [MeetingGain::default(), MeetingGain::default()];
            }
        }
        if tracks.is_none() {
            left[..n].copy_from_slice(&input[..n]);
        }
        if tracks.is_some() && echo.observe(&left[..n], &right[..n]) {
            echo_in_block = true;
            gains[0] = MeetingGain::default();
        } else {
            gains[0].process(&mut left[..n]);
        }
        if tracks.is_some() {
            gains[1].process(&mut right[..n]);
        }
        for i in 0..n {
            let y = if tracks.is_some() {
                limited_mix(left[i], right[i])
            } else {
                left[i]
            };
            changed |= y != input[i];
            block.push(y);
        }
        cursor += n;
        if block.len() >= 160 * 480 || cursor == len || positions.peek() == Some(&cursor) {
            if let Some(vad) = detector.as_mut().filter(|_| !echo_in_block) {
                changed |= quiet::level_meeting(&mut block, vad).is_some();
            }
            for value in block.drain(..) {
                output.write_sample(value)?;
            }
            echo_in_block = false;
        }
    }
    output.finalize()?;
    Ok(if changed {
        SpeechCopy::Processed(path)
    } else {
        SpeechCopy::Source(mix.to_owned())
    })
}

pub fn decode(input: &Path, output: &Path, cancelled: &AtomicBool) -> Result<f64> {
    let source = MediaSourceStream::new(Box::new(File::open(input)?), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = input.extension().and_then(|s| s.to_str()) {
        hint.with_extension(ext);
    }
    let mut reader = symphonia::default::get_probe()
        .format(
            &hint,
            source,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )?
        .format;
    let track = reader
        .default_track()
        .ok_or_else(|| anyhow::anyhow!("No audio found in this file."))?;
    let track_id = track.id;
    let mut decoder =
        symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default())?;
    let mut writer = hound::WavWriter::create(
        output,
        hound::WavSpec {
            channels: 1,
            sample_rate: 16000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        },
    )?;
    let mut count = 0u64;
    let mut input_frames = 0u64;
    let mut delay = 0usize;
    let mut resampler: Option<rubato::SincFixedIn<f32>> = None;
    let mut pending = Vec::new();
    let mut rate = 0;
    let mut bad_packets = 0u32;
    use rubato::Resampler;
    loop {
        if cancelled.load(Ordering::Relaxed) {
            bail!("Cancelled");
        }
        let packet = match reader.next_packet() {
            Ok(p) => p,
            Err(symphonia::core::errors::Error::IoError(e))
                if e.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break
            }
            Err(e) => return Err(e.into()),
        };
        if packet.track_id() != track_id {
            continue;
        }
        // A corrupt packet (e.g. an MP3 cut mid-stream) is skipped, as
        // players do; only a long run of them means the file is unreadable.
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => {
                bad_packets = 0;
                decoded
            }
            Err(symphonia::core::errors::Error::DecodeError(error)) => {
                bad_packets += 1;
                log::warn!("Skipping an undecodable audio packet: {error}");
                if bad_packets >= MAX_BAD_PACKETS {
                    bail!("This audio file is damaged and couldn't be read.");
                }
                continue;
            }
            Err(error) => return Err(error.into()),
        };
        let spec = *decoded.spec();
        if rate != spec.rate {
            if rate != 0 {
                bail!("Audio sample rate changes within this file are unsupported");
            }
            rate = spec.rate;
            if rate != 16000 {
                resampler = Some(rubato::SincFixedIn::<f32>::new(
                    16000.0 / rate as f64,
                    1.0,
                    rubato::SincInterpolationParameters {
                        sinc_len: 128,
                        f_cutoff: 0.95,
                        interpolation: rubato::SincInterpolationType::Linear,
                        oversampling_factor: 128,
                        window: rubato::WindowFunction::BlackmanHarris2,
                    },
                    4096,
                    1,
                )?);
                delay = resampler.as_ref().unwrap().output_delay();
            }
        }
        let mut samples = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        samples.copy_interleaved_ref(decoded);
        input_frames += (samples.samples().len() / spec.channels.count()) as u64;
        let weights = stereo_weights(samples.samples(), spec.channels.count());
        for frame in samples.samples().chunks(spec.channels.count()) {
            let mono = match (frame, weights) {
                ([left, right], Some((l, r))) => l * left + r * right,
                _ => frame.iter().copied().sum::<f32>() / frame.len() as f32,
            };
            if !mono.is_finite() {
                bail!("Invalid audio samples");
            }
            if rate == 16000 {
                writer.write_sample(mono)?;
                count += 1;
            } else {
                pending.push(mono);
            }
        }
        while pending.len() >= 4096 {
            let block: Vec<f32> = pending.drain(..4096).collect();
            let out = resampler.as_mut().unwrap().process(&[block], None)?;
            for value in &out[0] {
                if delay > 0 {
                    delay -= 1;
                    continue;
                }
                writer.write_sample(*value)?;
                count += 1;
            }
        }
    }
    if let Some(resampler) = &mut resampler {
        let expected = (input_frames as f64 * 16000.0 / rate as f64).round() as u64;
        while count < expected {
            // A codec can end exactly on our input-block boundary. Rubato treats
            // Some(empty) as a missing channel; pad the final block explicitly.
            pending.resize(4096, 0.0);
            let out = resampler.process(&[pending], None)?;
            pending = vec![0.0; 4096];
            for value in &out[0] {
                if delay > 0 {
                    delay -= 1;
                    continue;
                }
                if count == expected {
                    break;
                }
                writer.write_sample(*value)?;
                count += 1;
            }
        }
    }
    writer.finalize()?;
    if count == 0 {
        bail!("Couldn't read any audio in this file.");
    }
    Ok(count as f64 / 16000.0)
}

/// A later speaker pass can run after meeting cleanup has removed the
/// normalized copy. Only the document's current audio is authoritative.
/// Redaction unsets that path until the silenced mix is committed.
pub(super) fn speaker_audio(
    media: &Path,
    id: &str,
    current: Option<&Path>,
    cancelled: &AtomicBool,
) -> Result<PathBuf> {
    let Some(source) = current else {
        bail!("Speaker identification needs a recording.");
    };
    if cancelled.load(Ordering::Relaxed) {
        bail!("Cancelled");
    }
    let name = source
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    if source.parent() != Some(media)
        || !name.starts_with(&format!("{id}."))
        || source.is_symlink()
        || !source.is_file()
    {
        bail!("The managed recording is unavailable.");
    }
    // The native mix and masked replacements are already ready for MeetingCore.
    // Never consult old normalized or recovery tracks for a masked recording.
    let ready = |path: &Path| {
        hound::WavReader::open(path).is_ok_and(|r| {
            r.duration() > 0 && r.spec().channels == 1 && r.spec().sample_rate == 16000
        })
    };
    if ready(source) {
        return Ok(source.to_owned());
    }
    if name.starts_with(&format!("{id}.masked-")) {
        bail!("The redacted recording could not be verified.");
    }

    // Imports may still need decoding or resampling. Publish only complete
    // audio, using the same cache as the initial transcription.
    let normalized = media.join(format!("{id}.pcm.wav"));
    if !normalized.is_symlink() && ready(&normalized) {
        return Ok(normalized);
    }
    let temp = normalized.with_extension("partial.wav");
    if temp.is_symlink() {
        bail!("Invalid audio cache path.");
    }
    decode(source, &temp, cancelled)?;
    std::fs::rename(temp, &normalized)?;
    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imported_stereo_preserves_single_sided_and_inverted_channels() {
        assert_eq!(stereo_weights(&[0., 0.001, 0., -0.001], 2), Some((0., 1.)));
        assert_eq!(stereo_weights(&[0.001, 0., -0.001, 0.], 2), Some((1., 0.)));
        assert_eq!(
            stereo_weights(&[0.1, -0.1, -0.2, 0.2], 2),
            Some((0.5, -0.5))
        );
        assert_eq!(stereo_weights(&[0.2, 0.2, -0.2, -0.2], 2), Some((0.5, 0.5)));
        assert_eq!(stereo_weights(&[0.1], 1), None);
    }

    #[test]
    fn suppress_only_extra_gain_on_delayed_call_bleed_not_double_talk() {
        let mut echo = EchoReference::default();
        let remote: Vec<_> = (0..480)
            .map(|i| if i % 7 == 0 { 0.2 } else { -0.04 })
            .collect();
        let delayed: Vec<_> = remote.iter().map(|s| s * 0.02).collect();
        let quiet: Vec<_> = (0..480)
            .map(|i| if i % 5 == 0 { 0.005 } else { -0.001 })
            .collect();
        assert!(!echo.observe(&quiet, &remote));
        assert!(echo.observe(&delayed, &[0.; 480]));
        for _ in 0..7 {
            assert!(!echo.observe(&quiet, &[0.; 480]));
        }
        assert!(!echo.observe(&delayed, &[0.; 480]));
    }

    #[test]
    fn independent_gain_preserves_mix_and_never_reopens_muted_audio() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let mix = dir.path().join("pair.wav");
        let write = |path: &Path, base: f32, level: f32| -> Result<()> {
            let mut file = hound::WavWriter::create(
                path,
                hound::WavSpec {
                    sample_rate: 16000,
                    channels: 1,
                    bits_per_sample: 32,
                    sample_format: hound::SampleFormat::Float,
                },
            )?;
            for i in 0..4801 {
                file.write_sample(
                    base + match i % 8 {
                        0 => level,
                        1 => -level,
                        _ => 0.,
                    },
                )?;
            }
            file.finalize()?;
            Ok(())
        };
        write(&mix, 0.2, 0.004)?;
        write(&mix.with_extension("wav.mic.wav"), 0., 0.004)?;
        write(&mix.with_extension("wav.system.wav"), 0.2, 0.)?;
        let bytes = std::fs::read(&mix)?;
        let cancel = AtomicBool::new(false);
        let temp;
        {
            let balanced = speech_copy(&mix, true, Some(&[0.12]), None, &cancel)?;
            temp = balanced.path().to_owned();
            assert_ne!(temp, mix);
            let mut reader = hound::WavReader::open(&temp)?;
            assert_eq!(reader.duration(), 4801);
            assert!(reader.samples::<f32>().nth(960).unwrap()? > 0.204);
            assert_eq!(std::fs::read(&mix)?, bytes);
        }
        assert!(!temp.exists());
        assert_eq!(speech_copy(&mix, false, None, None, &cancel)?.path(), mix);
        write(&mix, 0., 0.)?;
        assert_eq!(speech_copy(&mix, true, None, None, &cancel)?.path(), mix);
        cancel.store(true, Ordering::Relaxed);
        assert!(speech_copy(&mix, true, None, None, &cancel).is_err());
        assert_eq!(std::fs::read_dir(dir.path())?.count(), 3);
        Ok(())
    }
    #[test]
    fn speaker_retry_uses_current_mix_after_cleanup_and_never_revives_redacted_audio() -> Result<()>
    {
        let dir = tempfile::tempdir()?;
        let media = dir.path();
        let cancelled = AtomicBool::new(false);
        let mix = media.join("m.wav");
        let masked = media.join("m.masked-4.wav");
        let pcm = media.join("m.pcm.wav");
        let write = |path: &Path, sample: f32| -> Result<()> {
            let mut out = hound::WavWriter::create(
                path,
                hound::WavSpec {
                    channels: 1,
                    sample_rate: 16000,
                    bits_per_sample: 32,
                    sample_format: hound::SampleFormat::Float,
                },
            )?;
            out.write_sample(sample)?;
            out.finalize()?;
            Ok(())
        };
        write(&mix, 0.75)?;
        assert_eq!(speaker_audio(media, "m", Some(&mix), &cancelled)?, mix);
        assert!(!pcm.exists());
        write(&pcm, 0.75)?;
        assert!(speaker_audio(media, "m", None, &cancelled).is_err());
        assert!(speaker_audio(media, "m", Some(&masked), &cancelled).is_err());
        write(&masked, 0.)?;
        let selected = speaker_audio(media, "m", Some(&masked), &cancelled)?;
        assert_eq!(selected, masked);
        assert_eq!(
            hound::WavReader::open(selected)?
                .samples::<f32>()
                .next()
                .unwrap()?,
            0.
        );
        std::fs::write(&masked, b"corrupt")?;
        assert!(speaker_audio(media, "m", Some(&masked), &cancelled).is_err());
        Ok(())
    }

    #[test]
    fn speaker_retry_normalizes_an_import_when_its_cache_is_missing() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let media = dir.path();
        let managed = media.join("import.mp3");
        let fixture =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/audio/tone.mp3");
        std::fs::copy(fixture, &managed)?;
        let cancelled = AtomicBool::new(true);
        assert!(speaker_audio(media, "import", Some(&managed), &cancelled).is_err());
        assert!(!media.join("import.pcm.wav").exists());
        cancelled.store(false, Ordering::Relaxed);
        let decoded = speaker_audio(media, "import", Some(&managed), &cancelled)?;
        assert_eq!(decoded, media.join("import.pcm.wav"));
        let reader = hound::WavReader::open(decoded)?;
        assert_eq!(
            (reader.spec().channels, reader.spec().sample_rate),
            (1, 16000)
        );
        Ok(())
    }

    #[test]
    fn all_advertised_containers_decode_with_bundled_codecs() {
        let dir = tempfile::tempdir().unwrap();
        for extension in ["wav", "mp3", "m4a", "flac", "ogg"] {
            let source = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join(format!("../tests/fixtures/audio/tone.{extension}"));
            let (bytes, _) =
                inspect(&source).unwrap_or_else(|error| panic!("{extension}: {error}"));
            assert!(bytes > 0);
            let output = dir.path().join(format!("{extension}.wav"));
            let length = decode(&source, &output, &AtomicBool::new(false))
                .unwrap_or_else(|error| panic!("{extension}: {error}"));
            assert!(
                (length - 1.0).abs() < 0.15,
                "{extension}: duration {length}"
            );
            let mut reader = hound::WavReader::open(output).unwrap();
            assert!(reader
                .samples::<f32>()
                .map(Result::unwrap)
                .any(|sample| sample.abs() > 0.01));
        }
    }
    #[test]
    fn sixteen_khz_pcm_preserves_exact_samples_including_final_tail() {
        let root = tempfile::tempdir().unwrap();
        let input = root.path().join("input.wav");
        let output = root.path().join("normalized.wav");
        let mut wav = hound::WavWriter::create(
            &input,
            hound::WavSpec {
                channels: 1,
                sample_rate: 16000,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            },
        )
        .unwrap();
        let values = (0..32003)
            .map(|i| if i % 2 == 0 { i as i16 } else { -(i as i16) })
            .collect::<Vec<_>>();
        for v in &values {
            wav.write_sample(*v).unwrap();
        }
        wav.finalize().unwrap();
        decode(&input, &output, &AtomicBool::new(false)).unwrap();
        let samples = hound::WavReader::open(output)
            .unwrap()
            .into_samples::<f32>()
            .map(|x| x.unwrap())
            .collect::<Vec<_>>();
        assert_eq!(samples.len(), values.len());
        assert!(samples
            .iter()
            .zip(&values)
            .all(|(value, original)| *value == f32::from(*original) / 32768.));
    }

    #[test]
    fn resampling_preserves_duration_and_stereo_speech() {
        let dir = tempfile::tempdir().unwrap();
        for rate in [16000, 44100, 48000] {
            let input = dir.path().join(format!("{rate}.wav"));
            let output = dir.path().join(format!("{rate}-out.wav"));
            let mut writer = hound::WavWriter::create(
                &input,
                hound::WavSpec {
                    channels: 2,
                    sample_rate: rate,
                    bits_per_sample: 16,
                    sample_format: hound::SampleFormat::Int,
                },
            )
            .unwrap();
            for i in 0..rate {
                let value = ((i as f32 * 440.0 / rate as f32 * std::f32::consts::TAU).sin()
                    * 16000.0) as i16;
                writer.write_sample(value).unwrap();
                writer.write_sample(value).unwrap();
            }
            writer.finalize().unwrap();
            let duration = decode(&input, &output, &AtomicBool::new(false)).unwrap();
            assert_eq!(duration, 1.0);
            let mut reader = hound::WavReader::open(output).unwrap();
            assert_eq!(reader.duration(), 16000);
            let samples: Vec<f32> = reader.samples().map(Result::unwrap).collect();
            assert!(samples[1000..15000].iter().any(|v| v.abs() > 0.4));
        }
    }
    #[test]
    fn rejects_cancelled_and_corrupt_input() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("bad.mp3");
        std::fs::write(&input, b"not audio").unwrap();
        assert!(decode(&input, &dir.path().join("out.wav"), &AtomicBool::new(false)).is_err());
    }
}

/// Keep copying cancellable, bounded, and durable before the document is queued.
pub fn partial_copy_path(media: &Path, input: &Path) -> Result<std::path::PathBuf> {
    use sha2::{Digest, Sha256};
    let canonical = std::fs::canonicalize(input).or_else(|error| {
        if input.is_absolute() {
            Ok(input.to_path_buf())
        } else {
            Err(error)
        }
    })?;
    let fingerprint = format!(
        "{:x}",
        Sha256::digest(canonical.to_string_lossy().as_bytes())
    );
    Ok(media.join(format!(".copy-{fingerprint}.partial")))
}
pub fn copy_audio(
    input: &Path,
    output: &Path,
    cancelled: &AtomicBool,
    mut progress: impl FnMut(u64),
) -> Result<()> {
    use std::io::{Read, Seek, SeekFrom, Write};
    let mut source = File::open(input)?;
    let source_length = source.metadata()?.len();
    let source_modified = source.metadata()?.modified()?;
    let mut target = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(output)?;
    let mut buffer = vec![0u8; 1024 * 1024];
    // Validate the entire saved prefix before trusting a resumed copy. This
    // catches changed originals and partially written/corrupt output without
    // holding the recording in memory or downloading anything again.
    let resume = target.metadata()?.len().min(source_length);
    let mut previous = vec![0u8; buffer.len()];
    let mut copied = 0u64;
    while copied < resume {
        if cancelled.load(Ordering::Relaxed) {
            bail!("Import cancelled");
        }
        let n = (resume - copied).min(buffer.len() as u64) as usize;
        source.read_exact(&mut buffer[..n])?;
        target.read_exact(&mut previous[..n])?;
        if buffer[..n] != previous[..n] {
            break;
        }
        copied += n as u64;
        progress(copied);
    }
    target.set_len(copied)?;
    source.seek(SeekFrom::Start(copied))?;
    target.seek(SeekFrom::Start(copied))?;
    loop {
        if cancelled.load(Ordering::Relaxed) {
            target.sync_all()?;
            bail!("Import cancelled");
        }
        let n = source.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        target.write_all(&buffer[..n])?;
        copied += n as u64;
        progress(copied);
    }
    target.sync_all()?;
    if copied != source_length
        || source.metadata()?.len() != source_length
        || source.metadata()?.modified()? != source_modified
    {
        bail!("The file changed while importing. Try again once it's saved.");
    }
    Ok(())
}
#[cfg(test)]
mod copy_tests {
    use super::*;
    #[test]
    fn cancellation_stops_copy_between_bounded_blocks() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("input.wav");
        let output = dir.path().join("copy.partial");
        std::fs::write(&input, vec![1u8; 3 * 1024 * 1024]).unwrap();
        let cancelled = AtomicBool::new(false);
        let result = copy_audio(&input, &output, &cancelled, |_| {
            cancelled.store(true, Ordering::SeqCst)
        });
        assert!(result.is_err());
        assert_eq!(std::fs::metadata(&output).unwrap().len(), 1024 * 1024);
        assert_eq!(std::fs::metadata(input).unwrap().len(), 3 * 1024 * 1024);
    }
    #[test]
    fn resumed_copy_validates_and_repairs_saved_prefix() {
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("input.wav");
        let output = dir.path().join("copy.partial");
        let bytes = vec![7u8; 3 * 1024 * 1024 + 37];
        std::fs::write(&input, &bytes).unwrap();
        std::fs::write(&output, &bytes[..1024 * 1024]).unwrap();
        copy_audio(&input, &output, &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!(std::fs::read(&output).unwrap(), bytes);
        let mut corrupt = bytes.clone();
        corrupt[1024 * 1024 + 9] = 1;
        corrupt.extend_from_slice(b"trailing bytes");
        std::fs::write(&output, corrupt).unwrap();
        copy_audio(&input, &output, &AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!(std::fs::read(&output).unwrap(), bytes);
    }
}
