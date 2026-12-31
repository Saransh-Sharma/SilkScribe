//! Local note identities are independent of calendar connections and audio jobs.
#[path = "meeting_series.rs"]
pub mod meeting_series;
use super::{store::Store, types::*, Workspace};
use anyhow::{ensure, Result};
use rusqlite::{params, OptionalExtension};
use std::sync::Arc;
use tauri::{AppHandle, Manager};

pub fn migrate(store: &Store) -> Result<()> {
    let mut conn = store.conn()?;
    let tx = conn.transaction()?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS personal_events(event TEXT PRIMARY KEY, document_id TEXT UNIQUE NOT NULL);
        CREATE TABLE IF NOT EXISTS personal_trash(document_id TEXT PRIMARY KEY, deleted_at INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS personal_labels(document_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, PRIMARY KEY(document_id,kind,label));
        CREATE INDEX IF NOT EXISTS personal_label_lookup ON personal_labels(kind,label);
        CREATE TRIGGER IF NOT EXISTS personal_cleanup AFTER DELETE ON workspace_documents BEGIN
          DELETE FROM personal_events WHERE document_id=old.id;
          DELETE FROM personal_trash WHERE document_id=old.id;
          DELETE FROM personal_labels WHERE document_id=old.id;
        END;")?;
    meeting_series::migrate(&tx)?;
    tx.commit()?;
    Ok(())
}

fn cue_time(input: &str) -> Result<f64> {
    let time = input
        .split_whitespace()
        .next()
        .unwrap_or("")
        .replace(',', ".");
    let mut parts = time.split(':').rev();
    let seconds: f64 = parts.next().unwrap_or("").parse()?;
    let minutes: u32 = parts.next().unwrap_or("").parse()?;
    let hours: u32 = parts.next().unwrap_or("0").parse()?;
    ensure!(
        parts.next().is_none() && (0.0..60.).contains(&seconds) && minutes < 60,
        "Check subtitle timestamps"
    );
    Ok(seconds + minutes as f64 * 60. + hours as f64 * 3600.)
}
fn parse_transcript(doc: &mut Document, body: &str) -> Result<()> {
    let mut lines = body.lines().map(str::trim).peekable();
    let mut time = (0., 0.);
    let mut metadata = false;
    while let Some(line) = lines.next() {
        if line.is_empty() {
            metadata = false;
            continue;
        }
        if metadata {
            continue;
        }
        if line.starts_with("WEBVTT") || line.starts_with("NOTE ") || line == "STYLE" {
            metadata = true;
            continue;
        }
        if !line.contains("-->")
            && lines.peek().is_some_and(|s| s.contains(" --> "))
            && line.parse::<usize>().is_ok()
        {
            continue;
        }
        if let Some((start, end)) = line.split_once(" --> ") {
            time = (cue_time(start)?, cue_time(end)?);
            ensure!(
                time.0 <= time.1 && time.1 < 86400. * 30.,
                "Invalid subtitle range"
            );
            doc.duration = doc.duration.max(time.1);
            continue;
        }
        let (speaker, text) =
            if let Some((name, text)) = line.strip_prefix("<v ").and_then(|s| s.split_once('>')) {
                ensure!(
                    !name.is_empty() && name.len() < 256,
                    "Invalid speaker label"
                );
                let id = if let Some(person) = doc.speakers.iter().find(|s| s.name == name) {
                    person.id.clone()
                } else {
                    let id = format!("s{}", doc.speakers.len() + 1);
                    ensure!(doc.speakers.len() < 256, "Too many speaker names");
                    doc.speakers.push(Speaker {
                        id: id.clone(),
                        name: name.into(),
                    });
                    id
                };
                (Some(id), text.trim_end_matches("</v>").trim())
            } else {
                (None, line)
            };
        if text.is_empty() {
            continue;
        }
        doc.segments.push(Segment {
            id: format!("line-{}", doc.segments.len()),
            text: text.into(),
            original_text: text.into(),
            speaker,
            start: time.0,
            end: time.1,
        });
    }
    doc.diarized = !doc.speakers.is_empty();
    Ok(())
}

// A first line belongs to its author. Only imported transcripts go through
// speaker parsing and become eligible evidence for generated meeting notes.
enum NoteBody {
    Transcript(String),
    Private(String),
}

impl Store {
    pub fn available(&self, id: &str) -> Result<()> {
        ensure!(
            !self.conn()?.query_row(
                "SELECT EXISTS(SELECT 1 FROM personal_trash WHERE document_id=?1)",
                [id],
                |r| r.get::<_, bool>(0)
            )?,
            "Restore this note from Trash first."
        );
        Ok(())
    }
    fn prepare_note(
        &self,
        title: String,
        event: Option<String>,
        body: Option<NoteBody>,
        occurrence: Option<&crate::calendar::CalendarEvent>,
    ) -> Result<Document> {
        ensure!(
            event.is_none() || !matches!(body, Some(NoteBody::Private(_))),
            "Private writing needs a new note."
        );
        let mut conn = self.conn()?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if let Some(key) = &event {
            ensure!(!key.trim().is_empty() && key.len() < 4096, "Invalid event");
            if let Some(id) = tx
                .query_row(
                    "SELECT document_id FROM personal_events WHERE event=?1",
                    [key],
                    |r| r.get::<_, String>(0),
                )
                .optional()?
            {
                self.available(&id)?;
                return self.get(&id);
            }
        }
        let mut doc = Workspace::new_document(
            title.trim().chars().take(300).collect(),
            if matches!(body, Some(NoteBody::Transcript(_))) {
                Source::File
            } else {
                Source::Meeting
            },
            JobOptions::default(),
        );
        if doc.title.is_empty() {
            doc.title = "Untitled meeting".into();
        }
        doc.stage = Stage::Complete;
        // Preparing tomorrow's note today should display the scheduled day.
        // Never overwrite a previously edited day when reopening an occurrence.
        if let Some(invitation) = occurrence {
            if invitation.start.is_finite() && invitation.start > 0. {
                doc.meeting_date = Some(invitation.start as i64);
            }
        }
        if let Some(NoteBody::Transcript(body)) = &body {
            ensure!(
                !body.trim().is_empty() && body.len() <= 2_000_000,
                "Paste a transcript up to 2 MB."
            );
            parse_transcript(&mut doc, body)?;
            ensure!(
                !doc.segments.is_empty() && doc.segments.len() < 65000,
                "Check the transcript length."
            );
        }
        tx.execute(
            "INSERT INTO workspace_documents(id,created_at,body) VALUES(?1,?2,?3)",
            params![doc.id, doc.created_at, serde_json::to_string(&doc)?],
        )?;
        // Both rows commit together so a failed first save never leaves a
        // blank document behind. The normal private-note triggers still run.
        if let Some(NoteBody::Private(text)) = body {
            tx.execute(
                "INSERT INTO workspace_user_notes(document_id,body,updated_at) VALUES(?1,?2,unixepoch())",
                params![doc.id, text],
            )?;
        }
        if let Some(key) = event {
            tx.execute(
                "INSERT INTO personal_events VALUES(?1,?2)",
                params![key, doc.id],
            )?;
            if let Some(e) = occurrence {
                meeting_series::attach(&tx, &doc.id, e, true)?;
            }
        }
        tx.commit()?;
        Ok(doc)
    }
    fn trash(&self, id: &str, remove: bool) -> Result<()> {
        let mut conn = self.conn()?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        if remove {
            let body: String = tx.query_row(
                "SELECT body FROM workspace_documents WHERE id=?1",
                [id],
                |r| r.get(0),
            )?;
            let doc: Document = serde_json::from_str(&body)?;
            ensure!(
                !doc.stage.active()
                    && !matches!(doc.stage, Stage::Recording | Stage::Paused | Stage::Queued),
                "Finish processing first."
            );
            tx.execute(
                "INSERT OR IGNORE INTO personal_trash VALUES(?1,unixepoch())",
                [id],
            )?;
        } else {
            tx.execute("DELETE FROM personal_trash WHERE document_id=?1", [id])?;
        }
        tx.commit()?;
        Ok(())
    }
}

fn state(app: &AppHandle) -> Arc<Workspace> {
    app.state::<Arc<Workspace>>().inner().clone()
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_prepare(
    app: AppHandle,
    title: String,
    event: Option<String>,
    text: Option<String>,
    private_text: Option<String>,
) -> Result<Document, String> {
    let body = match (text, private_text) {
        (Some(_), Some(_)) => return Err("Choose a transcript or a private note.".into()),
        (Some(transcript), None) => Some(NoteBody::Transcript(transcript)),
        (None, Some(line)) => Some(NoteBody::Private(line)),
        (None, None) => None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let ws = state(&app);
        let _guard = ws.lock.lock().unwrap();
        let occurrence = event
            .as_deref()
            .and_then(|id| crate::calendar::event_by_id(&app, id));
        let doc = ws
            .store
            .prepare_note(title, event, body, occurrence.as_ref())
            .map_err(|e| e.to_string())?;
        ws.emit(&app);
        Ok(doc)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_trash(app: AppHandle, id: String, remove: bool) -> Result<(), String> {
    let ws = state(&app);
    let _guard = ws.lock.lock().unwrap();
    ws.store.trash(&id, remove).map_err(|e| e.to_string())?;
    ws.emit(&app);
    Ok(())
}
/// Personal meetings and imports, plus explicit dictation requests.
/// The caller computes local midnight
/// boundaries in Unix seconds, including timezone and DST transitions.
#[tauri::command]
#[specta::specta]
pub async fn workspace_library(
    app: AppHandle,
    query: Option<String>,
    filter: Option<String>,
    offset: u32,
    from: Option<i64>,
    to: Option<i64>,
) -> Result<Vec<DocumentSummary>, String> {
    let ws = state(&app);
    tauri::async_runtime::spawn_blocking(move || {
        ws.store
            .library(
                query.as_deref(),
                filter.as_deref(),
                offset as usize,
                from,
                to,
            )
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_move_to_folder(
    app: AppHandle,
    ids: Vec<String>,
    folder: String,
    from_folder: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = state(&app);
        let _guard = ws.lock.lock().unwrap();
        ws.store
            .move_to_folder(&ids, &folder, from_folder.as_deref())
            .map_err(|e| e.to_string())?;
        ws.emit(&app);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn labels(
    store: &Store,
    id: Option<String>,
    kind: String,
    change: Option<String>,
    remove: bool,
) -> Result<Vec<String>> {
    ensure!(
        matches!(kind.as_str(), "folder" | "person" | "company"),
        "Unknown category"
    );
    let mut conn = store.conn()?;
    let tx = if id.is_some() && change.is_some() {
        conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?
    } else {
        conn.transaction()?
    };
    if let (Some(id), Some(label)) = (&id, change) {
        let label = label.trim();
        ensure!(
            !label.is_empty()
                && label.chars().count() <= 80
                && !label.chars().any(char::is_control),
            "Use a name of 1–80 characters."
        );
        ensure!(
            tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace_documents WHERE id=?1
                 AND id NOT IN (SELECT document_id FROM personal_trash))",
                [id],
                |r| r.get::<_, bool>(0)
            )?,
            "Note removed"
        );
        if remove {
            tx.execute(
                "DELETE FROM personal_labels WHERE document_id=?1 AND kind=?2 AND label=?3",
                params![id, kind, label],
            )?;
            if kind == "folder" {
                // Legacy documents and a bulk move can both set a primary.
                // Clear a duplicate secondary label in the same transaction.
                tx.execute(
                    "UPDATE workspace_documents SET body=json_remove(body,'$.folder')
                    WHERE id=?1 AND json_extract(body,'$.folder')=?2",
                    params![id, label],
                )?;
            }
        } else {
            tx.execute(
                "INSERT OR IGNORE INTO personal_labels(document_id,kind,label)
                SELECT id,?2,?3 FROM workspace_documents WHERE id=?1
                  AND (?2<>'folder' OR json_extract(body,'$.folder') IS NOT ?3)",
                params![id, kind, label],
            )?;
        }
    }
    let values = tx
        .prepare(
            "SELECT label FROM personal_labels
            WHERE (?1 IS NULL OR document_id=?1) AND kind=?2
              AND document_id NOT IN (SELECT document_id FROM personal_trash)
        UNION SELECT json_extract(body,'$.folder') AS label FROM workspace_documents
            WHERE ?2='folder' AND (?1 IS NULL OR id=?1)
              AND json_extract(body,'$.folder') IS NOT NULL
              AND id NOT IN (SELECT document_id FROM personal_trash)
        ORDER BY label COLLATE NOCASE,label",
        )?
        .query_map(params![id, kind], |r| r.get(0))?
        .collect::<rusqlite::Result<Vec<String>>>()?;
    tx.commit()?;
    Ok(values)
}

/// A person can be tagged independently from the names inferred for the call.
#[tauri::command]
#[specta::specta]
pub async fn workspace_labels(
    app: AppHandle,
    id: Option<String>,
    kind: String,
    change: Option<String>,
    remove: bool,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = state(&app);
        let changed = id.is_some() && change.is_some();
        let _guard = changed.then(|| ws.lock.lock().unwrap());
        let values = labels(&ws.store, id, kind, change, remove).map_err(|e| e.to_string())?;
        if changed {
            ws.emit(&app);
        }
        Ok(values)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn first_line_stays_private_and_commits_with_its_document() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let db = Store::new(temp.path())?;
        let line = "<v Sam>Check with Mira.</v> 🌼";
        let first_line = || Some(NoteBody::Private(line.to_owned()));
        let doc = db.prepare_note("Note".into(), None, first_line(), None)?;
        assert!(doc.segments.is_empty() && doc.speakers.is_empty());
        assert!(matches!(doc.source, Source::Meeting));
        assert_eq!(db.user_notes(&doc.id)?, line);
        assert!(!serde_json::to_string(&db.get(&doc.id)?)?.contains("Mira"));
        db.conn()?.execute_batch(
            "CREATE TRIGGER fail_first_line BEFORE INSERT ON workspace_user_notes
             BEGIN SELECT RAISE(ABORT,'write failed'); END;",
        )?;
        assert!(db
            .prepare_note("Retry".into(), None, first_line(), None)
            .is_err());
        assert_eq!(db.summaries(None, None, 10, 0)?.len(), 1);
        Ok(())
    }

    #[test]
    fn caption_times_and_voice_labels_survive_import() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let db = Store::new(temp.path())?;
        let doc = db.prepare_note(
            "Conversation".into(),
            None,
            Some(NoteBody::Transcript(
                "WEBVTT\n\n1\n00:00:02,750 --> 00:00:06.120\n<v Sam>Ship on Monday.</v>".into(),
            )),
            None,
        )?;
        assert_eq!(doc.segments.len(), 1);
        assert_eq!(doc.segments[0].start, 2.75);
        assert_eq!(doc.speakers[0].name, "Sam");
        assert_eq!(doc.duration, 6.12);
        assert_eq!(doc.segments[0].text, "Ship on Monday.");
        Ok(())
    }

    #[test]
    fn confirmed_contacts_stay_separate_from_same_name_speakers_and_other_contacts() -> Result<()> {
        let root = tempfile::tempdir()?;
        let db = Store::new(root.path())?;
        let prepare = || {
            db.prepare_note(
                "Review".into(),
                None,
                Some(NoteBody::Transcript("<v Sam>Ship on Monday.</v>".into())),
                None,
            )
        };
        let a = prepare()?;
        let b = prepare()?;
        let c = prepare()?;
        let all = || labels(&db, None, "person".into(), None, false);
        assert!(all()?.is_empty());
        let link = |id: &str, name: &str| {
            labels(
                &db,
                Some(id.into()),
                "person".into(),
                Some(name.into()),
                false,
            )
        };
        link(&a.id, "Sam · North")?;
        link(&b.id, "Sam · South")?;
        link(&c.id, "Sam · North")?;
        assert_eq!(all()?, vec!["Sam · North", "Sam · South"]);
        assert_eq!(
            db.summaries(None, Some("person:Sam · North"), 10, 0)?.len(),
            2
        );
        db.trash(&b.id, true)?;
        assert_eq!(all()?, vec!["Sam · North"]);
        db.delete(&a.id)?;
        assert_eq!(
            db.summaries(None, Some("person:Sam · North"), 10, 0)?[0].id,
            c.id
        );
        Ok(())
    }

    #[test]
    fn prepared_note_uses_the_invitation_day_and_preserves_it_on_reopen() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let event = crate::calendar::CalendarEvent {
            id: "scheduled".into(),
            start: 1_901_201_400.,
            ..Default::default()
        };
        let doc =
            store.prepare_note("Review".into(), Some(event.id.clone()), None, Some(&event))?;
        assert_eq!(doc.meeting_date, Some(1_901_201_400));
        let reopened = store.prepare_note("Review".into(), Some(event.id), None, None)?;
        assert_eq!(reopened.id, doc.id);
        assert_eq!(reopened.meeting_date, doc.meeting_date);
        assert!(reopened.audio_path.is_none());
        Ok(())
    }

    #[test]
    fn duplicate_calendar_clicks_restore_and_purge() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let store = Store::new(temp.path())?;
        let prepare = || store.prepare_note("Demo".into(), Some("calendar-1".into()), None, None);
        let doc = prepare()?;
        store.save_user_notes(&doc.id, "saffron")?;
        assert_eq!(prepare()?.id, doc.id);
        store.trash(&doc.id, true)?;
        assert!(prepare().is_err());
        assert!(store.search_passages("saffron", 5)?.is_empty());
        assert!(store.summaries(None, None, 10, 0)?.is_empty());
        assert_eq!(store.summaries(None, Some("trash"), 10, 0)?.len(), 1);
        store.trash(&doc.id, false)?;
        assert_eq!(store.user_notes(&prepare()?.id)?, "saffron");
        store.delete(&doc.id)?;
        assert_ne!(prepare()?.id, doc.id);
        Ok(())
    }
    #[test]
    fn bulk_moves_change_only_the_requested_membership_and_preserve_search_scope() -> Result<()> {
        let root = tempfile::tempdir()?;
        let store = Store::new(root.path())?;
        let prepare = || {
            store.prepare_note(
                "Review".into(),
                None,
                Some(NoteBody::Transcript("Scope needle".into())),
                None,
            )
        };
        let first = prepare()?;
        let second = prepare()?;
        let ids = [first.id.clone(), second.id.clone()];
        let folder = |id: &str, name: Option<&str>, remove| {
            labels(
                &store,
                Some(id.into()),
                "folder".into(),
                name.map(String::from),
                remove,
            )
        };
        store.set_folder(&first.id, Some("Start".into()))?;
        store.set_folder(&second.id, Some("Existing".into()))?;
        folder(&second.id, Some("Start"), false)?;
        folder(&first.id, Some("Existing"), false)?;
        // A historical series rule can have duplicated the primary.
        store.conn()?.execute(
            "INSERT INTO personal_labels VALUES(?1,'folder','Start')",
            [&first.id],
        )?;
        labels(
            &store,
            Some(first.id.clone()),
            "person".into(),
            Some("Sam".into()),
            false,
        )?;
        let find = |filter| store.library(Some("Scope needle"), Some(filter), 0, None, None);
        assert_eq!(find("folder:Start")?.len(), 2);
        store.move_to_folder(&ids, "  Finish  ", Some("Start"))?;
        assert!(find("folder:Start")?.is_empty());
        assert_eq!(find("folder:Existing")?.len(), 2);
        assert_eq!(find("person:Sam")?.len(), 1);
        for summary in find("folder:Finish")? {
            assert_eq!(summary.folder.as_deref(), Some("Finish"));
            assert_eq!(summary.folders, ["Existing", "Finish"]);
        }
        store.move_to_folder(&ids, "Extra", None)?;
        assert_eq!(
            folder(&first.id, None, false)?,
            ["Existing", "Extra", "Finish"]
        );
        assert_eq!(
            folder(&first.id, Some("Extra"), true)?,
            ["Existing", "Finish"]
        );
        assert_eq!(folder(&first.id, Some("Existing"), true)?, ["Finish"]);
        assert_eq!(store.get(&first.id)?.revision, first.revision);
        store.trash(&second.id, true)?;
        assert!(folder(&second.id, Some("Work"), false).is_err());
        assert_eq!(store.folders()?, ["Finish"]);
        assert_eq!(find("folder:Finish")?.len(), 1);
        store.trash(&second.id, false)?;
        assert_eq!(find("folder:Finish")?.len(), 2);
        Ok(())
    }
}
