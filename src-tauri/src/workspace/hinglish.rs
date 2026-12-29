//! Diarization precedes ASR. A worker owns its weights for a whole stage.
//! Mixed-script text travels only through pipes, never the document store.
use super::{packs, types::*, worker, Workspace};
use anyhow::{bail, ensure, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

// The translation worker leaves this marker in the editable, timestamped
// transcript. A flagged turn is never evidence for generated content.
pub(super) const REVIEW: &str = "[Translation unclear. Check audio.]";

pub fn supported(model: &str) -> bool {
    matches!(model, "indic-flex" | "maya" | "trelis")
}

pub fn verify_runtime(app: &tauri::AppHandle, model: &str) -> Result<()> {
    if !cfg!(all(
        target_os = "macos",
        target_arch = "aarch64",
        not(feature = "mac-app-store")
    )) {
        bail!("This meeting workflow requires Apple silicon and macOS 15 or later.")
    }
    if sysinfo::System::os_version()
        .and_then(|v| v.split('.').next()?.parse::<u32>().ok())
        .unwrap_or(0)
        < 15
    {
        bail!("This meeting workflow requires macOS 15 or later.")
    }
    worker::named_binary(app, "MeetingCore")?;
    worker::named_binary(app, "translation-worker")?;
    if model != "indic-flex" {
        worker::named_binary(app, "hinglish-worker")?;
    }
    Ok(())
}

// Break overlaps into disjoint intervals. Do not duplicate the same audio or
// pick a speaker just because one name sorted first.
pub(super) fn plan(
    turns: &[SpeakerTurn],
    duration: f64,
    window: usize,
) -> Result<Vec<SpeakerTurn>> {
    use std::collections::BTreeMap;
    ensure!(
        window > 0 && duration.is_finite() && duration >= 0.,
        "Invalid audio length"
    );
    let mut events = Vec::new();
    for t in turns {
        ensure!(
            t.start.is_finite()
                && t.end.is_finite()
                && t.start >= 0.
                && t.end > t.start
                && t.end <= duration + 0.02
                && !t.speaker.is_empty(),
            "Invalid diarization range"
        );
        if t.start >= duration {
            continue;
        }
        let start = (t.start * 16000.).round() as usize;
        let end = (t.end.min(duration) * 16000.).round() as usize;
        if end > start {
            events.push((start, 1, &t.speaker));
            events.push((end, -1, &t.speaker));
        }
    }
    events.sort();
    let mut active = BTreeMap::new();
    let mut cursor = 0;
    let mut clips = vec![];
    for (at, delta, id) in events {
        if !active.is_empty() && at > cursor {
            let speaker = if active.len() == 1 {
                active.keys().next().cloned().unwrap_or_default()
            } else {
                String::new()
            };
            while cursor < at {
                let next = at.min(cursor.saturating_add(window));
                clips.push(SpeakerTurn {
                    start: cursor as f64 / 16000.,
                    end: next as f64 / 16000.,
                    speaker: speaker.clone(),
                });
                cursor = next;
            }
        }
        cursor = at;
        let count = active.entry(id.clone()).or_insert(0i32);
        *count += delta;
        if *count == 0 {
            active.remove(id);
        }
    }
    Ok(clips)
}

/// Keep only turn boundaries in a failed job. No ASR text, embeddings or
/// screen observations can enter this file. The audio hash catches replacement
/// with an equal-duration mix, including an interrupted redaction.
fn turn_key(audio: &Path, model: &Path, runtime: &Path, cancel: &AtomicBool) -> Result<String> {
    let mut hash = Sha256::new();
    hash.update(b"nemotron-fast128-v1");
    hash.update(worker::fingerprint(runtime)?);
    hash.update(std::fs::read(model.join("installed.json"))?);
    let mut file = std::fs::File::open(audio)?;
    let mut buffer = vec![0; 128 * 1024];
    loop {
        ensure!(!cancel.load(Ordering::Relaxed), "Cancelled");
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    Ok(format!("{:x}", hash.finalize()))
}

#[derive(serde::Serialize, serde::Deserialize)]
struct TurnCheckpoint {
    key: String,
    turns: Vec<SpeakerTurn>,
}

fn cached_turns(path: &Path, key: &str, duration: f64) -> Option<Vec<SpeakerTurn>> {
    if std::fs::metadata(path).ok()?.len() > 64 * 1024 * 1024 {
        return None;
    }
    let cache: TurnCheckpoint = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    if cache.key != key || plan(&cache.turns, duration, usize::MAX).ok()?.is_empty() {
        return None;
    }
    Some(cache.turns)
}

fn save_turns(path: &Path, key: &str, turns: &[SpeakerTurn]) -> Result<()> {
    let partial = path.with_extension("turns-partial");
    let file = std::fs::File::create(&partial)?;
    serde_json::to_writer(&file, &json!({"key":key,"turns":turns}))?;
    file.sync_all()?;
    std::fs::rename(partial, path)?;
    Ok(())
}

// No 20 ms block, including a trailing partial block, may exceed -45 dBFS.
// Inspect the original samples so a missed interjection vetoes a proposed join.
fn quiet_gap(
    file: &mut hound::WavReader<std::io::BufReader<std::fs::File>>,
    from: usize,
    to: usize,
) -> Result<bool> {
    if to <= from || to - from > 7200 {
        return Ok(false);
    }
    file.seek(u32::try_from(from)?)?;
    let mut samples = file.samples::<f32>();
    for i in (from..to).step_by(320) {
        let n = (to - i).min(320);
        let mut energy = 0.;
        for _ in 0..n {
            let sample = samples
                .next()
                .ok_or_else(|| anyhow::anyhow!("Truncated meeting recording"))??;
            energy += f64::from(sample).powi(2);
        }
        if !energy.is_finite() || energy > 0.000031622776601683795 * n as f64 {
            return Ok(false);
        }
    }
    Ok(true)
}

type AudioReader = hound::WavReader<std::io::BufReader<std::fs::File>>;

// A quiet mix alone can hide out-of-phase audio. App-owned isolated
// tracks can veto a join but must never introduce an extra word or speaker.
fn capture_tracks(mix: &Path) -> Option<[AudioReader; 2]> {
    let open = |extension| {
        let path = mix.with_extension(extension);
        if path.is_symlink() || !path.is_file() {
            return None;
        }
        let r = hound::WavReader::open(path).ok()?;
        let s = r.spec();
        (s.sample_rate == 16000
            && s.channels == 1
            && s.bits_per_sample == 32
            && s.sample_format == hound::SampleFormat::Float)
            .then_some(r)
    };
    Some([open("wav.mic.wav")?, open("wav.system.wav")?])
}

fn tracks_quiet(tracks: &mut Option<[AudioReader; 2]>, from: usize, to: usize) -> bool {
    tracks.as_mut().is_none_or(|channels| {
        channels
            .iter_mut()
            .all(|r| to <= r.duration() as usize && quiet_gap(r, from, to).unwrap_or(false))
    })
}

/// Search the last two seconds for a quiet 20 ms interval. Work in exact
/// sample positions so adjacent pieces never claim the same audio.
fn speech_clips(
    audio: &Path,
    turns: &[SpeakerTurn],
    duration: f64,
    window: usize,
    breaks: Option<&[f64]>,
    mut tracks: Option<[AudioReader; 2]>,
    cancel: &AtomicBool,
) -> Result<Vec<SpeakerTurn>> {
    let mut file = hound::WavReader::open(audio)?;
    let spec = file.spec();
    ensure!(
        spec.sample_rate == 16000
            && spec.channels == 1
            && spec.sample_format == hound::SampleFormat::Float,
        "Expected a normalized meeting recording"
    );
    const BLOCK: usize = 320;
    ensure!(window >= 64000, "Speech window too short");
    let mut spans: Vec<SpeakerTurn> = vec![];
    let mut barriers = breaks
        .unwrap_or_default()
        .iter()
        .map(|v| (v * 16000.).round() as usize)
        .collect::<Vec<_>>();
    barriers.sort_unstable();
    barriers.dedup();
    for turn in plan(turns, duration, usize::MAX)? {
        ensure!(!cancel.load(Ordering::Relaxed), "Cancelled");
        let mut from = (turn.start * 16000.).round() as usize;
        let end = (turn.end * 16000.).round() as usize;
        let lo = barriers.partition_point(|&v| v <= from);
        let hi = barriers.partition_point(|&v| v < end);
        for to in barriers[lo..hi].iter().copied().chain(std::iter::once(end)) {
            let start = from as f64 / 16000.;
            let stop = to as f64 / 16000.;
            if let Some(last) = spans.last_mut() {
                let prev = (last.end * 16000.).round() as usize;
                let blocked = barriers
                    .get(barriers.partition_point(|&v| v < prev))
                    .is_some_and(|&v| v <= from);
                if !blocked
                    && !turn.speaker.is_empty()
                    && last.speaker == turn.speaker
                    && (prev == from
                        || (breaks.is_some()
                            && to - (last.start * 16000.).round() as usize <= window
                            && quiet_gap(&mut file, prev, from)?
                            && tracks_quiet(&mut tracks, prev, from)))
                {
                    last.end = stop;
                    from = to;
                    continue;
                }
            }
            spans.push(SpeakerTurn {
                start,
                end: stop,
                speaker: turn.speaker.clone(),
            });
            from = to;
        }
    }
    let mut clips = Vec::new();
    for span in spans {
        let mut cursor = (span.start * 16000.).round() as usize;
        let end = (span.end * 16000.).round() as usize;
        ensure!(
            end <= file.duration() as usize,
            "Audio shorter than speaker turn"
        );
        while cursor < end {
            ensure!(!cancel.load(Ordering::Relaxed), "Cancelled");
            let mut boundary = end;
            if end - cursor > window {
                let limit = (cursor + window).min(end - 8000);
                let left = limit - 32000;
                file.seek(u32::try_from(left)?)?;
                let mut samples = file.samples::<f32>();
                let mut best = f64::INFINITY;
                boundary = limit;
                for start in (left..limit).step_by(BLOCK) {
                    let mut energy = 0.;
                    for _ in 0..BLOCK {
                        let sample = samples
                            .next()
                            .ok_or_else(|| anyhow::anyhow!("Truncated meeting recording"))??;
                        energy += f64::from(sample).powi(2);
                    }
                    if energy <= best {
                        best = energy;
                        boundary = start + BLOCK / 2;
                    }
                }
            }
            clips.push(SpeakerTurn {
                start: cursor as f64 / 16000.,
                end: boundary as f64 / 16000.,
                speaker: span.speaker.clone(),
            });
            cursor = boundary;
        }
    }
    Ok(clips)
}

pub(super) fn progress(doc: &Document, offset: f64, scale: f64) -> Value {
    json!({"version":2,"id":doc.id,"attempt_id":doc.attempt_id,"stage":doc.stage,"revision":doc.revision,"offset":offset,"scale":scale})
}

// This Core ML conversion has a shorter input than upstream Flex.
// MeetingCore uses a fixed Hindi mixed prompt. Fail closed on incompatible packs.
fn verify_flex(metadata: &Value) -> Result<()> {
    ensure!(
        metadata["sample_rate"] == 16000
            && metadata["max_audio_samples"] == 240000
            && metadata["prompts"]["b_hi_mixed"] == json!([7, 4, 18, 89, 89, 5, 8, 11, 13, 15]),
        "Incompatible Flex model. Repair the Hindi mixed speech pack."
    );
    Ok(())
}

impl Workspace {
    pub(super) fn finish_hinglish(
        &self,
        app: &tauri::AppHandle,
        doc: &mut Document,
        audio: &Path,
    ) -> Result<()> {
        let engine = doc.options.model.clone();
        verify_runtime(app, &engine)?;
        let run = |r| worker::run(app, r, &self.child, &self.cancelled);
        let pack = |id: &str| packs::model_path(app, id);
        let asr = pack(&engine)?;
        let flex = engine == "indic-flex";
        if flex {
            verify_flex(&serde_json::from_slice(&std::fs::read(
                asr.join("metadata.json"),
            )?)?)?;
        }
        let translation = pack("indic-mt")?;
        let nemotron = pack("nemotron-3")?;
        doc.options.speakers = true;
        self.stage(app, doc, Stage::Diarizing, 0.)?;
        let checkpoint = self
            .store
            .media
            .join(format!("{}.turns-checkpoint", doc.id));
        let key = turn_key(
            audio,
            &nemotron,
            &worker::named_binary(app, "MeetingCore")?,
            &self.cancelled,
        )?;
        let cached = cached_turns(&checkpoint, &key, doc.duration);
        let resume = cached.is_some();
        let turns = if let Some(turns) = cached {
            turns
        } else {
            let mut result = run(
                json!({"protocol":1,"task":"nemotron","audio_path":audio,"model_path":nemotron,"progress_event":progress(doc,0.,1.)}),
            )?;
            serde_json::from_value(result["turns"].take())?
        };
        let tracks = if matches!(doc.source, Source::Meeting)
            && audio == self.store.media.join(format!("{}.wav", doc.id))
        {
            capture_tracks(audio)
        } else {
            None
        };
        let clips = speech_clips(
            audio,
            &turns,
            doc.duration,
            if flex { 240000 } else { 480000 },
            doc.audio_breaks
                .as_deref()
                .or_else(|| matches!(doc.source, Source::File).then_some(&[][..])),
            tracks,
            &self.cancelled,
        )?;
        ensure!(
            !clips.is_empty(),
            "No speech detected. Check the recording or try another engine."
        );
        if !resume {
            // A full disk must not prevent an otherwise usable transcript.
            if save_turns(&checkpoint, &key, &turns).is_err() {
                let _ = std::fs::remove_file(checkpoint.with_extension("turns-partial"));
            }
        }
        self.stage(app, doc, Stage::Transcribing, 0.)?;
        let decoder = flex.then(|| pack("indic-flex-kv").ok()).flatten();
        let mut decoded = run(
            json!({"protocol":1,"task":if flex{"flex"}else{engine.as_str()},"model_path":asr,"decoder_path":decoder,"audio_path":audio,"clips":clips,"progress_event":progress(doc,0.,0.75)}),
        )?;
        ensure!(
            decoded["lines"]
                .as_array()
                .is_some_and(|l| l.len() == clips.len()),
            "Incomplete transcription"
        );
        self.stage(app, doc, Stage::Transcribing, 0.75)?;
        let mut translated = run(
            json!({"protocol":1,"task":"translate","model_path":translation,"lines":decoded["lines"].take(),"progress_event":progress(doc,0.75,0.25)}),
        )?;
        let lines: Vec<String> = serde_json::from_value(translated["lines"].take())?;
        ensure!(lines.len() == clips.len(), "Incomplete English translation");
        let mut lines = lines;
        if let Some(indices) = decoded["unclear_indices"].as_array() {
            for index in indices {
                let Some(line) = index.as_u64().and_then(|v| lines.get_mut(v as usize)) else {
                    bail!("Invalid decoder review position");
                };
                if !line.contains(REVIEW) {
                    line.push(' ');
                    line.push_str(REVIEW);
                }
            }
        }
        doc.segments.clear();
        doc.speakers.clear();
        for (clip, text) in clips.into_iter().zip(lines) {
            if text.trim().is_empty() {
                continue;
            }
            ensure!(
                !text.chars().any(|c| ('\u{0900}'..='\u{097f}').contains(&c)),
                "English translation needs review. Retry this meeting."
            );
            let speaker = (!clip.speaker.is_empty()).then_some(clip.speaker);
            if let Some(id) = &speaker {
                if !doc.speakers.iter().any(|s| s.id == *id) {
                    doc.speakers.push(Speaker {
                        id: id.clone(),
                        name: format!("Speaker {}", doc.speakers.len() + 1),
                    });
                }
            }
            doc.segments.push(Segment {
                id: format!(
                    "turn-{}-{}",
                    (clip.start * 16000.).round() as u64,
                    (clip.end * 16000.).round() as u64
                ),
                start: clip.start,
                end: clip.end,
                original_text: text.clone(),
                text,
                speaker,
            });
        }
        ensure!(!doc.segments.is_empty(), "No speech was transcribed.");
        doc.original_turns = Some(turns.clone());
        doc.turns = turns;
        doc.diarized = true;
        doc.revision += 1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_changed_flex_prompt_or_window_before_inference() {
        let mut metadata = json!({"sample_rate":16000,"max_audio_samples":240000,
            "prompts":{"b_hi_mixed":[7,4,18,89,89,5,8,11,13,15]}});
        verify_flex(&metadata).unwrap();
        metadata["max_audio_samples"] = json!(480000);
        assert!(verify_flex(&metadata).is_err());
        metadata["max_audio_samples"] = json!(240000);
        metadata["prompts"]["b_hi_mixed"][6] = json!(9);
        assert!(verify_flex(&metadata).is_err());
        assert!(verify_flex(&Value::Null).is_err());
    }
    fn turn(start: f64, end: f64, speaker: &str) -> SpeakerTurn {
        SpeakerTurn {
            start,
            end,
            speaker: speaker.into(),
        }
    }
    #[test]
    fn splits_at_a_pause_without_losing_audio_or_creating_a_token_tail() {
        let dir = tempfile::tempdir().unwrap();
        let audio = dir.path().join("mix.wav");
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: 16000,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut w = hound::WavWriter::create(&audio, spec).unwrap();
        for i in 0..240032 {
            w.write_sample(if (224000..225600).contains(&i) {
                0f32
            } else {
                0.5f32
            })
            .unwrap();
        }
        w.finalize().unwrap();
        let duration = 240032. / 16000.;
        let turns = [turn(0., 8., "a"), turn(8., duration, "a")];
        let clips = speech_clips(
            &audio,
            &turns,
            duration,
            240000,
            Some(&[]),
            None,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_eq!(clips.len(), 2);
        assert!((14.0..14.1).contains(&clips[0].end));
        assert_eq!(clips[0].start, 0.);
        assert_eq!(clips[0].end, clips[1].start);
        assert_eq!(clips[1].end, duration);
        assert!(speech_clips(
            &audio,
            &turns,
            duration,
            240000,
            Some(&[]),
            None,
            &AtomicBool::new(true)
        )
        .is_err());
    }

    #[test]
    fn join_only_quiet_gaps_inside_one_uninterrupted_speaker() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let audio = dir.path().join("mix.wav");
        let mut out = hound::WavWriter::create(
            &audio,
            hound::WavSpec {
                channels: 1,
                sample_rate: 16000,
                bits_per_sample: 32,
                sample_format: hound::SampleFormat::Float,
            },
        )?;
        for i in 0..64000 {
            out.write_sample(if i == 35999 { 0.5f32 } else { 0f32 })?;
        }
        out.finalize()?;
        let clips = |turns: &[SpeakerTurn], breaks: Option<&[f64]>| {
            speech_clips(
                &audio,
                turns,
                4.,
                240000,
                breaks,
                None,
                &AtomicBool::new(false),
            )
        };
        let pair = [turn(0., 1., "a"), turn(1.45, 2., "a")];
        assert_eq!(clips(&pair, Some(&[]))?.len(), 1);
        assert_eq!(clips(&pair, None)?.len(), 2);
        for (ext, amplitude) in [("wav.system.wav", 0.25f32), ("wav.mic.wav", -0.25f32)] {
            let mut track = hound::WavWriter::create(
                audio.with_extension(ext),
                hound::WavReader::open(&audio)?.spec(),
            )?;
            for i in 0..64000 {
                track.write_sample(if i == 17600 { amplitude } else { 0. })?;
            }
            track.finalize()?;
        }
        let tracks = capture_tracks(&audio);
        assert!(tracks.is_some());
        assert_eq!(
            speech_clips(
                &audio,
                &pair,
                4.,
                240000,
                Some(&[]),
                tracks,
                &AtomicBool::new(false)
            )?
            .len(),
            2
        );
        assert_eq!(clips(&pair, Some(&[1.]))?.len(), 2);
        assert_eq!(clips(&[turn(0., 2., "a")], Some(&[0.5]))?.len(), 2);
        for (start, speaker) in [(1.451, "a"), (1.3, "b")] {
            assert_eq!(
                clips(&[pair[0].clone(), turn(start, 2., speaker)], Some(&[]))?.len(),
                2
            );
        }
        assert_eq!(
            clips(&[turn(1., 2., "a"), turn(2.25, 3., "a")], Some(&[]))?.len(),
            2
        );
        assert_eq!(
            clips(&[turn(0., 2., "a"), turn(1., 1.02, "b")], Some(&[]))?.len(),
            3
        );
        Ok(())
    }

    #[test]
    #[ignore = "Requires synthetic meeting.wav and nemotron.json"]
    fn export_qualification_plan() -> Result<()> {
        let dir = std::path::PathBuf::from(std::env::var("SILKSCRIBE_FIXTURE_DIR")?);
        let audio = dir.join("meeting.wav");
        let bytes = std::fs::read(dir.join("nemotron.json"))?;
        let mut result: Value = serde_json::from_slice(&bytes)?;
        let turns: Vec<SpeakerTurn> =
            serde_json::from_value(result["response"]["result"]["turns"].take())?;
        let tmp = tempfile::tempdir()?;
        let normalized = tmp.path().join("normalized.wav");
        let duration = super::super::decode::decode(&audio, &normalized, &AtomicBool::new(false))?;
        let clips = speech_clips(
            &normalized,
            &turns,
            duration,
            240000,
            Some(&[]),
            None,
            &AtomicBool::new(false),
        )?;
        let mut hash = Sha256::new();
        std::io::copy(&mut std::fs::File::open(audio)?, &mut hash)?;
        let output = json!({"clips":clips,"audio_sha256":format!("{:x}",hash.finalize()),"turns_sha256":format!("{:x}",Sha256::digest(bytes))});
        std::fs::write(
            dir.join("production-clips.json"),
            serde_json::to_vec(&output)?,
        )?;
        Ok(())
    }

    #[test]
    fn turn_cache_requires_the_same_audio_runtime_and_model() {
        use std::fs;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let audio = root.join("input.wav");
        let runtime = root.join("MeetingCore");
        let path = root.join("job.turns-checkpoint");
        fs::write(&runtime, "v1").unwrap();
        fs::write(root.join("installed.json"), "pack1").unwrap();
        fs::write(&audio, "1234").unwrap();
        let key = || turn_key(&audio, root, &runtime, &AtomicBool::new(false)).unwrap();
        let before = key();
        save_turns(&path, &before, &[turn(0., 1., "s1")]).unwrap();
        assert_eq!(cached_turns(&path, &key(), 1.).unwrap()[0].speaker, "s1");
        assert!(cached_turns(&path, &key(), 0.3).is_none());
        fs::write(&audio, "1235").unwrap();
        assert!(cached_turns(&path, &key(), 1.).is_none());
        fs::write(&audio, "1234").unwrap();
        fs::write(root.join("installed.json"), "pack2").unwrap();
        assert_ne!(before, key());
        fs::write(root.join("installed.json"), "pack1").unwrap();
        fs::write(&runtime, "v3-new").unwrap();
        assert_ne!(before, key());
        fs::write(&path, "{").unwrap();
        assert!(cached_turns(&path, &before, 1.).is_none());
        assert!(turn_key(&audio, root, &runtime, &AtomicBool::new(true)).is_err());
    }

    #[test]
    fn split_without_duplicates_or_guessing_overlaps() {
        let clips = plan(&[turn(0., 32., "a"), turn(31., 40., "b")], 40., 240000).unwrap();
        assert_eq!(clips.len(), 5);
        assert_eq!(clips[3].speaker, "");
        assert_eq!(clips[4].speaker, "b");
        assert!(clips.windows(2).all(|c| c[0].end == c[1].start));
        assert!(clips.iter().all(|c| c.end - c.start <= 15.));
        assert!(plan(&[turn(0., 42., "a")], 40., 240000).is_err());
    }
}
