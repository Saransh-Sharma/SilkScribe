use super::types::*;
use anyhow::{bail, Result};
// The native command re-renders after the save dialog. Compare the very bytes
// being written, before opening or truncating a possibly existing file.
pub(super) fn write_reviewed(path: &str, text: &str, preview_digest: &str) -> Result<()> {
    use sha2::{Digest, Sha256};
    if format!("{:x}", Sha256::digest(text.as_bytes())) != preview_digest {
        bail!("The note changed. Review a new preview before exporting.");
    }
    std::fs::write(path, text)?;
    Ok(())
}

#[test]
fn changed_private_text_never_replaces_a_reviewed_export() -> Result<()> {
    use sha2::{Digest, Sha256};
    let dir = tempfile::tempdir()?;
    let file = dir.path().join("review.txt");
    let path = file.to_str().unwrap();
    let reviewed = "Friday · 10 am";
    let digest = format!("{:x}", Sha256::digest(reviewed.as_bytes()));
    write_reviewed(path, reviewed, &digest)?;
    assert!(write_reviewed(path, "New private thought", &digest).is_err());
    assert_eq!(std::fs::read_to_string(path)?, reviewed);
    Ok(())
}

fn timestamp(seconds: f64, separator: char) -> String {
    let ms = (seconds.max(0.0) * 1000.0).round() as u64;
    format!(
        "{:02}:{:02}:{:02}{}{:03}",
        ms / 3600000,
        ms / 60000 % 60,
        ms / 1000 % 60,
        separator,
        ms % 1000
    )
}
#[derive(Clone, serde::Deserialize, specta::Type)]
pub struct ExportContent {
    #[serde(default)]
    pub original_text: bool,
    pub transcript: bool,
    pub notes: bool,
    pub speakers: bool,
}
/// One line saying what a meeting captured and how people were told, as a
/// quote under the title.
fn consent_line(consent: &ConsentRecord) -> String {
    let time = |at: i64| {
        chrono::DateTime::from_timestamp(at, 0)
            .map(|t| t.format("%Y-%m-%d %H:%M UTC").to_string())
            .unwrap_or_default()
    };
    let mut parts = vec![match &consent.capture {
        CaptureScope::Microphone => "Recorded: microphone only".to_string(),
        CaptureScope::AllAudio => "Recorded: microphone and computer audio".to_string(),
        CaptureScope::App { bundle_id } => {
            format!("Recorded: microphone and {bundle_id}")
        }
    }];
    if let Some(at) = consent.reminder_shown_at {
        parts.push(format!("reminder to tell people shown {}", time(at)));
    }
    if !consent.heads_up_copied_at.is_empty() {
        let times: Vec<String> = consent
            .heads_up_copied_at
            .iter()
            .map(|&at| time(at))
            .collect();
        parts.push(format!("heads-up copied {}", times.join(", ")));
    }
    format!("> {}.\n\n", parts.join("; "))
}
pub fn render_content(
    doc: &Document,
    format: &str,
    content: Option<ExportContent>,
) -> Result<String> {
    let Some(content) = content else {
        return render(doc, format);
    };
    if !content.transcript
        && (!content.notes || doc.notes.is_none() || !matches!(format, "md" | "json"))
    {
        bail!("Choose what to export.");
    }
    let mut selected = doc.clone();
    if content.original_text {
        for segment in &mut selected.segments {
            segment.text = segment.original_text.clone();
        }
    }
    if !content.notes {
        // Even a cited AI item may have been informed by private writing.
        // Exclude the whole recap before constructing references and footnotes.
        selected.notes = None;
    }
    if !content.transcript {
        selected.segments.clear();
        selected.turns.clear();
        selected.original_turns = None;
    }
    if !content.speakers {
        selected.speakers.clear();
        selected.turns.clear();
        selected.original_turns = None;
        for segment in &mut selected.segments {
            segment.speaker = None;
        }
    }
    let mut evidence = doc.segments.clone();
    if !content.speakers {
        for segment in &mut evidence {
            segment.speaker = None;
        }
    }
    let mut output = render_with_evidence(&selected, format, &evidence)?;
    if format == "json" {
        let mut value: serde_json::Value = serde_json::from_str(&output)?;
        if !content.original_text {
            // The internal Segment carries both versions even after an edit.
            // Never expose discarded wording behind a transcript-only preview.
            if let Some(segments) = value["segments"].as_array_mut() {
                for segment in segments.iter_mut().filter_map(|s| s.as_object_mut()) {
                    segment.remove("original_text");
                }
            }
        }
        value["text_version"] = serde_json::json!(if content.original_text {
            "original"
        } else {
            "edited"
        });
        output = serde_json::to_string_pretty(&value)?;
    }
    if !content.transcript && format == "md" {
        output = output.replace("\n## Transcript\n\n", "");
    }
    Ok(output)
}
/// Like [`render_content`], plus the notes the person wrote, which count as
/// notes: they go in when notes are selected, even without AI notes.
pub fn render_document(
    doc: &Document,
    format: &str,
    content: Option<ExportContent>,
    user_notes: &str,
) -> Result<String> {
    // Never include private writing or generated personal recap by default.
    // Only an explicitly selected option on a personal archive opts in.
    let content = content.or(Some(ExportContent {
        original_text: false,
        transcript: true,
        notes: false,
        speakers: true,
    }));
    let user_notes = user_notes.trim();
    let include_notes = content.as_ref().is_some_and(|c| c.notes);
    if user_notes.is_empty() || !include_notes || !matches!(format, "md" | "txt" | "json") {
        return render_content(doc, format, content);
    }
    let notes_only = content
        .as_ref()
        .is_some_and(|c| !c.transcript && doc.notes.is_none());
    let output = if notes_only {
        match format {
            "json" => serde_json::to_string_pretty(&serde_json::json!({ "title": doc.title }))?,
            _ => format!(
                "{}\n",
                if format == "md" {
                    format!("# {}\n", doc.title)
                } else {
                    doc.title.clone()
                }
            ),
        }
    } else {
        render_content(doc, format, content)?
    };
    insert_user_notes(output, format, user_notes)
}
/// Puts "Your notes" right after the title.
fn insert_user_notes(output: String, format: &str, user_notes: &str) -> Result<String> {
    if format == "json" {
        let mut value: serde_json::Value = serde_json::from_str(&output)?;
        value["user_notes"] = serde_json::json!(user_notes);
        return Ok(serde_json::to_string_pretty(&value)?);
    }
    let heading = if format == "md" {
        "## Your notes"
    } else {
        "Your notes"
    };
    let (title, rest) = output.split_once('\n').unwrap_or((output.as_str(), ""));
    Ok(format!(
        "{title}\n\n{heading}\n\n{user_notes}\n\n{}",
        rest.trim_start_matches('\n')
    ))
}
pub fn render(doc: &Document, format: &str) -> Result<String> {
    render_with_evidence(doc, format, &doc.segments)
}
fn render_with_evidence(
    doc: &Document,
    format: &str,
    source_segments: &[Segment],
) -> Result<String> {
    let mut normalized = doc.clone();
    if let Some(notes) = &mut normalized.notes {
        let revision = (notes.transcript_revision == doc.revision).then_some(doc.revision);
        super::store::capture_note_evidence(
            notes,
            source_segments,
            revision,
            doc.history_id.is_none(),
        );
    }
    let doc = &normalized;
    let mut evidence: Vec<&NoteEvidence> = Vec::new();
    if let Some(notes) = &doc.notes {
        for item in notes.evidence() {
            if !evidence.contains(&item) {
                evidence.push(item);
            }
        }
    }
    let citations = |snapshots: &[NoteEvidence]| -> String {
        snapshots
            .iter()
            .filter_map(|snapshot| evidence.iter().position(|s| *s == snapshot))
            .map(|index| format!(" [^source-{}]", index + 1))
            .collect()
    };
    let speaker = |s: &Segment| {
        s.speaker
            .as_ref()
            .and_then(|id| doc.speakers.iter().find(|p| &p.id == id))
            .map(|s| format!("{}: ", s.name))
            .unwrap_or_default()
    };
    match format {
        "json" => Ok(serde_json::to_string_pretty(&serde_json::json!({
            "schema":"silkscribe.transcript","version":1,"title":doc.title,"source":doc.source,
            "text_version":"edited",
            "created_at":doc.created_at,"duration":doc.duration,"segments":doc.segments,
            "speakers":doc.speakers,"overlapping_turns":doc.turns,"notes":doc.notes,
            "original_overlapping_turns":doc.original_turns,
            "evidence": evidence.iter().map(|s| serde_json::json!({
                "id": s.segment_id, "text": s.text, "speaker": null,
                "start": s.start, "end": s.end, "transcript_revision": s.transcript_revision
            })).collect::<Vec<_>>(),
            "timing": if doc.history_id.is_some() { "unavailable" } else { "segments" },
            "consent": doc.consent,
            "notes_outdated":doc.notes.as_ref().is_some_and(|n|n.transcript_revision!=doc.revision)
        }))?),
        "txt" => Ok(format!(
            "{}\n\n{}",
            doc.title,
            doc.segments
                .iter()
                .map(|s| if doc.history_id.is_some() {
                    format!("{}{}", speaker(s), s.text)
                } else {
                    format!("[{}] {}{}", timestamp(s.start, '.'), speaker(s), s.text)
                })
                .collect::<Vec<_>>()
                .join("\n\n")
        )),
        "md" => {
            let mut out = format!("# {}\n\n", doc.title);
            if let Some(consent) = &doc.consent {
                out.push_str(&consent_line(consent));
            }
            if doc
                .notes
                .as_ref()
                .is_some_and(|notes| notes.transcript_revision != doc.revision)
            {
                out.push_str("> These notes are from an earlier version of the transcript.\n\n");
            }
            if let Some(notes) = &doc.notes {
                // A template without decisions leaves that heading out.
                let decisions = (notes.template.is_none() || !notes.decisions.is_empty())
                    .then_some(("Decisions", &notes.decisions));
                for (title, items) in [Some(("Summary", &notes.summary)), decisions]
                    .into_iter()
                    .flatten()
                    .chain(
                        notes
                            .sections
                            .iter()
                            .map(|section| (section.title.as_str(), &section.items)),
                    )
                {
                    out.push_str(&format!("## {title}\n\n"));
                    for item in items {
                        out.push_str(&format!("- {}{}\n", item.text, citations(&item.evidence)));
                    }
                    out.push('\n');
                }
                out.push_str("## Action items\n\n");
                for a in &notes.actions {
                    out.push_str(&format!(
                        "- [{}] {}{}{}{}\n",
                        if a.done { "x" } else { " " },
                        a.text,
                        a.owner
                            .as_ref()
                            .map(|v| format!(" — {v}"))
                            .unwrap_or_default(),
                        a.due
                            .as_ref()
                            .map(|v| format!(" ({v})"))
                            .unwrap_or_default(),
                        citations(&a.evidence)
                    ));
                }
            }
            out.push_str("\n## Transcript\n\n");
            for s in &doc.segments {
                out.push_str(&format!(
                    "**{} {}**\n\n{}\n\n",
                    if doc.history_id.is_some() {
                        String::new()
                    } else {
                        timestamp(s.start, '.')
                    },
                    speaker(s),
                    s.text
                ));
            }
            if !evidence.is_empty() {
                out.push_str("## Sources\n\n");
                for (index, segment) in evidence.iter().enumerate() {
                    out.push_str(&format!(
                        "[^source-{}]: {}{}{}\n\n",
                        index + 1,
                        segment
                            .start
                            .map(|start| format!("[{}] ", timestamp(start, '.')))
                            .unwrap_or_default(),
                        "",
                        segment.text.replace(['\r', '\n'], " ")
                    ));
                }
            }
            Ok(out)
        }
        "srt" | "vtt" => {
            if doc.history_id.is_some() {
                bail!("This dictation has no timestamps. Export as text or Markdown instead.");
            }
            let mut out = if format == "vtt" {
                "WEBVTT\n\n".to_string()
            } else {
                String::new()
            };
            let sep = if format == "srt" { ',' } else { '.' };
            let mut cues: Vec<_> = doc
                .segments
                .iter()
                .filter(|s| !s.text.trim().is_empty())
                .collect();
            if cues.iter().any(|s| {
                !s.start.is_finite() || !s.end.is_finite() || s.start < 0.0 || s.end < s.start
            }) {
                bail!("Timestamps are broken. Fix the transcript timing, then export.");
            }
            // Subtitle precision cannot represent a shorter interval. Do not
            // invent an end time to make a collapsed cue parse successfully.
            cues.retain(|s| (s.end * 1000.0).round() > (s.start * 1000.0).round());
            cues.sort_by(|a, b| a.start.total_cmp(&b.start));
            for (index, s) in cues.into_iter().enumerate() {
                let mut text = format!("{}{}", speaker(s), s.text)
                    .replace('\r', "")
                    .replace('\n', " ");
                if format == "vtt" {
                    text = text
                        .replace('&', "&amp;")
                        .replace('<', "&lt;")
                        .replace('>', "&gt;");
                } else {
                    text = text.replace("-->", "→");
                }
                out.push_str(&format!(
                    "{}\n{} --> {}\n{}\n\n",
                    index + 1,
                    timestamp(s.start, sep),
                    timestamp(s.end, sep),
                    text
                ));
            }
            Ok(out)
        }
        _ => bail!("Unsupported export format"),
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_says_what_was_recorded_and_how_people_were_told() {
        let line = consent_line(&ConsentRecord {
            capture: CaptureScope::App {
                bundle_id: "us.zoom.xos".into(),
            },
            reminder_shown_at: Some(1_790_000_000),
            heads_up_copied_at: vec![1_790_000_060],
        });
        assert!(line.starts_with("> Recorded: microphone and us.zoom.xos; "));
        assert!(line.contains("reminder to tell people shown 2026-"));
        assert!(line.contains("heads-up copied 2026-"));
        assert_eq!(
            consent_line(&ConsentRecord::default()),
            "> Recorded: microphone only.\n\n"
        );
    }
    fn document() -> Document {
        Document {
            id: "meeting-1".into(),
            title: "Design review".into(),
            source: Source::Meeting,
            created_at: 100,
            meeting_date: None,
            audio_breaks: None,
            automatic_names: Default::default(),
            review_sources: Default::default(),
            duration: 20.0,
            stage: Stage::Complete,
            progress: 1.0,
            error: None,
            failed_stage: None,
            saved: false,
            audio_path: None,
            segments: vec![Segment {
                id: "s0".into(),
                start: 1.0,
                end: 2.0,
                text: "Ship Friday".into(),
                original_text: "Ship Friday".into(),
                speaker: None,
            }],
            speakers: vec![],
            turns: vec![],
            notes: None,
            notes_candidate: None,
            original_turns: None,
            retry_stage: None,
            options: JobOptions::default(),
            notes_section: None,
            attempt_id: String::new(),
            revision: 0,
            history_id: None,
            diarized: false,
            stage_errors: vec![],
            live_segments: vec![],
            consent: None,
            folder: None,
        }
    }
    #[test]
    fn transcript_exports_exclude_the_entire_private_recap_and_evidence() {
        let mut doc = document();
        doc.segments[0].original_text = "discarded wording".into();
        let item = NoteItem {
            text: "private wording".into(),
            sources: vec!["s0".into()],
            evidence: vec![NoteEvidence {
                segment_id: "s0".into(),
                text: "private snapshot".into(),
                start: Some(1.0),
                end: Some(2.0),
                transcript_revision: Some(0),
            }],
            origin: NoteOrigin::User,
        };
        doc.notes = Some(Notes {
            summary: vec![
                item.clone(),
                NoteItem {
                    text: "private paraphrase".into(),
                    origin: NoteOrigin::Ai,
                    ..item
                },
            ],
            ..Default::default()
        });
        for format in ["md", "json"] {
            let output = render_document(&doc, format, None, "private memo").unwrap();
            assert!(output.contains("Ship Friday"));
            assert!(!output.contains("private"));
            assert!(!output.contains("discarded wording"));
            assert!(!output.contains("source-1"));
            if format == "json" {
                let parsed: serde_json::Value = serde_json::from_str(&output).unwrap();
                assert!(parsed["notes"].is_null());
                assert_eq!(parsed["evidence"], serde_json::json!([]));
            }
        }
    }

    #[test]
    fn private_writing_requires_explicit_opt_in_even_without_generated_notes() {
        let doc = document();
        let content = |transcript, notes| {
            Some(ExportContent {
                original_text: false,
                transcript,
                notes,
                speakers: true,
            })
        };
        for format in ["md", "json", "txt"] {
            for options in [None, content(true, false)] {
                let output = render_document(&doc, format, options, "private sentinel").unwrap();
                assert!(!output.contains("private sentinel"));
                assert!(output.contains("Ship Friday"));
            }
            let output =
                render_document(&doc, format, content(true, true), "private sentinel").unwrap();
            assert!(output.contains("private sentinel"));
            if format != "txt" {
                let only = render_document(&doc, format, content(false, true), "private sentinel")
                    .unwrap();
                assert!(only.contains("private sentinel"));
                assert!(!only.contains("Ship Friday"));
            }
        }
        for format in ["srt", "vtt"] {
            let output =
                render_document(&doc, format, content(true, true), "private sentinel").unwrap();
            assert!(!output.contains("private sentinel"));
        }
    }

    #[test]
    fn subtitles_preserve_literal_text_overlap_and_original_boundaries() {
        let mut doc = document();
        doc.segments[0].text = "<b>literal</b> & -->".into();
        let mut earlier = doc.segments[0].clone();
        earlier.id = "earlier".into();
        earlier.start = 0.5;
        earlier.end = 1.5;
        earlier.text = "First".into();
        doc.segments.push(earlier);
        let vtt = render(&doc, "vtt").unwrap();
        assert!(vtt.contains("1\n00:00:00.500 --> 00:00:01.500\nFirst"));
        assert!(vtt
            .contains("2\n00:00:01.000 --> 00:00:02.000\n&lt;b&gt;literal&lt;/b&gt; &amp; --&gt;"));
        assert_eq!(doc.segments[0].start, 1.0);
    }
    #[test]
    fn subtitles_reject_invalid_timing_and_omit_unrepresentable_intervals() {
        let mut doc = document();
        doc.segments[0].end = 1.0001;
        assert_eq!(render(&doc, "vtt").unwrap(), "WEBVTT\n\n");
        doc.segments[0].start = f64::NAN;
        assert!(render(&doc, "vtt").is_err());
        doc.segments[0].start = -1.0;
        assert!(render(&doc, "srt").is_err());
    }
    #[test]
    #[ignore = "Requires development ffprobe; run explicitly for subtitle acceptance"]
    fn subtitle_outputs_parse_with_independent_ffprobe() {
        let directory = tempfile::tempdir().unwrap();
        let mut doc = document();
        doc.segments[0].start = 3661.123;
        doc.segments[0].end = 3663.456;
        doc.segments[0].text = "مرحبا <literal> & 日本語".into();
        let mut overlapping = doc.segments[0].clone();
        overlapping.start = 3662.0;
        overlapping.end = 3664.0;
        overlapping.id = "overlap".into();
        doc.segments.push(overlapping);
        for format in ["srt", "vtt"] {
            let path = directory.path().join(format!("transcript.{format}"));
            std::fs::write(&path, render(&doc, format).unwrap()).unwrap();
            let result = std::process::Command::new("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-show_packets",
                    "-show_entries",
                    "packet=pts_time,duration_time",
                    "-of",
                    "json",
                ])
                .arg(path)
                .output()
                .expect("Install ffprobe for subtitle acceptance");
            assert!(
                result.status.success(),
                "{}",
                String::from_utf8_lossy(&result.stderr)
            );
            let output: serde_json::Value = serde_json::from_slice(&result.stdout).unwrap();
            let packets = output["packets"].as_array().unwrap();
            assert_eq!(packets.len(), 2);
            for (packet, segment) in packets.iter().zip(&doc.segments) {
                let start: f64 = packet["pts_time"].as_str().unwrap().parse().unwrap();
                let duration: f64 = packet["duration_time"].as_str().unwrap().parse().unwrap();
                assert!((start - segment.start).abs() < 0.0001);
                assert!((duration - (segment.end - segment.start)).abs() < 0.0001);
            }
        }
    }
    #[test]
    fn timestamp_carries_and_clamps() {
        assert_eq!(timestamp(59.9999, ','), "00:01:00,000");
        assert_eq!(timestamp(-1.0, '.'), "00:00:00.000");
        assert_eq!(timestamp(3661.123, ','), "01:01:01,123");
    }
}
#[cfg(test)]
mod user_notes_tests {
    use super::*;
    #[test]
    fn user_notes_follow_the_title() {
        let out =
            insert_user_notes("# Standup\n\n## Summary\n\n- A\n".into(), "md", "- Mine").unwrap();
        assert_eq!(
            out,
            "# Standup\n\n## Your notes\n\n- Mine\n\n## Summary\n\n- A\n"
        );
        let json = insert_user_notes("{\"title\":\"Standup\"}".into(), "json", "- Mine").unwrap();
        assert!(json.contains("\"user_notes\": \"- Mine\""));
    }
}
