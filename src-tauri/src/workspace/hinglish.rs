//! Diarization precedes ASR. A worker owns its weights for a whole stage.
//! Mixed-script text travels only through pipes, never the document store.
mod recheck;
use super::{packs, types::*, worker, Workspace};
use crate::audio_toolkit::{SileroVad, VoiceActivityDetector};
use anyhow::{bail, ensure, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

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
fn turn_key(
    audio: &Path,
    model: &Path,
    runtime: &Path,
    preset: &str,
    cancel: &AtomicBool,
) -> Result<String> {
    let mut hash = Sha256::new();
    hash.update(format!("nemotron-{preset}-leveled-v2"));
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

/// Rescue speech missed by diarization only inside unclaimed spans. We need
/// repeated independent detector hits, never just energy. Don't infer identities
/// for these clips or extend them across an edit, pause or existing speaker.
fn fill_uncovered(
    audio: &Path,
    clips: &mut Vec<SpeakerTurn>,
    breaks: &[f64],
    window: usize,
    vad: &mut dyn VoiceActivityDetector,
    cancel: &AtomicBool,
) -> Result<()> {
    const FRAME: usize = 480;
    const ONSET: usize = 4 * FRAME;
    const PAD: usize = 4 * FRAME;
    const GAP: usize = 2 * PAD;
    let mut reader = hound::WavReader::open(audio)?;
    let total = reader.duration() as usize;
    let sample = |s: f64| (s * 16000.).round() as usize;
    let mut barriers: Vec<_> = breaks.iter().copied().map(sample).collect();
    barriers.sort_unstable();
    let mut recovered = vec![];
    let mut cursor = 0;
    for (next, end) in clips
        .iter()
        .map(|c| (sample(c.start), sample(c.end)))
        .chain(std::iter::once((total, total)))
    {
        let lo = barriers.partition_point(|&v| v <= cursor);
        let hi = barriers.partition_point(|&v| v < next);
        if next <= cursor {
            cursor = end;
            continue;
        }
        for to in barriers[lo..hi]
            .iter()
            .copied()
            .chain(std::iter::once(next))
        {
            let from = cursor;
            cursor = to;
            if to - from < ONSET {
                continue;
            }
            reader.seek(u32::try_from(from)?)?;
            vad.reset();
            let mut samples = reader.samples::<f32>();
            let mut consecutive = 0;
            let mut start = None;
            let mut last_hit = from;
            let mut at = from;
            while at + FRAME <= to {
                ensure!(!cancel.load(Ordering::Relaxed), "Cancelled");
                let mut frame = [0f32; FRAME];
                for value in &mut frame {
                    *value = samples
                        .next()
                        .ok_or_else(|| anyhow::anyhow!("Truncated recording"))??;
                }
                at += FRAME;
                if vad.is_voice(&frame)? {
                    consecutive += FRAME;
                    if consecutive >= ONSET && start.is_none() {
                        start = Some(at.saturating_sub(ONSET + PAD).max(from));
                    }
                    last_hit = at;
                } else {
                    consecutive = 0;
                }
                if start.is_some() && at - last_hit >= GAP {
                    recovered.push((start.take().unwrap(), last_hit + PAD));
                }
            }
            if let Some(begin) = start {
                recovered.push((begin, (last_hit + PAD).min(to)));
            }
        }
        cursor = end;
    }
    for (mut from, to) in recovered {
        while from < to {
            let end = (from + window).min(to);
            clips.push(SpeakerTurn {
                start: from as f64 / 16000.,
                end: end as f64 / 16000.,
                speaker: String::new(),
            });
            from = end;
        }
    }
    clips.sort_by(|a, b| a.start.total_cmp(&b.start));
    Ok(())
}

/// Flex benefits from a little quiet lead-in when the diarizer placed a
/// boundary at the first consonant. Limit it to verified, unclaimed quiet
/// audio. Only worker offsets change, never the saved playback ranges.
fn with_lead_in(
    audio: &Path,
    clips: &[SpeakerTurn],
    breaks: &[f64],
    cancel: &AtomicBool,
) -> Result<Vec<SpeakerTurn>> {
    let mut input = hound::WavReader::open(audio)?;
    let mut output = clips.to_vec();
    let sample = |s: f64| (s * 16000.).round() as usize;
    let mut barriers: Vec<_> = breaks.iter().copied().map(sample).collect();
    barriers.sort_unstable();
    let mut previous = 0;
    for clip in &mut output {
        ensure!(!cancel.load(Ordering::Relaxed), "Cancelled");
        let start = sample(clip.start);
        let end = sample(clip.end);
        let from = start.saturating_sub(1600).max(previous);
        previous = end;
        let barrier = barriers.partition_point(|&s| s <= from);
        if from >= start
            || end - from > 240000
            || barriers.get(barrier).is_some_and(|&s| s <= start)
        {
            continue;
        }
        // Use only near-silence, with a peak veto even for a brief sound.
        input.seek(u32::try_from(from)?)?;
        let mut peak = 0f32;
        for sample in input.samples::<f32>().take(start - from) {
            peak = peak.max(sample?.abs());
        }
        if peak < 0.0018 {
            clip.start = from as f64 / 16000.;
        }
    }
    Ok(output)
}

fn review_flags(stage: &Value, count: usize) -> Result<Vec<bool>> {
    let mut disputed = vec![false; count];
    for key in ["unclear_indices", "truncated_indices"] {
        if let Some(indices) = stage.get(key) {
            let Some(indices) = indices.as_array() else {
                bail!("Invalid review flags");
            };
            for index in indices {
                let Some(flag) = index.as_u64().and_then(|i| disputed.get_mut(i as usize)) else {
                    bail!("Invalid review position");
                };
                *flag = true;
            }
        }
    }
    Ok(disputed)
}

/// Quarantine implausible results at both model boundaries. Keep a slot for
/// every clip so speaker assignment, source seeking and review still work.
fn checked_turns(
    mut decoded: Value,
    clips: &[SpeakerTurn],
    cancelled: &AtomicBool,
    translate: impl FnOnce(&[&str]) -> Result<Value>,
) -> Result<Vec<String>> {
    use crate::audio_toolkit::text::implausible_speech;
    let source = decoded["lines"]
        .as_array_mut()
        .filter(|s| s.len() == clips.len())
        .ok_or_else(|| anyhow::anyhow!("Incomplete transcription"))?;
    let mut held = Vec::with_capacity(clips.len());
    let mut short = Vec::with_capacity(clips.len());
    for (raw, clip) in source.iter_mut().zip(clips) {
        ensure!(!cancelled.load(Ordering::Relaxed), "Cancelled");
        let text = raw
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid transcription"))?;
        let unsafe_turn = implausible_speech(text, clip.end - clip.start);
        short.push((clip.end - clip.start < 0.7, text.split_whitespace().count()));
        held.push(unsafe_turn);
        if unsafe_turn {
            *raw = Value::String(String::new());
        } else if let Some(english) = super::translation::english_sentence(text) {
            *raw = Value::String(english);
        }
    }
    let mut lines = checked_lines(&decoded, clips.len(), cancelled, translate)?;
    for (((line, clip), held), (brief, count)) in lines.iter_mut().zip(clips).zip(held).zip(short) {
        let output = line.replace(REVIEW, "");
        // Sub-second overlaps may leave just a syllable. A translator can
        // invent a sentence even for one token. Keep the source seekable.
        let expansion = brief && count <= 2 && output.split_whitespace().count() >= count + 4;
        if held || expansion || implausible_speech(&output, clip.end - clip.start) {
            *line = REVIEW.into();
        }
    }
    Ok(lines)
}

/// Translation is independent per turn. Borrow exact, case-sensitive lines
/// within this request only. ASR flags still refer to individual audio clips,
/// while translator flags must follow each duplicate back to its own position.
fn checked_lines(
    decoded: &Value,
    count: usize,
    cancelled: &AtomicBool,
    translate: impl FnOnce(&[&str]) -> Result<Value>,
) -> Result<Vec<String>> {
    use super::translation;
    let source = decoded["lines"]
        .as_array()
        .filter(|lines| lines.len() == count)
        .ok_or_else(|| anyhow::anyhow!("Incomplete transcription"))?;
    let disputed = review_flags(decoded, count)?;
    let mut pending = Vec::<String>::new();
    let mut turns = Vec::with_capacity(count);
    let mut seen = std::collections::HashMap::new();
    for line in source {
        ensure!(!cancelled.load(Ordering::Relaxed), "Cancelled");
        let text = line
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Invalid transcription"))?
            .trim();
        let mut clauses = Vec::new();
        for clause in translation::clauses(text) {
            let index = if clause.is_empty() || translation::clear_english(clause) {
                None
            } else {
                let prepared = translation::prepare(clause);
                Some(*seen.entry(prepared.clone()).or_insert_with(|| {
                    pending.push(prepared);
                    pending.len() - 1
                }))
            };
            clauses.push((clause, index));
        }
        turns.push(clauses);
    }
    let (targets, flags) = if pending.is_empty() {
        (Vec::new(), Vec::new())
    } else {
        let request: Vec<_> = pending.iter().map(String::as_str).collect();
        let mut response = translate(&request)?;
        let targets: Vec<String> = serde_json::from_value(response["lines"].take())?;
        ensure!(
            targets.len() == pending.len(),
            "Incomplete English translation"
        );
        let flags = review_flags(&response, pending.len())?;
        (targets, flags)
    };
    let mut lines = Vec::with_capacity(count);
    for (clauses, flagged) in turns.into_iter().zip(disputed) {
        ensure!(!cancelled.load(Ordering::Relaxed), "Cancelled");
        let mut text = String::new();
        for (original, index) in clauses {
            let restored;
            let candidate = if let Some(i) = index {
                restored = translation::restore_subject(original, targets[i].trim());
                restored.as_deref().unwrap_or(REVIEW)
            } else {
                original
            };
            let changed_fact = index.is_some_and(|i| {
                !candidate.contains(REVIEW) && !translation::consistent(&pending[i], candidate)
            });
            if !text.is_empty() {
                if !text.ends_with(['.', '?', '!', ']']) {
                    text.push('.');
                }
                text.push(' ');
            }
            if candidate.is_empty()
                || (flagged && translation::conditional_ordinal(original))
                || changed_fact
                || translation::unresolved(&candidate.replace(REVIEW, " "))
            {
                text.push_str(REVIEW);
            } else {
                text.push_str(candidate);
                if index.is_some_and(|i| flags[i]) && !candidate.contains(REVIEW) {
                    text.push(' ');
                    text.push_str(REVIEW);
                }
            }
        }
        if flagged && !text.contains(REVIEW) {
            text.push(' ');
            text.push_str(REVIEW);
        }
        lines.push(text);
    }
    Ok(lines)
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
        owned_mix: Option<&Path>,
    ) -> Result<()> {
        let engine = doc.options.model.clone();
        verify_runtime(app, &engine)?;
        let run = |r| worker::run(app, r, &self.child, &self.cancelled);
        let catalog = packs::catalog(app)?;
        let pack = |id: &str| packs::path_from_catalog(app, &catalog, id);
        let asr = pack(&engine)?;
        let flex = engine == "indic-flex";
        if flex {
            verify_flex(&serde_json::from_slice(&std::fs::read(
                asr.join("metadata.json"),
            )?)?)?;
        }
        let translation = pack("indic-mt")?;
        let speaker_model = doc.options.speaker_model.unwrap_or_default();
        let nemotron = pack(speaker_model.pack())?;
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
            speaker_model.preset(),
            &self.cancelled,
        )?;
        let cached = cached_turns(&checkpoint, &key, doc.duration);
        let resume = cached.is_some();
        let turns = if let Some(turns) = cached {
            turns
        } else {
            let result = run(
                json!({"protocol":1,"task":"nemotron","preset":speaker_model.preset(),"audio_path":audio,
                    "model_path":nemotron,"progress_event":progress(doc,0.,1.)}),
            )?;
            speaker_model.turns(result)?
        };
        let window = if flex { 240000 } else { 480000 };
        let breaks = doc
            .audio_breaks
            .as_deref()
            .or_else(|| matches!(doc.source, Source::File).then_some(&[][..]));
        let mut clips = speech_clips(
            audio,
            &turns,
            doc.duration,
            window,
            breaks,
            owned_mix.and_then(capture_tracks),
            &self.cancelled,
        )?;
        let detector = app
            .path()
            .resolve(
                "resources/models/silero_vad_v4.onnx",
                tauri::path::BaseDirectory::Resource,
            )
            .ok()
            .and_then(|path| SileroVad::new(path, 0.55).ok());
        if let Some(mut detector) = detector {
            fill_uncovered(
                audio,
                &mut clips,
                breaks.unwrap_or_default(),
                window,
                &mut detector,
                &self.cancelled,
            )?;
        }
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
        let aligned = if flex && breaks.is_some() {
            Some(with_lead_in(
                audio,
                &clips,
                breaks.unwrap_or_default(),
                &self.cancelled,
            )?)
        } else {
            None
        };
        self.stage(app, doc, Stage::Transcribing, 0.)?;
        let decoder = flex.then(|| pack("indic-flex-kv").ok()).flatten();
        let mut decoded = run(
            json!({"protocol":1,"task":if flex{"flex"}else{engine.as_str()},"model_path":asr,"decoder_path":decoder,"audio_path":audio,"clips":aligned.as_deref().unwrap_or(&clips),"progress_event":progress(doc,0.,0.75)}),
        )?;
        if flex {
            recheck::check(
                audio,
                &clips,
                &mut decoded,
                &self.cancelled,
                |path, spans| {
                    run(
                        json!({"protocol":1, "task":"flex", "model_path":asr, "decoder_path": decoder,
                    "audio_path":path, "clips":spans}),
                    )
                },
            )?;
        }
        self.stage(app, doc, Stage::Transcribing, 0.75)?;
        let lines = checked_turns(decoded, &clips, &self.cancelled, |pending| {
            run(
                json!({"protocol":1,"task":"translate","model_path":translation,"lines":pending,"progress_event":progress(doc,0.75,0.25)}),
            )
        })?;
        doc.segments.clear();
        doc.speakers.clear();
        for (clip, text) in clips.into_iter().zip(lines) {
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
    fn quarantine_repetition_without_moving_the_next_speaker_or_translating_garbage() -> Result<()>
    {
        let decoded = json!({"lines":["हाँ ".repeat(110),"We will meet on Monday.","मैं कल आऊँगा"]});
        let clips = (0..3)
            .map(|i| SpeakerTurn {
                speaker: format!("speaker-{i}"),
                start: i as f64 * 2.,
                end: i as f64 * 2. + 0.9,
            })
            .collect::<Vec<_>>();
        let lines = checked_turns(decoded, &clips, &AtomicBool::new(false), |pending| {
            assert_eq!(pending.len(), 1);
            Ok(json!({"lines":["Will arrive ".repeat(32)]}))
        })?;
        assert_eq!(lines, [REVIEW, "We will meet on Monday.", REVIEW]);
        Ok(())
    }

    #[test]
    fn mixed_decisions_are_checked_independently_and_never_change_segment_count() -> Result<()> {
        let decoded = json!({"lines":["Friday को launch नहीं करेंगे Monday को testing के बाद करेंगे","Monday को testing के बाद करेंगे", "Meera कल report भेजेगी"]});
        let lines = checked_lines(&decoded, 3, &AtomicBool::new(false), |pending| {
            assert_eq!(
                pending,
                &[
                    "Friday को launch नहीं करेंगे।",
                    "Monday को testing के बाद करेंगे।",
                    "\"Meera\" कल report भेजेगी।"
                ]
            );
            Ok(
                json!({"lines":["We will launch on Friday.", "We'll do it after testing on Monday.", "\"Meera\" will send the report tomorrow."]}),
            )
        })?;
        assert_eq!(
            lines,
            [
                format!("{REVIEW} We'll do it after testing on Monday."),
                "We'll do it after testing on Monday.".to_string(),
                "Meera will send the report tomorrow.".to_string()
            ]
        );
        Ok(())
    }

    #[test]
    fn lead_in_cannot_cross_another_speaker_edit_or_sound() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("lead.wav");
        let mut out = hound::WavWriter::create(
            &path,
            hound::WavSpec {
                channels: 1,
                sample_rate: 16000,
                bits_per_sample: 32,
                sample_format: hound::SampleFormat::Float,
            },
        )?;
        for i in 0..64000 {
            out.write_sample(if i == 31500 { 0.02f32 } else { 0. })?;
        }
        out.finalize()?;
        let clips = [
            turn(0., 0.95, "A"),
            turn(1., 1.5, "B"),
            turn(2., 2.5, "C"),
            turn(3., 3.5, "D"),
        ];
        let worker = with_lead_in(&path, &clips, &[3.], &AtomicBool::new(false))?;
        assert_eq!(
            worker.iter().map(|c| c.start).collect::<Vec<_>>(),
            [0., 0.95, 2., 3.]
        );
        assert_eq!(clips[1].start, 1.);
        assert!(with_lead_in(&path, &clips, &[], &AtomicBool::new(true)).is_err());
        Ok(())
    }

    #[test]
    fn short_overlaps_cannot_become_invented_sentences() -> Result<()> {
        let clips = [
            turn(0., 0.46, "a"),
            turn(0.46, 0.95, "b"),
            turn(1., 4., "b"),
        ];
        let lines = checked_turns(
            json!({"lines":["अंश","ठीक है","द team will meet in the hall"]}),
            &clips,
            &AtomicBool::new(false),
            |pending| {
                assert_eq!(pending.len(), 2);
                Ok(json!({"lines":["A whole new sentence appears here.","Okay."]}))
            },
        )?;
        assert_eq!(lines, [REVIEW, "Okay.", "The team will meet in the hall"]);
        Ok(())
    }

    #[test]
    fn duplicate_turns_keep_timing_order_and_independent_review_flags() -> Result<()> {
        let decoded = json!({
            "lines":["योजना", "We will wait.", "योजना", "खर्च", "Yes.", "खर्च", "  "],
            "truncated_indices":[0,4]
        });
        let lines = checked_lines(&decoded, 7, &AtomicBool::new(false), |pending| {
            assert_eq!(pending, &["योजना", "खर्च"]);
            Ok(json!({"lines":["Plan", "Budget"], "unclear_indices":[1]}))
        })?;
        assert_eq!(
            lines,
            [
                format!("Plan {REVIEW}"),
                "We will wait.".into(),
                "Plan".into(),
                format!("Budget {REVIEW}"),
                format!("Yes. {REVIEW}"),
                format!("Budget {REVIEW}"),
                REVIEW.into()
            ]
        );
        Ok(())
    }

    #[test]
    fn clear_english_skips_the_worker_and_malformed_or_cancelled_requests_fail_closed() {
        let decoded = json!({"lines":["Budget review is on Friday.", "Thanks!"]});
        let lines = checked_lines(&decoded, 2, &AtomicBool::new(false), |_| {
            panic!("Clear English must not start the translation worker")
        })
        .unwrap();
        assert_eq!(lines, ["Budget review is on Friday.", "Thanks!"]);
        let mixed = json!({"lines":["खर्च", "खर्च"]});
        assert!(checked_lines(&mixed, 2, &AtomicBool::new(true), |_| panic!()).is_err());
        assert!(checked_lines(&mixed, 2, &AtomicBool::new(false), |_| {
            Ok(json!({"lines":["Cost"], "unclear_indices":[1]}))
        })
        .is_err());
        assert!(checked_lines(&mixed, 2, &AtomicBool::new(false), |_| {
            Ok(json!({"lines":[]}))
        })
        .is_err());
    }

    #[test]
    fn flagged_translations_remain_seekable_without_source_language_leaks() {
        let decoded = json!({"lines":["One","Two","Three","Four","Five","Six","Seven","Eight"],"unclear_indices":[0], "truncated_indices":[1]});
        let translation = json!({
            "lines":["First", "Second", "Third", "Unchanged.", "नहीं", "", "Budget nahi hua", format!("Usable. {REVIEW}")],
            "unclear_indices":[2,7]
        });
        let lines =
            checked_lines(&decoded, 8, &AtomicBool::new(false), |_| Ok(translation)).unwrap();
        assert!(lines.iter().take(3).all(|l| l.contains(REVIEW)));
        assert_eq!(lines[3], "Unchanged.");
        assert_eq!(&lines[4..7], &[REVIEW; 3]);
        assert_eq!(lines[7], format!("Usable. {REVIEW}"));
        for invalid in [json!([-1]), json!([1]), json!("unknown")] {
            let response = json!({"lines":["Safe"], "unclear_indices": invalid});
            assert!(checked_lines(
                &json!({"lines":["One"]}),
                1,
                &AtomicBool::new(false),
                |_| Ok(response)
            )
            .is_err());
        }
    }

    #[test]
    fn missing_speech_is_unnamed_bounded_and_never_bridges_a_pause() -> Result<()> {
        use crate::audio_toolkit::vad::VadFrame;
        struct Detector;
        impl VoiceActivityDetector for Detector {
            fn push_frame<'a>(&'a mut self, frame: &'a [f32]) -> Result<VadFrame<'a>> {
                Ok(if frame.iter().any(|v| *v > 0.) {
                    VadFrame::Speech(frame)
                } else {
                    VadFrame::Noise
                })
            }
        }
        let dir = tempfile::tempdir()?;
        let audio = dir.path().join("mixed.wav");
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
            // A transient, followed by one quiet utterance across a pause.
            out.write_sample(if i == 19000 || (26000..38000).contains(&i) {
                0.001f32
            } else {
                0.
            })?;
        }
        out.finalize()?;
        let mut clips = vec![turn(0., 1., "a"), turn(3., 4., "b")];
        fill_uncovered(
            &audio,
            &mut clips,
            &[2.],
            240000,
            &mut Detector,
            &AtomicBool::new(false),
        )?;
        assert_eq!(clips.len(), 4);
        assert_eq!((clips[1].end, clips[2].start), (2., 2.));
        assert!(clips[1].start > 1.3 && clips[1].speaker.is_empty() && clips[2].speaker.is_empty());
        assert!(clips.windows(2).all(|c| c[0].end <= c[1].start));
        assert!(fill_uncovered(
            &audio,
            &mut vec![],
            &[],
            240000,
            &mut Detector,
            &AtomicBool::new(true)
        )
        .is_err());
        Ok(())
    }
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

    /// Only synthetic audio from the local fixture script. Exercise the
    /// actual installed workers with network access denied.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "Requires the signed app and downloaded Flex, Nemotron and translation packs"]
    fn replay_hinglish() -> Result<()> {
        use std::{
            io::Write,
            path::PathBuf,
            process::{Command, Stdio},
        };
        let dir = PathBuf::from(std::env::var_os("SILKSCRIBE_FIXTURE_DIR").unwrap());
        let models = PathBuf::from(std::env::var_os("SILKSCRIBE_TEST_MODELS").unwrap());
        let translator = PathBuf::from(std::env::var_os("SILKSCRIBE_TEST_TRANSLATOR").unwrap());
        let core = Path::new("/Applications/SilkScribe.app/Contents/Resources/resources/local-runtime/MeetingCore/MeetingCore");
        let run = |exe: &Path, input: Value| -> Result<Value> {
            let mut child = Command::new("/usr/bin/sandbox-exec")
                .args(["-p", "(version 1) (allow default) (deny network*)"])
                .arg(exe)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?;
            writeln!(child.stdin.take().unwrap(), "{input}")?;
            let output = child.wait_with_output()?;
            ensure!(output.status.success(), "Worker failed");
            let mut response: Value = serde_json::from_slice(&output.stdout)?;
            ensure!(
                response["protocol"] == 1 && response.get("error").is_none(),
                "Wrong worker response"
            );
            Ok(response["result"].take())
        };
        let cancel = AtomicBool::new(false);
        let mut vad = SileroVad::new("resources/models/silero_vad_v4.onnx", 0.55)?;
        for stem in std::env::var("SILKSCRIBE_TEST_CASES")?.split_whitespace() {
            let tmp = tempfile::tempdir()?;
            let pcm = tmp.path().join("source.wav");
            let duration =
                super::super::decode::decode(&dir.join(format!("{stem}.wav")), &pcm, &cancel)?;
            let copy = super::super::decode::speech_copy(
                &pcm,
                false,
                Some(&[]),
                Some(SileroVad::new("resources/models/silero_vad_v4.onnx", 0.3)?),
                &cancel,
            )?;
            let audio = copy.path();
            let mut speakers = run(
                core,
                json!({"protocol":1,"task":"nemotron","model_path":models.join("nemotron-3"),"audio_path":audio}),
            )?;
            let turns: Vec<SpeakerTurn> = serde_json::from_value(speakers["turns"].take())?;
            let mut clips =
                speech_clips(audio, &turns, duration, 240000, Some(&[]), None, &cancel)?;
            fill_uncovered(audio, &mut clips, &[], 240000, &mut vad, &cancel)?;
            let recognize = |file: &Path, spans: &[SpeakerTurn]| {
                run(
                    core,
                    json!({"protocol":1,"task":"flex","clips":spans,"audio_path":file,"model_path":models.join("indic-flex"),"decoder_path":models.join("indic-flex-kv")}),
                )
            };
            let mut decoded = recognize(audio, &with_lead_in(audio, &clips, &[], &cancel)?)?;
            println!(
                "{stem} {:?} {}",
                clips.iter().map(|c| (c.start, c.end)).collect::<Vec<_>>(),
                decoded["lines"]
            );
            recheck::check(audio, &clips, &mut decoded, &cancel, |file, spans| {
                let result = recognize(file, spans)?;
                println!("Second pass {}", result["lines"]);
                Ok(result)
            })?;
            let lines = checked_turns(decoded, &clips, &cancel, |pending| {
                run(
                    &translator,
                    json!({"protocol":1,"task":"translate","model_path":models.join("indic-mt"),"lines":pending}),
                )
            })?;
            println!("{stem} {lines:?}");
            assert_eq!(lines.len(), clips.len());
            assert!(!lines.is_empty());
        }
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
        let key = || turn_key(&audio, root, &runtime, "fast128", &AtomicBool::new(false)).unwrap();
        assert_ne!(
            key(),
            turn_key(&audio, root, &runtime, "offline", &AtomicBool::new(false)).unwrap()
        );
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
        assert!(turn_key(&audio, root, &runtime, "fast128", &AtomicBool::new(true)).is_err());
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
