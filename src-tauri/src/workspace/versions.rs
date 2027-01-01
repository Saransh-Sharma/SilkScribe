//! Alternate recognition is a proposal. The accepted transcript remains the
//! only text visible to search, chat, export and notes until explicit review.
//! Store deltas, never a document snapshot that could restore a person's name,
//! private writing, removed audio, or other edits during undo.
use super::{
    hinglish, readiness,
    store::{self, Store},
    types::*,
    Workspace,
};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::Arc;
use tauri::{AppHandle, Manager};

pub(super) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch("
      CREATE TABLE IF NOT EXISTS note_replacements(
        document_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, action TEXT NOT NULL, notes TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS note_replacements_delete AFTER DELETE ON workspace_documents
        BEGIN DELETE FROM note_replacements WHERE document_id=old.id; END;
      CREATE TRIGGER IF NOT EXISTS note_replacements_invalidate AFTER UPDATE OF body ON workspace_documents
        WHEN json_extract(new.body,'$.revision') IS NOT json_extract(old.body,'$.revision')
         OR json_extract(new.body,'$.notes_candidate') IS NOT NULL
        BEGIN DELETE FROM note_replacements WHERE document_id=old.id; END;
      CREATE TRIGGER IF NOT EXISTS note_replacements_private AFTER UPDATE OF body ON workspace_user_notes
        WHEN old.body IS NOT new.body
        BEGIN DELETE FROM note_replacements WHERE document_id=old.document_id; END;
      CREATE TRIGGER IF NOT EXISTS note_replacements_redact AFTER INSERT ON privacy_revision
        BEGIN DELETE FROM note_replacements WHERE document_id=new.document_id; END;
      CREATE TABLE IF NOT EXISTS transcript_versions(document_id TEXT PRIMARY KEY, proposal TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS transcript_versions_delete AFTER DELETE ON workspace_documents
        BEGIN DELETE FROM transcript_versions WHERE document_id=old.id; END;
      CREATE TRIGGER IF NOT EXISTS transcript_versions_audio AFTER UPDATE OF body ON workspace_documents
        WHEN json_extract(old.body,'$.audio_path') IS NOT NULL AND json_extract(new.body,'$.audio_path') IS NULL
        BEGIN DELETE FROM transcript_versions WHERE document_id=old.id; END;
      CREATE TRIGGER IF NOT EXISTS transcript_versions_redact AFTER INSERT ON privacy_revision
        BEGIN DELETE FROM transcript_versions WHERE document_id=new.document_id; END;
      CREATE TRIGGER IF NOT EXISTS transcript_versions_reredact AFTER UPDATE ON privacy_revision
        BEGIN DELETE FROM transcript_versions WHERE document_id=new.document_id; END;
    ")?;
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum TranscriptPhase {
    Queued,
    Stopped,
    Review,
    Applied,
    Undone,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum TranscriptMatch {
    Replace,
    Correction,
    UnmatchedCorrection,
    Unmatched,
    Extra,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct TranscriptChange {
    pub segment_id: String,
    pub start: f64,
    pub before: String,
    pub after: String,
    pub kind: TranscriptMatch,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct TranscriptVersion {
    pub phase: TranscriptPhase,
    pub revision: u32,
    pub model: String,
    pub previous_model: String,
    pub previous_language: String,
    pub changes: Vec<TranscriptChange>,
}

fn load(db: &Connection, id: &str) -> Result<Option<TranscriptVersion>> {
    let raw: Option<String> = db
        .query_row(
            "SELECT proposal FROM transcript_versions WHERE document_id=?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw.map(|value| serde_json::from_str(&value)).transpose()?)
}
fn save(db: &Connection, id: &str, version: &TranscriptVersion) -> Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO transcript_versions VALUES(?1,?2)",
        params![id, serde_json::to_string(version)?],
    )?;
    Ok(())
}
fn read(db: &Connection, id: &str) -> Result<Document> {
    let body: String = db.query_row(
        "SELECT body FROM workspace_documents WHERE id=?1",
        [id],
        |r| r.get(0),
    )?;
    Ok(serde_json::from_str(&body)?)
}
fn write(db: &Connection, doc: &Document) -> Result<()> {
    ensure!(
        db.execute(
            "UPDATE workspace_documents SET body=?2 WHERE id=?1",
            params![doc.id, serde_json::to_string(doc)?]
        )? == 1,
        "Note removed."
    );
    Ok(())
}

// Both sets are normally chronological. Sort indices to tolerate out-of-order
// imported segments. A short model clip can join its neighbors only inside a
// single accepted segment. Never assign a sentence crossing a speaker boundary.
fn compare(old: &[Segment], new: &[Segment]) -> Vec<TranscriptChange> {
    let mut order: Vec<_> = (0..old.len()).collect();
    order.sort_by(|&i, &j| old[i].start.total_cmp(&old[j].start));
    let mut clips: Vec<_> = new.iter().collect();
    clips.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut assigned = vec![Vec::new(); old.len()];
    let mut uncertain = vec![false; old.len()];
    let mut active: Vec<usize> = vec![];
    let mut changes = vec![];
    let mut next = 0;
    for clip in clips {
        while next < order.len() && old[order[next]].start < clip.end {
            active.push(order[next]);
            next += 1;
        }
        active.retain(|&i| old[i].end > clip.start);
        let hits: Vec<_> = active
            .iter()
            .copied()
            .filter(|&i| old[i].start < clip.end)
            .collect();
        if let [i] = hits.as_slice() {
            let prior = &old[*i];
            let overlap = clip.end.min(prior.end) - clip.start.max(prior.start);
            if clip.end > clip.start && overlap >= 0.8 * (clip.end - clip.start) {
                assigned[*i].push(clip);
                continue;
            }
        }
        for i in hits {
            uncertain[i] = true;
        }
        changes.push(TranscriptChange {
            segment_id: String::new(),
            start: clip.start,
            before: String::new(),
            after: clip.text.clone(),
            kind: TranscriptMatch::Extra,
        });
    }
    for (i, prior) in old.iter().enumerate() {
        let mut covered = 0.;
        let mut end = prior.start;
        for clip in &assigned[i] {
            let from = clip.start.max(prior.start);
            if from < end - 0.02 {
                uncertain[i] = true;
            }
            let to = clip.end.min(prior.end);
            covered += (to - end.max(from)).max(0.);
            end = end.max(to);
        }
        let after = assigned[i]
            .iter()
            .map(|s| s.text.trim())
            .collect::<Vec<_>>()
            .join(" ");
        let matched = !uncertain[i]
            && !after.contains(hinglish::REVIEW)
            && !after.is_empty()
            && prior.end > prior.start
            && covered >= 0.8 * (prior.end - prior.start);
        let corrected = prior.text != prior.original_text;
        let kind = match (matched, corrected) {
            (true, false) if prior.text == after => continue,
            (true, false) => TranscriptMatch::Replace,
            (true, true) => TranscriptMatch::Correction,
            (false, true) => TranscriptMatch::UnmatchedCorrection,
            (false, false) => TranscriptMatch::Unmatched,
        };
        changes.push(TranscriptChange {
            segment_id: prior.id.clone(),
            start: prior.start,
            before: prior.text.clone(),
            after,
            kind,
        });
    }
    changes.sort_by(|a, b| a.start.total_cmp(&b.start));
    changes
}

fn change_text(doc: &mut Document, v: &mut TranscriptVersion, action: &str) -> Result<()> {
    use TranscriptPhase::*;
    let next = match (v.phase, action) {
        (Review, "apply") | (Undone, "reapply") => Applied,
        (Applied, "undo") => Undone,
        _ => bail!("This review has changed. Reopen the transcript."),
    };
    ensure!(
        doc.revision == v.revision && doc.notes_candidate.is_none(),
        "The transcript or notes changed. Discard this comparison and run it again."
    );
    let undo = next == Undone;
    let replacements: std::collections::HashMap<_, _> = v
        .changes
        .iter()
        .filter(|c| c.kind == TranscriptMatch::Replace)
        .map(|c| (c.segment_id.as_str(), c))
        .collect();
    ensure!(!replacements.is_empty(), "No safely matched changes.");
    if let Some(notes) = doc.notes.as_mut() {
        let revision = (notes.transcript_revision == doc.revision).then_some(doc.revision);
        store::capture_note_evidence(notes, &doc.segments, revision, true);
        notes.reviewed = false;
    }
    let mut count = 0;
    for line in &mut doc.segments {
        let Some(delta) = replacements.get(line.id.as_str()) else {
            continue;
        };
        let (from, to) = if undo {
            (&delta.after, &delta.before)
        } else {
            (&delta.before, &delta.after)
        };
        ensure!(
            line.text == *from
                && line.original_text == *from
                && line.start == delta.start
                && line.original_text != "[Redacted]",
            "A source line changed. Reopen the transcript."
        );
        line.text = to.clone();
        line.original_text = to.clone();
        count += 1;
    }
    ensure!(count == replacements.len(), "The transcript was updated.");
    if undo {
        doc.options.model = v.previous_model.clone();
        doc.options.language = v.previous_language.clone();
    } else {
        doc.options.model = v.model.clone();
        doc.options.language = language(&v.model);
    }
    doc.revision = doc.revision.checked_add(1).context("Revision exhausted")?;
    v.revision = doc.revision;
    v.phase = next;
    Ok(())
}
fn language(model: &str) -> String {
    if hinglish::supported(model) {
        "hi"
    } else {
        "auto"
    }
    .to_owned()
}

pub(super) fn running(doc: &Document) -> bool {
    doc.retry_stage == Some(Stage::Transcribing)
}

pub(super) fn prepare(store: &Store, doc: &mut Document) -> Result<()> {
    let version = load(&store.conn()?, &doc.id)?.context("Comparison no longer available.")?;
    ensure!(
        version.phase == TranscriptPhase::Queued && version.revision == doc.revision,
        "This comparison is out of date."
    );
    // Preserve the accepted clip boundaries while recognising a proposed version.
    // This avoids joining corrected lines into a many-to-one, unreviewable change.
    if doc.audio_breaks.is_some() || matches!(doc.source, Source::File) {
        doc.audio_breaks
            .get_or_insert_with(Vec::new)
            .extend(doc.segments.iter().flat_map(|s| [s.start, s.end]));
    }
    doc.options.model = version.model;
    doc.options.language = language(&doc.options.model);
    doc.options.speakers = hinglish::supported(&doc.options.model);
    doc.options.notes_model = None;
    doc.segments.clear();
    doc.speakers.clear();
    doc.turns.clear();
    doc.diarized = false;
    Ok(())
}

/// Never pass the working document to put_processed. Only progress and the
/// staged proposal are committed until a person chooses Apply.
pub(super) fn finish(store: &Store, id: &str, result: Option<&Document>) -> Result<()> {
    let mut db = store.conn()?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut doc = read(&tx, id)?;
    ensure!(running(&doc), "Comparison no longer active.");
    let mut v = load(&tx, id)?.context("Comparison removed.")?;
    ensure!(
        v.phase == TranscriptPhase::Queued,
        "This comparison is out of date."
    );
    if let Some(result) = result {
        ensure!(
            v.revision == doc.revision && result.attempt_id == doc.attempt_id,
            "Source changed during transcription."
        );
        ensure!(!result.segments.is_empty(), "No speech was recognized.");
        ensure!(
            doc.options.model != result.options.model,
            "The selected engine fell back to the current engine."
        );
        v.model = result.options.model.clone();
        v.changes = compare(&doc.segments, &result.segments);
        v.phase = TranscriptPhase::Review;
    } else {
        v.phase = TranscriptPhase::Stopped;
    }
    doc.stage = Stage::Complete;
    doc.progress = 1.;
    doc.retry_stage = None;
    write(&tx, &doc)?;
    save(&tx, id, &v)?;
    tx.commit()?;
    Ok(())
}

fn mutate(
    store: &Store,
    id: &str,
    action: &str,
    model: Option<String>,
    expected: u32,
) -> Result<Option<TranscriptVersion>> {
    let mut db = store.conn()?;
    if action == "read" {
        return load(&db, id);
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut doc = read(&tx, id)?;
    ensure!(
        doc.stage == Stage::Complete && doc.revision == expected,
        "The note changed. Reopen it and try again."
    );
    ensure!(
        doc.history_id.is_none() && matches!(doc.source, Source::File | Source::Meeting),
        "Only meetings and imports can be compared."
    );
    ensure!(!tx.query_row("SELECT EXISTS(SELECT 1 FROM personal_trash WHERE document_id=?1 UNION ALL SELECT 1 FROM privacy_revision WHERE document_id=?1 UNION ALL SELECT 1 FROM privacy_cleanup WHERE document_id=?1 UNION ALL SELECT 1 FROM workspace_drafts WHERE document_id=?1)",[id],|r|r.get::<_,bool>(0))?,"Resolve unsaved changes first. Redacted or deleted notes cannot be compared.");
    if action == "discard" {
        tx.execute("DELETE FROM transcript_versions WHERE document_id=?1", [id])?;
        tx.commit()?;
        return Ok(None);
    }
    let starting = matches!(action, "start" | "resume");
    let mut v = if starting {
        ensure!(
            doc.audio_path.is_some() && !doc.segments.is_empty(),
            "This transcript needs recorded audio."
        );
        ensure!(doc.notes_candidate.is_none(), "Review new notes first.");
        let existing = load(&tx, id)?;
        let model = model.context("Choose a transcription engine.")?;
        if action == "resume" {
            ensure!(
                existing
                    .as_ref()
                    .is_some_and(|item| item.phase == TranscriptPhase::Stopped
                        && item.revision == expected
                        && item.model == model),
                "The comparison changed. Start a new one."
            );
        } else {
            ensure!(existing.is_none(), "Finish the current comparison first.");
        }
        ensure!(model != doc.options.model, "Choose a different engine.");
        doc.stage = Stage::Queued;
        doc.progress = 0.;
        doc.retry_stage = Some(Stage::Transcribing);
        TranscriptVersion {
            model,
            previous_model: doc.options.model.clone(),
            previous_language: doc.options.language.clone(),
            revision: expected,
            phase: TranscriptPhase::Queued,
            changes: vec![],
        }
    } else {
        load(&tx, id)?.context("No comparison available.")?
    };
    if !starting {
        change_text(&mut doc, &mut v, action)?;
    }
    write(&tx, &doc)?;
    save(&tx, id, &v)?;
    tx.commit()?;
    Ok(Some(v))
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_transcript_version(
    app: AppHandle,
    id: String,
    action: String,
    model: Option<String>,
    expected_revision: u32,
) -> Result<Option<TranscriptVersion>, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<_> {
        let ws = app.state::<Arc<Workspace>>().inner().clone();
        if action == "read" {
            return mutate(&ws.store, &id, &action, None, expected_revision);
        }
        let mut model = if action == "resume" {
            load(&ws.store.conn()?, &id)?.map(|v| v.model)
        } else {
            model
        };
        let starting = matches!(action.as_str(), "start" | "resume");
        if starting {
            let requested = model.as_deref().context("Choose a transcription engine.")?;
            ensure!(
                action == "resume"
                    || hinglish::supported(requested)
                    || matches!(requested, "native" | "qwen3-asr" | "large"),
                "Unknown transcription engine."
            );
            let current = ws.store.get(&id)?;
            ensure!(
                !hinglish::supported(&current.options.model) || hinglish::supported(requested),
                "Choose a Hinglish engine for this meeting."
            );
            let options = JobOptions {
                model: requested.into(),
                language: language(requested),
                speakers: hinglish::supported(requested),
                speaker_model: current.options.speaker_model,
                notes_model: None,
                notes_template: None,
            };
            let readiness = readiness::assess(&app, &options)?;
            ensure!(
                readiness.can_process,
                "Install the selected engine and its dependencies before comparing."
            );
            if requested == "native" {
                model = Some(readiness.transcription_model);
            }
        }
        let version = {
            let _guard = ws.lock.lock().unwrap();
            ensure!(
                ws.active.lock().unwrap().as_deref() != Some(&id),
                "Wait for processing to finish."
            );
            mutate(&ws.store, &id, &action, model, expected_revision)?
        };
        if starting {
            ws.start_queue(app.clone());
        }
        ws.emit(&app);
        Ok(version)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

// A single reversible swap. Every later document revision, private rewrite,
// redaction and purge invalidates it. Preserve exact generation evidence even
// for the previous version of a stale section.
pub(super) fn remember_notes(
    db: &Connection,
    id: &str,
    revision: u32,
    action: &str,
    mut notes: Option<Notes>,
    source_revision: u32,
) -> Result<()> {
    if let Some(item) = notes.as_mut() {
        if item.transcript_revision == source_revision {
            item.transcript_revision = revision;
        }
    }
    db.execute(
        "INSERT OR REPLACE INTO note_replacements VALUES(?1,?2,?3,?4)",
        params![id, revision, action, serde_json::to_string(&notes)?],
    )?;
    Ok(())
}
fn swap_notes(store: &Store, id: &str, action: &str, expected: u32) -> Result<Option<String>> {
    let mut db = store.conn()?;
    if action == "read" {
        return Ok(db
            .query_row(
                "SELECT action FROM note_replacements WHERE document_id=?1 AND revision=?2",
                params![id, expected],
                |row| row.get(0),
            )
            .optional()?);
    }
    let next = match action {
        "undo" => "reapply",
        "reapply" => "undo",
        _ => bail!("Unknown notes action."),
    };
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut doc = read(&tx, id)?;
    ensure!(
        doc.revision == expected && doc.stage == Stage::Complete && doc.notes_candidate.is_none(),
        "The note changed. Reopen it to review the latest version."
    );
    let value: String = tx
        .query_row(
            "SELECT notes FROM note_replacements WHERE document_id=?1 AND revision=?2 AND action=?3
      AND NOT EXISTS(SELECT 1 FROM personal_trash WHERE document_id=?1)
      AND NOT EXISTS(SELECT 1 FROM workspace_drafts WHERE document_id=?1)",
            params![id, expected, action],
            |r| r.get(0),
        )
        .optional()?
        .context("This replacement is no longer available.")?;
    let prior = doc.notes.take();
    doc.notes = serde_json::from_str(&value)?;
    doc.revision = expected.checked_add(1).context("Revision exhausted")?;
    if let Some(item) = doc.notes.as_mut() {
        if item.transcript_revision == expected {
            item.transcript_revision = doc.revision;
        }
    }
    write(&tx, &doc)?;
    remember_notes(&tx, id, doc.revision, next, prior, expected)?;
    tx.commit()?;
    Ok(Some(next.to_owned()))
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_note_replacement(
    app: AppHandle,
    id: String,
    action: String,
    expected_revision: u32,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = app.state::<Arc<Workspace>>();
        let _guard = ws.lock.lock().unwrap();
        let next =
            swap_notes(&ws.store, &id, &action, expected_revision).map_err(|e| e.to_string())?;
        if action != "read" {
            ws.emit(&app);
        }
        Ok(next)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn line(id: &str, start: f64, end: f64, text: &str) -> Segment {
        Segment {
            id: id.into(),
            start,
            end,
            text: text.into(),
            original_text: text.into(),
            speaker: Some("local-2".into()),
        }
    }
    fn notes(text: &str) -> Notes {
        Notes {
            summary: vec![NoteItem {
                text: text.into(),
                sources: vec!["s0".into()],
                origin: NoteOrigin::Ai,
                evidence: vec![],
            }],
            reviewed: true,
            ..Default::default()
        }
    }
    fn fixture(store: &Store) -> Result<Document> {
        let mut doc = Workspace::new_document("Review".into(), Source::File, JobOptions::default());
        doc.stage = Stage::Complete;
        doc.duration = 12.;
        doc.progress = 1.;
        doc.audio_path = Some(
            store
                .media
                .join(format!("{}.wav", doc.id))
                .to_string_lossy()
                .into_owned(),
        );
        doc.options.model = "indic-flex".into();
        doc.options.language = "hi".into();
        doc.segments = vec![
            line("s0", 0., 5., "May"),
            line("s1", 5., 8., "Typo"),
            line("s2", 8., 12., "Tail"),
        ];
        doc.segments[1].text = "Corrected".into();
        doc.speakers = vec![Speaker {
            id: "local-2".into(),
            name: "Ira".into(),
        }];
        doc.turns = vec![SpeakerTurn {
            start: 0.,
            end: 12.,
            speaker: "local-2".into(),
        }];
        doc.notes = Some(notes("May decision"));
        store.put(&doc)?;
        Ok(doc)
    }
    fn stage_candidate(store: &Store, id: &str) -> Result<()> {
        mutate(store, id, "start", Some("maya".into()), 0)?;
        let mut work = store.get(id)?;
        store.begin_attempt(&mut work)?;
        prepare(store, &mut work)?;
        assert!(work.segments.is_empty());
        work.segments = vec![
            line("alternate", 0., 3., "New"),
            line("other", 3., 5., "date"),
            line("retry", 5., 8., "Mistake"),
            line("truncated", 8., 9., "Missing"),
        ];
        finish(store, id, Some(&work))
    }
    #[test]
    fn alternate_recognition_is_reviewable_after_relaunch_and_preserves_sources() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let doc = fixture(&store)?;
        store.save_user_notes(&doc.id, "local thought")?;
        stage_candidate(&store, &doc.id)?;
        let db = Store::new(dir.path())?;
        let read_version = || mutate(&db, &doc.id, "read", None, 0);
        let v = read_version()?.unwrap();
        assert_eq!(v.phase, TranscriptPhase::Review);
        assert_eq!(v.changes[1].kind, TranscriptMatch::Correction);
        assert_eq!(v.changes[2].kind, TranscriptMatch::Unmatched);
        assert_eq!(db.get(&doc.id)?.segments[0].text, "May");
        assert!(db.search_meetings("date", 10, false)?.is_empty());
        mutate(&db, &doc.id, "apply", None, 0)?;
        let accepted = db.get(&doc.id)?;
        assert_eq!(accepted.segments[0].text, "New date");
        assert_eq!(accepted.segments[1].text, "Corrected");
        assert_eq!(accepted.segments[2].text, "Tail");
        assert_eq!(accepted.speakers[0].name, "Ira");
        assert_eq!(accepted.segments[1].speaker.as_deref(), Some("local-2"));
        assert_eq!(accepted.turns[0].speaker, "local-2");
        assert_eq!(accepted.options.model, "maya");
        assert_eq!(accepted.revision, 1);
        let notes = accepted.notes.unwrap();
        assert!(!notes.reviewed);
        assert_eq!(notes.summary[0].evidence[0].text, "May");
        assert_eq!(notes.transcript_revision, 0);
        assert_eq!(db.user_notes(&doc.id)?, "local thought");
        assert_eq!(db.search_meetings("date", 10, false)?.len(), 1);
        assert!(mutate(&db, &doc.id, "undo", None, 0).is_err());
        mutate(&db, &doc.id, "undo", None, 1)?;
        assert_eq!(db.get(&doc.id)?.segments[0].text, "May");
        mutate(&db, &doc.id, "reapply", None, 2)?;
        assert_eq!(db.get(&doc.id)?.segments[0].text, "New date");
        db.update(&doc.id, |doc| {
            doc.revision += 1;
            doc.segments[0].text = "My edit".into();
        })?;
        assert!(mutate(&db, &doc.id, "undo", None, 4).is_err());
        assert_eq!(db.get(&doc.id)?.segments[0].text, "My edit");
        mutate(&db, &doc.id, "discard", None, 4)?;
        assert!(read_version()?.is_none());
        Ok(())
    }

    #[test]
    fn suspect_translation_never_overwrites_an_accepted_turn() {
        let saved = line("accepted", 0., 3., "Keep this sentence.");
        let proposal = line("candidate", 0., 3., hinglish::REVIEW);
        assert_eq!(
            compare(&[saved], &[proposal])[0].kind,
            TranscriptMatch::Unmatched
        );
    }

    #[test]
    fn crosstalk_and_unmatched_corrections_never_replace_words() {
        let mut old = vec![line("a", 1., 2., "First"), line("b", 2., 4., "Second")];
        old[1].text = "Edited".into();
        let changes = compare(&old, &[line("c", 1., 4., "Two people")]);
        assert!(changes.iter().all(|c| c.kind != TranscriptMatch::Replace));
        assert!(changes
            .iter()
            .any(|c| c.kind == TranscriptMatch::UnmatchedCorrection && c.before == "Edited"));
        assert!(changes.iter().any(|c| c.kind == TranscriptMatch::Extra));
    }

    #[test]
    fn interrupted_candidate_keeps_the_accepted_copy_and_redaction_purges_undo() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let doc = fixture(&store)?;
        mutate(&store, &doc.id, "start", Some("maya".into()), 0)?;
        store.update(&doc.id, |d| d.stage = Stage::Transcribing)?;
        let db = Store::new(dir.path())?;
        assert_eq!(db.get(&doc.id)?.stage, Stage::Complete);
        assert_eq!(db.get(&doc.id)?.segments[1].text, "Corrected");
        assert_eq!(
            load(&db.conn()?, &doc.id)?.unwrap().phase,
            TranscriptPhase::Stopped
        );
        assert!(mutate(&db, &doc.id, "resume", Some("trelis".into()), 0).is_err());
        mutate(&db, &doc.id, "resume", Some("maya".into()), 0)?;
        assert_eq!(db.get(&doc.id)?.stage, Stage::Queued);
        finish(&db, &doc.id, None)?;
        mutate(&db, &doc.id, "discard", None, 0)?;
        stage_candidate(&db, &doc.id)?;
        db.conn()?
            .execute("INSERT INTO privacy_revision VALUES(?1,1)", [&doc.id])?;
        assert!(load(&db.conn()?, &doc.id)?.is_none());
        assert!(mutate(&db, &doc.id, "apply", None, 0).is_err());
        assert!(mutate(&db, &doc.id, "start", Some("trelis".into()), 0).is_err());
        let clean = fixture(&db)?;
        stage_candidate(&db, &clean.id)?;
        db.delete(&clean.id)?;
        assert!(load(&db.conn()?, &clean.id)?.is_none());
        Ok(())
    }

    #[test]
    fn section_replacement_can_be_reversed_without_resurrecting_later_edits() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let db = Store::new(dir.path())?;
        let mut doc = fixture(&db)?;
        doc.notes.as_mut().unwrap().decisions = notes("Manually retained").summary;
        doc.notes_candidate = Some(notes("Proposed"));
        db.put(&doc)?;
        db.resolve_notes(&doc.id, true, 0, Some("summary"))?;
        let reopened = Store::new(dir.path())?;
        assert_eq!(
            swap_notes(&reopened, &doc.id, "read", 1)?.as_deref(),
            Some("undo")
        );
        assert!(swap_notes(&reopened, &doc.id, "undo", 0).is_err());
        swap_notes(&reopened, &doc.id, "undo", 1)?;
        let original = reopened.get(&doc.id)?.notes.unwrap();
        assert_eq!(original.summary[0].text, "May decision");
        assert_eq!(original.transcript_revision, 2);
        swap_notes(&reopened, &doc.id, "reapply", 2)?;
        let applied = reopened.get(&doc.id)?.notes.unwrap();
        assert_eq!(applied.summary[0].text, "Proposed");
        assert_eq!(applied.decisions[0].text, "Manually retained");
        assert_eq!(applied.transcript_revision, 3);
        db.update(&doc.id, |d| {
            d.notes = None;
            d.revision += 1;
        })?;
        assert!(swap_notes(&db, &doc.id, "undo", 3).is_err());
        assert!(swap_notes(&db, &doc.id, "read", 4)?.is_none());
        assert!(db.get(&doc.id)?.notes.is_none());
        Ok(())
    }
}
