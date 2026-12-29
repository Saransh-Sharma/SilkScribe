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
        text: Option<String>,
        occurrence: Option<&crate::calendar::CalendarEvent>,
    ) -> Result<Document> {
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
            if text.is_some() {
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
        if let Some(body) = text {
            ensure!(
                !body.trim().is_empty() && body.len() <= 2_000_000,
                "Paste a transcript up to 2 MB."
            );
            parse_transcript(&mut doc, &body)?;
            ensure!(
                !doc.segments.is_empty() && doc.segments.len() < 65000,
                "Check the transcript length."
            );
        }
        tx.execute(
            "INSERT INTO workspace_documents(id,created_at,body) VALUES(?1,?2,?3)",
            params![doc.id, doc.created_at, serde_json::to_string(&doc)?],
        )?;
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
) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = state(&app);
        let _guard = ws.lock.lock().unwrap();
        let occurrence = event
            .as_deref()
            .and_then(|id| crate::calendar::event_by_id(&app, id));
        let doc = ws
            .store
            .prepare_note(title, event, text, occurrence.as_ref())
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
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if let (Some(id), Some(label)) = (&id, change) {
        store.available(id)?;
        let label = label.trim();
        ensure!(
            !label.is_empty() && label.chars().count() <= 80,
            "Use a name of 1–80 characters."
        );
        ensure!(
            tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM workspace_documents WHERE id=?1)",
                [id],
                |r| r.get::<_, bool>(0)
            )?,
            "Note removed"
        );
        tx.execute(
            if remove {
                "DELETE FROM personal_labels WHERE document_id=?1 AND kind=?2 AND label=?3"
            } else {
                "INSERT OR IGNORE INTO personal_labels VALUES(?1,?2,?3)"
            },
            params![id, kind, label],
        )?;
    }
    let values=tx.prepare("SELECT DISTINCT label FROM personal_labels WHERE (?1 IS NULL OR document_id=?1) AND kind=?2 AND document_id NOT IN (SELECT document_id FROM personal_trash) ORDER BY label COLLATE NOCASE")?.query_map(params![id,kind],|r|r.get(0))?.collect::<rusqlite::Result<Vec<String>>>()?;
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
    labels(&state(&app).store, id, kind, change, remove).map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn caption_times_and_voice_labels_survive_import() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let db = Store::new(temp.path())?;
        let doc = db.prepare_note(
            "Conversation".into(),
            None,
            Some("WEBVTT\n\n1\n00:00:02,750 --> 00:00:06.120\n<v Sam>Ship on Monday.</v>".into()),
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
                Some("<v Sam>Ship on Monday.</v>".into()),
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
}
