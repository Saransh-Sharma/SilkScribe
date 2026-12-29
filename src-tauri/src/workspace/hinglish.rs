//! Diarization precedes ASR. A worker owns its weights for a whole stage.
//! Mixed-script text travels only through pipes, never the document store.
use super::{packs, types::*, worker, Workspace};
use anyhow::{bail, ensure, Result};
use serde_json::{json, Value};
use std::path::Path;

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
        events.push(((t.start * 16000.).round() as usize, 1, &t.speaker));
        events.push((
            (t.end.min(duration) * 16000.).round() as usize,
            -1,
            &t.speaker,
        ));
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
                let next = at.min(cursor + window);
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

pub(super) fn progress(doc: &Document, offset: f64, scale: f64) -> Value {
    json!({"version":2,"id":doc.id,"attempt_id":doc.attempt_id,"stage":doc.stage,"revision":doc.revision,"offset":offset,"scale":scale})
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
        let translation = pack("indic-mt")?;
        let nemotron = pack("nemotron-3")?;
        doc.options.speakers = true;
        self.stage(app, doc, Stage::Diarizing, 0.)?;
        let mut result = run(
            json!({"protocol":1,"task":"nemotron","audio_path":audio,"model_path":nemotron,"progress_event":progress(doc,0.,1.)}),
        )?;
        let turns: Vec<SpeakerTurn> = serde_json::from_value(result["turns"].take())?;
        let flex = engine == "indic-flex";
        let clips = plan(&turns, doc.duration, if flex { 240000 } else { 480000 })?;
        ensure!(
            !clips.is_empty(),
            "No speech detected. Check the recording or try another engine."
        );
        self.stage(app, doc, Stage::Transcribing, 0.)?;
        let mut decoded = run(
            json!({"protocol":1,"task":if flex{"flex"}else{engine.as_str()},"model_path":asr,"audio_path":audio,"clips":clips,"progress_event":progress(doc,0.,0.75)}),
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
        doc.segments.clear();
        doc.speakers.clear();
        for (i, (clip, text)) in clips.into_iter().zip(lines).enumerate() {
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
                id: format!("turn-{i}"),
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
    fn turn(start: f64, end: f64, speaker: &str) -> SpeakerTurn {
        SpeakerTurn {
            start,
            end,
            speaker: speaker.into(),
        }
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
