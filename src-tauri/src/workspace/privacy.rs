//! Privacy operations commit the sanitized document and a cleanup journal in
//! one SQLite transaction. During interruption no old playback path is exposed.
//! Cleanup is idempotent, including a crash after renaming the masked file.
use super::{decode, store::Store, types::*, Workspace};
use anyhow::{bail, ensure, Context, Result};
use rusqlite::{params, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{atomic::AtomicBool, Arc},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

const REDACTED: &str = "[Redacted]";

#[derive(Debug, Serialize, Deserialize)]
struct Cleanup {
    // Only a workspace-owned copy is accepted. External originals are never
    // journaled, decoded, overwritten or removed.
    source: Option<PathBuf>,
    mask: Option<(f64, f64)>,
    revision: u32,
}

pub(super) fn migrate(store: &Store) -> Result<()> {
    store.conn()?.execute_batch("
        CREATE TABLE IF NOT EXISTS privacy_cleanup (document_id TEXT PRIMARY KEY,task TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS privacy_revision (document_id TEXT PRIMARY KEY,revision INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS privacy_policy (id INTEGER PRIMARY KEY,days INTEGER NOT NULL);
        INSERT OR IGNORE INTO privacy_policy VALUES(1,0);
        CREATE TABLE IF NOT EXISTS privacy_audio (document_id TEXT PRIMARY KEY,expires INTEGER NOT NULL);
        CREATE TRIGGER IF NOT EXISTS privacy_capture AFTER UPDATE OF body ON workspace_documents
            WHEN json_extract(new.body,'$.source')='meeting' AND json_extract(new.body,'$.stage')='recording'
              AND json_extract(old.body,'$.audio_path') IS NULL AND json_extract(new.body,'$.audio_path') IS NOT NULL
            BEGIN
              INSERT OR REPLACE INTO privacy_audio SELECT new.id,unixepoch()+86400*days FROM privacy_policy WHERE id=1 AND days>0;
            END;
        CREATE TRIGGER IF NOT EXISTS privacy_deleted AFTER DELETE ON workspace_documents
            BEGIN DELETE FROM privacy_audio WHERE document_id=old.id;
            DELETE FROM privacy_revision WHERE document_id=old.id; END;
        CREATE TRIGGER IF NOT EXISTS privacy_stale BEFORE UPDATE OF body ON workspace_documents
            WHEN coalesce(json_extract(new.body,'$.revision'),0)<(SELECT revision FROM privacy_revision WHERE document_id=old.id)
            BEGIN SELECT RAISE(ABORT,'This copy predates a permanent redaction. Reopen the note.'); END;
        CREATE TRIGGER IF NOT EXISTS privacy_stale_draft BEFORE INSERT ON workspace_drafts
            WHEN coalesce(json_extract(new.body,'$.revision'),0)<(SELECT revision FROM privacy_revision WHERE document_id=new.document_id)
            BEGIN SELECT RAISE(ABORT,'This draft predates a permanent redaction.'); END;
    ")?;
    maintain(store)?;
    Ok(())
}

pub(super) fn start(app: &AppHandle, ws: &Arc<Workspace>) {
    let weak = Arc::downgrade(ws);
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(900));
        let Some(ws) = weak.upgrade() else { break };
        let Ok(_guard) = ws.lock.try_lock() else {
            continue;
        };
        if ws.active.lock().unwrap().is_some() {
            continue;
        }
        if crate::learning::expire(&app, &ws.store).is_err() {
            log::warn!("Pending spelling cleanup will retry.");
        }
        match maintain(&ws.store) {
            Ok(true) => ws.emit(&app),
            Ok(false) => {}
            Err(_) => log::warn!("Meeting audio maintenance will retry."),
        }
    });
}

fn maintain(store: &Store) -> Result<bool> {
    let db = store.conn()?;
    let pending = db
        .prepare("SELECT document_id FROM privacy_cleanup")?
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut changed = false;
    for id in pending {
        if finish(store, &id).is_ok() {
            changed = true
        } else {
            log::warn!("Private audio cleanup is pending. Playback remains disabled.");
        }
    }
    let expired = db
        .prepare(
            "SELECT id FROM workspace_documents JOIN privacy_audio ON id=document_id
        WHERE expires<=unixepoch() AND json_extract(body,'$.stage')='complete'
        AND json_extract(body,'$.audio_path') IS NOT NULL AND json_array_length(body,'$.segments')>0
        AND coalesce(json_array_length(body,'$.stage_errors'),0)=0",
        )?
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    for id in expired {
        if let Ok(doc) = store.get(&id) {
            remove(store, doc, true)?;
            changed = true;
        }
    }
    Ok(changed)
}

fn owned(store: &Store, id: &str, path: &Path) -> bool {
    path.parent() == Some(store.media.as_path())
        && path
            .file_name()
            .is_some_and(|f| f.to_string_lossy().starts_with(&format!("{id}.")))
}

fn mask_audio(
    store: &Store,
    id: &str,
    source: &Path,
    output: &Path,
    start: f64,
    end: f64,
) -> Result<()> {
    ensure!(owned(store, id, source), "Missing managed playback copy.");
    let normalized = store.media.join(format!("{id}.pcm.wav"));
    let mut input = if normalized.is_file() {
        normalized
    } else {
        source.to_owned()
    };
    ensure!(!input.is_symlink(), "Unable to verify the managed audio.");
    let valid = hound::WavReader::open(&input).is_ok_and(|r| {
        r.spec().sample_format == hound::SampleFormat::Float
            && r.spec().channels == 1
            && r.spec().sample_rate == 16000
    });
    if !valid {
        let temp = store.media.join(format!("{id}.private-decode.wav"));
        if temp.exists() {
            fs::remove_file(&temp)?;
        }
        decode::decode(&input, &temp, &AtomicBool::new(false))?;
        input = temp;
    }
    let mut reader = hound::WavReader::open(&input)?;
    let spec = reader.spec();
    let tmp = output.with_extension("partial");
    if tmp.exists() {
        fs::remove_file(&tmp)?;
    }
    let mut writer = hound::WavWriter::create(&tmp, spec)?;
    let range = (start * spec.sample_rate as f64).floor() as usize
        ..(end * spec.sample_rate as f64).ceil() as usize;
    for (index, sample) in reader.samples::<f32>().enumerate() {
        let value = sample?;
        writer.write_sample(if range.contains(&index) { 0f32 } else { value })?;
    }
    writer.finalize()?;
    fs::File::open(&tmp)?.sync_all()?;
    fs::rename(&tmp, output)?;
    Ok(())
}

fn finish(store: &Store, id: &str) -> Result<()> {
    ensure!(valid_key(id), "Invalid recording reference");
    let mut db = store.conn()?;
    let raw: Option<String> = db
        .query_row(
            "SELECT task FROM privacy_cleanup WHERE document_id=?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(raw) = raw else { return Ok(()) };
    let task: Cleanup = serde_json::from_str(&raw)?;
    let mut keep = None;
    if let (Some(source), Some((start, end))) = (&task.source, task.mask) {
        let output = store
            .media
            .join(format!("{id}.masked-{}.wav", task.revision));
        if !output.exists() {
            mask_audio(store, id, source, &output, start, end)?;
        }
        ensure!(
            !output.is_symlink() && hound::WavReader::open(&output).is_ok(),
            "Could not verify masked audio."
        );
        keep = Some(output);
    }
    // Every other recovery / normalized track, worker checkpoint and temporary
    // may still contain the deleted interval.
    for entry in fs::read_dir(&store.media)? {
        let item = entry?;
        let path = item.path();
        if owned(store, id, &path) && Some(&path) != keep.as_ref() && !item.file_type()?.is_dir() {
            fs::remove_file(path)?;
        }
    }
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if let Some(path) = keep {
        tx.execute(
            "UPDATE workspace_documents SET body=json_set(body,'$.audio_path',?2) WHERE id=?1",
            params![id, path.to_string_lossy()],
        )?;
    }
    tx.execute("DELETE FROM privacy_cleanup WHERE document_id=?1", [id])?;
    tx.commit()?;
    Ok(())
}

fn valid_key(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub(super) fn remove(store: &Store, doc: Document, audio_only: bool) -> Result<()> {
    let id = &doc.id;
    ensure!(valid_key(id), "Invalid recording reference.");
    let mut db = store.conn()?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let task = Cleanup {
        source: None,
        mask: None,
        revision: doc.revision,
    };
    tx.execute(
        "INSERT OR REPLACE INTO privacy_cleanup VALUES(?1,?2)",
        params![id, serde_json::to_string(&task)?],
    )?;
    if audio_only {
        tx.execute(
            "UPDATE workspace_documents SET body=json_set(body,'$.audio_path',null) WHERE id=?1",
            [id],
        )?;
        tx.execute("UPDATE workspace_drafts SET body=json_set(body,'$.audio_path',null) WHERE document_id=?1",[id])?;
        tx.execute("DELETE FROM privacy_audio WHERE document_id=?1", [id])?;
    } else {
        tx.execute(
            "UPDATE workspace_import_receipts SET body='null' WHERE document_id=?1",
            [id],
        )?;
        tx.execute("DELETE FROM workspace_documents WHERE id=?1", [id])?;
    }
    tx.commit()?;
    finish(store, id)
}

pub(super) fn check_edit(old: &Segment, new: &Segment) -> Result<()> {
    ensure!(
        old.original_text != REDACTED || (old.text == new.text && new.original_text == REDACTED),
        "Permanently redacted lines cannot be restored."
    );
    Ok(())
}

fn prepare_redaction(store: &Store, mut doc: Document, first: usize, last: usize) -> Result<()> {
    let id = &doc.id;
    ensure!(
        valid_key(id) && first <= last && last < doc.segments.len(),
        "Choose a valid range."
    );
    let selected = &doc.segments[first..=last];
    let start = selected
        .iter()
        .map(|s| s.start)
        .fold(f64::INFINITY, f64::min);
    let end = selected.iter().map(|s| s.end).fold(0f64, f64::max);
    ensure!(
        start.is_finite()
            && end.is_finite()
            && start >= 0.
            && (end > start || doc.audio_path.is_none()),
        "The selected lines have no audio range."
    );
    let source = doc.audio_path.take().map(PathBuf::from);
    if let Some(path) = &source {
        ensure!(
            owned(store, id, path) && path.is_file() && !path.is_symlink(),
            "No verified managed audio. Delete audio first."
        );
        ensure!(
            fs4::available_space(&store.media)? > (doc.duration * 64000.) as u64 + 16 * 1024 * 1024,
            "Free up space to create the masked recording."
        );
    }
    for (i, segment) in doc.segments.iter_mut().enumerate() {
        if (first..=last).contains(&i) || (segment.end > start && segment.start < end) {
            // Only masked passages lose their review status. Other disputed
            // evidence must stay out of Ask and recipes until reviewed.
            doc.review_sources.remove(&segment.id);
            segment.text = REDACTED.into();
            segment.original_text = REDACTED.into();
            segment.speaker = None;
        }
    }
    doc.turns
        .retain(|turn| turn.end <= start || turn.start >= end);
    doc.original_turns = Some(doc.turns.clone());
    if doc.audio_breaks.is_some() || matches!(doc.source, Source::File) {
        doc.audio_breaks
            .get_or_insert_with(Vec::new)
            .extend([start, end]);
    }
    for (index, speaker) in doc.speakers.iter_mut().enumerate() {
        if doc.automatic_names.get(&speaker.id) == Some(&speaker.name) {
            speaker.name = format!("Speaker {}", index + 1);
        }
    }
    doc.automatic_names.clear();
    doc.live_segments.clear();
    doc.notes = None;
    doc.notes_candidate = None;
    doc.notes_section = None;
    doc.stage_errors.clear();
    doc.error = None;
    let expected = doc.revision;
    doc.revision = expected.checked_add(1).context("Revision exhausted")?;
    let task = Cleanup {
        source,
        mask: Some((start, end)),
        revision: doc.revision,
    };
    let mut db = store.conn()?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    ensure!(tx.execute("UPDATE workspace_documents SET body=?2 WHERE id=?1 AND json_extract(body,'$.revision')=?3",params![id,serde_json::to_string(&doc)?,expected])?==1,"Transcript changed. Reopen and confirm the new selection.");
    tx.execute(
        "INSERT INTO privacy_cleanup VALUES(?1,?2)",
        params![id, serde_json::to_string(&task)?],
    )?;
    tx.execute(
        "INSERT OR REPLACE INTO privacy_revision VALUES(?1,?2)",
        params![id, doc.revision],
    )?;
    tx.execute("DELETE FROM workspace_drafts WHERE document_id=?1", [id])?;
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='workspace_screen_context')",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        tx.execute(
            "DELETE FROM workspace_screen_context WHERE document_id=?1",
            [id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[derive(Deserialize, specta::Type)]
pub struct PrivacyRequest {
    action: String,
    id: Option<String>,
    days: Option<u32>,
    revision: Option<u32>,
    first: Option<u32>,
    last: Option<u32>,
}
#[derive(Serialize, specta::Type)]
pub struct PrivacyStatus {
    days: u32,
    expires: Option<i64>,
    redacted: bool,
    pending: bool,
}

fn status(store: &Store, id: &str) -> Result<PrivacyStatus> {
    Ok(store.conn()?.query_row(
        "SELECT days,(SELECT expires FROM privacy_audio WHERE document_id=?1),
        EXISTS(SELECT 1 FROM privacy_revision WHERE document_id=?1),
        EXISTS(SELECT 1 FROM privacy_cleanup WHERE document_id=?1)
        FROM privacy_policy WHERE id=1",
        [id],
        |r| {
            Ok(PrivacyStatus {
                days: r.get(0)?,
                expires: r.get(1)?,
                redacted: r.get(2)?,
                pending: r.get(3)?,
            })
        },
    )?)
}

fn handle(app: &AppHandle, request: PrivacyRequest) -> Result<PrivacyStatus> {
    let ws = app.state::<Arc<Workspace>>();
    let store = &ws.store;
    let id = request.id.as_deref().unwrap_or_default();
    if request.action == "status" {
        return status(store, id);
    }
    let _guard = ws.lock.lock().unwrap();
    match request.action.as_str() {
        "policy" => {
            let days = request.days.context("Missing retention period.")?;
            ensure!(
                matches!(days, 0 | 7 | 30 | 90),
                "Choose a listed retention period."
            );
            store
                .conn()?
                .execute("UPDATE privacy_policy SET days=?1 WHERE id=1", [days])?;
        }
        "keep" => {
            store
                .conn()?
                .execute("DELETE FROM privacy_audio WHERE document_id=?1", [id])?;
        }
        "resume" => {
            finish(store, id)?;
        }
        "redact" => {
            store.available(id)?;
            let doc = store.get(id)?;
            ensure!(
                matches!(doc.source, Source::File | Source::Meeting) && doc.history_id.is_none(),
                "Only meetings and imports can be redacted."
            );
            ensure!(
                doc.stage == Stage::Complete && ws.active.lock().unwrap().as_deref() != Some(id),
                "Finish processing before redacting."
            );
            ensure!(
                Some(doc.revision) == request.revision,
                "Transcript changed. Review it again."
            );
            prepare_redaction(
                store,
                doc,
                request.first.context("Choose a start line.")? as usize,
                request.last.context("Choose an end line.")? as usize,
            )?;
            let _ = app.emit("workspace-redaction", id);
            if finish(store, id).is_err() {
                log::warn!("Private playback cleanup will retry.");
            }
        }
        _ => bail!("Unknown privacy action."),
    }
    ws.emit(app);
    status(store, id)
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_privacy(
    app: AppHandle,
    request: PrivacyRequest,
) -> std::result::Result<PrivacyStatus, String> {
    tauri::async_runtime::spawn_blocking(move || handle(&app, request).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(store: &Store, source: Source) -> Result<Document> {
        let mut doc = Workspace::new_document("Planning".into(), source, JobOptions::default());
        store.put(&doc)?;
        let path = store.media.join(format!("{}.wav", doc.id));
        let mut writer = hound::WavWriter::create(
            &path,
            hound::WavSpec {
                channels: 1,
                sample_rate: 16000,
                bits_per_sample: 32,
                sample_format: hound::SampleFormat::Float,
            },
        )?;
        for _ in 0..48000 {
            writer.write_sample(0.25f32)?;
        }
        writer.finalize()?;
        doc.stage = Stage::Recording;
        doc.audio_path = Some(path.to_string_lossy().into());
        store.put(&doc)?;
        doc.stage = Stage::Complete;
        doc.duration = 3.;
        doc.segments = ["start", "confidential", "finish"]
            .iter()
            .enumerate()
            .map(|(index, text)| Segment {
                id: format!("s{index}"),
                start: index as f64,
                end: index as f64 + 1.,
                speaker: Some("a".into()),
                text: text.to_string(),
                original_text: text.to_string(),
            })
            .collect();
        doc.speakers.push(Speaker {
            id: "a".into(),
            name: "Asha".into(),
        });
        doc.turns.push(SpeakerTurn {
            start: 0.,
            end: 3.,
            speaker: "a".into(),
        });
        doc.live_segments.push(LiveSegment {
            id: "preview".into(),
            source: LiveSource::Mic,
            start: 0.,
            end: 3.,
            text: "confidential".into(),
        });
        store.put(&doc)?;
        Ok(doc)
    }

    #[test]
    fn redaction_preserves_review_flags_outside_the_masked_interval() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let mut doc = fixture(&store, Source::Meeting)?;
        doc.segments[2].start = 1.8;
        doc.review_sources = ["s0".into(), "s1".into(), "s2".into()].into();
        store.put(&doc)?;
        let id = doc.id.clone();
        prepare_redaction(&store, doc, 1, 1)?;
        let masked = store.get(&id)?;
        assert_eq!(masked.review_sources.len(), 1);
        assert!(masked.review_sources.contains("s0"));
        assert_eq!(masked.segments[1].text, REDACTED);
        assert_eq!(masked.segments[2].text, REDACTED);
        Ok(())
    }

    #[test]
    fn crash_after_journal_hides_audio_and_cannot_revive_stale_copies() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let doc = fixture(&store, Source::Meeting)?;
        let id = &doc.id;
        let source = PathBuf::from(doc.audio_path.as_ref().unwrap());
        let checkpoint = store.media.join(format!("{id}.notes-checkpoint"));
        fs::write(&checkpoint, b"confidential")?;
        store.save_user_notes(id, "my own notes")?;
        store.save_draft(&doc)?;
        store.conn()?.execute_batch(
            "CREATE TABLE workspace_screen_context(document_id TEXT PRIMARY KEY,evidence TEXT)",
        )?;
        store.conn()?.execute(
            "INSERT INTO workspace_screen_context VALUES(?1,'confidential')",
            [id],
        )?;
        assert!(!store.list(Some("confidential"), None, 10, 0)?.is_empty());
        prepare_redaction(&store, doc.clone(), 1, 1)?;
        let locked = store.get(id)?;
        assert!(locked.audio_path.is_none());
        assert!(status(&store, id)?.pending);
        assert!(locked.live_segments.is_empty());
        assert!(store.draft(id)?.is_none());
        assert!(store.save_draft(&doc).is_err());
        assert!(store.put(&doc).is_err());
        assert!(store.list(Some("confidential"), None, 10, 0)?.is_empty());
        assert!(store.search_passages("confidential", 10)?.is_empty());
        assert_eq!(
            store
                .conn()?
                .query_row("SELECT count(*) FROM workspace_screen_context", [], |r| r
                    .get::<_, i64>(
                    0
                ))?,
            0
        );
        drop(store);
        let reopened = Store::new(dir.path())?;
        let masked = reopened.get(id)?;
        assert_eq!(masked.segments[1].text, REDACTED);
        assert_eq!(masked.segments[1].original_text, REDACTED);
        assert_eq!(reopened.user_notes(id)?, "my own notes");
        assert!(check_edit(&masked.segments[1], &doc.segments[1]).is_err());
        assert!(!status(&reopened, id)?.pending);
        assert!(!checkpoint.exists() && !source.exists());
        let samples = hound::WavReader::open(masked.audio_path.unwrap())?
            .samples::<f32>()
            .collect::<Result<Vec<_>, _>>()?;
        assert_eq!(samples.len(), 48000);
        assert_eq!(samples[15999], 0.25);
        assert!(samples[16000..32000].iter().all(|s| *s == 0.));
        assert_eq!(samples[32000], 0.25);
        Ok(())
    }
    #[test]
    fn expiry_only_applies_to_future_captures_and_respects_keep() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let previous = fixture(&store, Source::Meeting)?;
        assert_eq!(status(&store, &previous.id)?.days, 0);
        store
            .conn()?
            .execute("UPDATE privacy_policy SET days=7", [])?;
        let keep = fixture(&store, Source::Meeting)?;
        let expired = fixture(&store, Source::Meeting)?;
        let imported = fixture(&store, Source::File)?;
        assert!(status(&store, &previous.id)?.expires.is_none());
        assert!(status(&store, &keep.id)?.expires.is_some());
        assert!(status(&store, &imported.id)?.expires.is_none());
        store
            .conn()?
            .execute("DELETE FROM privacy_audio WHERE document_id=?1", [&keep.id])?;
        store
            .conn()?
            .execute("UPDATE privacy_audio SET expires=1", [])?;
        assert!(maintain(&store)?);
        assert!(store.get(&expired.id)?.audio_path.is_none());
        assert!(!Path::new(expired.audio_path.as_ref().unwrap()).exists());
        assert_eq!(store.get(&expired.id)?.segments[1].text, "confidential");
        for doc in [previous, keep, imported] {
            assert!(Path::new(store.get(&doc.id)?.audio_path.as_ref().unwrap()).exists());
        }
        Ok(())
    }
    #[test]
    fn removal_only_cleans_managed_files_and_never_restores_trashed_content() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let doc = fixture(&store, Source::File)?;
        let external = dir.path().join("source.wav");
        fs::copy(doc.audio_path.as_ref().unwrap(), &external)?;
        let mut foreign = doc.clone();
        foreign.audio_path = Some(external.to_string_lossy().into());
        assert!(prepare_redaction(&store, foreign, 0, 1).is_err());
        store.conn()?.execute(
            "INSERT INTO personal_trash VALUES(?1,unixepoch())",
            [&doc.id],
        )?;
        remove(&store, doc.clone(), false)?;
        assert!(external.exists());
        assert!(!Path::new(doc.audio_path.as_ref().unwrap()).exists());
        assert!(store.get(&doc.id).is_err());
        assert!(store
            .conn()?
            .query_row("SELECT count(*)=0 FROM personal_trash", [], |r| r
                .get::<_, bool>(0))?);
        Ok(())
    }
}
