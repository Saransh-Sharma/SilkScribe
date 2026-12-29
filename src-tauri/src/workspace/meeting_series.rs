//! Calendar connections are optional. A local note keeps an opaque occurrence
//! key after the source disappears, never the invitation or attendee list.
use super::*;
use crate::calendar::{event_by_id, CalendarEvent};
use rusqlite::Transaction;
use serde::Serialize;
use specta::Type;

pub(super) fn migrate(tx: &Transaction<'_>) -> Result<()> {
    tx.execute_batch("CREATE TABLE IF NOT EXISTS personal_occurrences(
      document_id TEXT PRIMARY KEY, series TEXT NOT NULL, starts_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS personal_occurrences_by_series ON personal_occurrences(series,starts_at);
    CREATE TABLE IF NOT EXISTS personal_series_rules(series TEXT PRIMARY KEY, folder TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS personal_occurrence_cleanup AFTER DELETE ON personal_events BEGIN
      DELETE FROM personal_occurrences WHERE document_id=old.document_id;
    END;")?;
    Ok(())
}

pub(super) fn attach(
    tx: &Transaction<'_>,
    id: &str,
    event: &CalendarEvent,
    autofile: bool,
) -> Result<()> {
    if !event.recurring || event.series.is_empty() {
        return Ok(());
    }
    tx.execute(
        "INSERT INTO personal_occurrences(document_id,series,starts_at) VALUES(?1,?2,?3)
        ON CONFLICT(document_id) DO UPDATE SET series=excluded.series,starts_at=excluded.starts_at",
        params![id, event.series, event.start as i64],
    )?;
    if autofile {
        tx.execute(
            "INSERT OR IGNORE INTO personal_labels(document_id,kind,label)
            SELECT ?1,'folder',folder FROM personal_series_rules WHERE series=?2",
            params![id, event.series],
        )?;
    }
    Ok(())
}

#[derive(Serialize, Type)]
pub struct EarlierMeeting {
    pub id: String,
    pub title: String,
    pub start: f64,
    pub decisions: Vec<String>,
    pub actions: Vec<String>,
    pub summary: Vec<String>,
    pub notes: Option<String>,
}

#[derive(Serialize, Type)]
pub struct SeriesInfo {
    pub linked_id: Option<String>,
    pub event: Option<CalendarEvent>,
    pub recurring: bool,
    pub folder: Option<String>,
    pub earlier: Vec<EarlierMeeting>,
}

fn concise(text: &str) -> String {
    text.chars().take(400).collect()
}

fn prepare(
    tx: &Transaction<'_>,
    series: &str,
    starts: i64,
    id: &str,
) -> Result<Vec<EarlierMeeting>> {
    let mut q = tx.prepare(
        "SELECT d.body,o.starts_at,substr(n.body,1,400)
        FROM personal_occurrences o
        JOIN workspace_documents d ON o.document_id=d.id
        LEFT JOIN workspace_user_notes n ON n.document_id=d.id
        WHERE o.series=?1 AND o.starts_at < ?2 AND o.document_id<>?3
        AND o.document_id NOT IN (SELECT document_id FROM personal_trash)
        AND json_extract(d.body,'$.stage')='complete'
        ORDER BY o.starts_at DESC LIMIT 3",
    )?;
    let mut rows = q.query(params![
        series,
        starts.min(chrono::Utc::now().timestamp()),
        id
    ])?;
    let mut earlier = Vec::new();
    while let Some(row) = rows.next()? {
        let doc: Document = serde_json::from_str(&row.get::<_, String>(0)?)?;
        let mut previous = EarlierMeeting {
            id: doc.id,
            title: doc.title,
            start: row.get::<_, i64>(1)? as f64,
            summary: vec![],
            actions: vec![],
            decisions: vec![],
            notes: row.get(2)?,
        };
        if let Some(notes) = doc.notes {
            previous.actions = notes
                .actions
                .iter()
                .filter(|a| !a.done)
                .take(3)
                .map(|a| concise(&a.text))
                .collect();
            previous.decisions = notes
                .decisions
                .iter()
                .take(2)
                .map(|a| concise(&a.text))
                .collect();
            previous.summary = notes
                .summary
                .iter()
                .take(2)
                .map(|a| concise(&a.text))
                .collect();
        }
        earlier.push(previous);
    }
    Ok(earlier)
}

fn apply(
    store: &Store,
    id: &str,
    action: &str,
    input: &str,
    lookup: impl Fn(&str) -> Option<CalendarEvent>,
) -> Result<SeriesInfo> {
    let mut conn = store.conn()?;
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    ensure!(tx.query_row("SELECT EXISTS(SELECT 1 FROM workspace_documents WHERE id=?1 AND id NOT IN (SELECT document_id FROM personal_trash))",[id],|r|r.get::<_,bool>(0))?,"Restore or reopen the note first.");
    let mut linked_id = tx
        .query_row(
            "SELECT event FROM personal_events WHERE document_id=?1",
            [id],
            |r| r.get::<_, String>(0),
        )
        .optional()?;
    match action {
        "unlink" => {
            tx.execute("DELETE FROM personal_events WHERE document_id=?1", [id])?;
            linked_id = None;
        }
        "link" => {
            let event = lookup(input)
                .ok_or_else(|| anyhow::anyhow!("Meeting unavailable. Recheck your calendars."))?;
            ensure!(!tx.query_row("SELECT EXISTS(SELECT 1 FROM personal_events WHERE event=?1 AND document_id<>?2)",params![event.id,id],|r|r.get::<_,bool>(0))?,"This meeting already has a note. Unlink it there first, or restore it from Trash.");
            tx.execute("DELETE FROM personal_events WHERE document_id=?1", [id])?;
            tx.execute(
                "INSERT INTO personal_events(event,document_id) VALUES(?1,?2)",
                params![event.id, id],
            )?;
            attach(&tx, id, &event, true)?;
            linked_id = Some(event.id);
        }
        "folder" | "prepare" | "inspect" => {}
        _ => anyhow::bail!("Unknown meeting action."),
    }
    let event = linked_id.as_deref().and_then(lookup);
    if let Some(e) = &event {
        attach(&tx, id, e, false)?
    }
    let record = tx
        .query_row(
            "SELECT series,starts_at FROM personal_occurrences WHERE document_id=?1",
            [id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
        )
        .optional()?;
    let mut result = SeriesInfo {
        linked_id,
        event,
        recurring: record.is_some(),
        folder: None,
        earlier: vec![],
    };
    if let Some((series, starts)) = record {
        if action == "folder" {
            let folder = input.trim();
            ensure!(
                folder.chars().count() <= 80,
                "Choose a folder name up to 80 characters."
            );
            if folder.is_empty() {
                tx.execute(
                    "DELETE FROM personal_series_rules WHERE series=?1",
                    [&series],
                )?;
            } else {
                tx.execute("INSERT INTO personal_series_rules(series,folder) VALUES(?1,?2) ON CONFLICT(series) DO UPDATE SET folder=excluded.folder",params![series,folder])?;
                tx.execute("INSERT OR IGNORE INTO personal_labels(document_id,kind,label) VALUES(?1,'folder',?2)",params![id,folder])?;
            }
        }
        result.folder = tx
            .query_row(
                "SELECT folder FROM personal_series_rules WHERE series=?1",
                [&series],
                |r| r.get::<_, String>(0),
            )
            .optional()?;
        if action == "prepare" {
            result.earlier = prepare(&tx, &series, starts, id)?;
        }
    } else {
        ensure!(
            action != "folder" && action != "prepare",
            "Link a recurring meeting first."
        )
    }
    tx.commit()?;
    Ok(result)
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_meeting_series(
    app: AppHandle,
    id: String,
    action: String,
    input: String,
) -> Result<SeriesInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = state(&app);
        let info = apply(&ws.store, &id, &action, &input, |event| {
            event_by_id(&app, event)
        })
        .map_err(|e| e.to_string())?;
        if matches!(action.as_str(), "link" | "unlink" | "folder") {
            ws.emit(&app)
        }
        Ok(info)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rules_apply_only_to_linked_occurrences_and_prep_honors_trash() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let store = Store::new(temp.path())?;
        let lookup = |id: &str| {
            Some(CalendarEvent {
                id: id.into(),
                series: "weekly".into(),
                recurring: true,
                start: if id == "a" { 100. } else { 200. },
                ..Default::default()
            })
        };
        let a = store.prepare_note("Demo".into(), None, None, None)?;
        let b = store.prepare_note("Different title".into(), None, None, None)?;
        store.save_user_notes(&a.id, "Review launch")?;
        apply(&store, &a.id, "link", "a", lookup)?;
        apply(&store, &a.id, "folder", "Product", lookup)?;
        assert!(apply(&store, &b.id, "link", "a", lookup).is_err());
        apply(&store, &b.id, "link", "b", lookup)?;
        let info = apply(&store, &b.id, "prepare", "", lookup)?;
        assert_eq!(info.earlier.len(), 1);
        assert_eq!(info.earlier[0].notes.as_deref(), Some("Review launch"));
        assert_eq!(
            store.summaries(None, Some("folder:Product"), 10, 0)?.len(),
            2
        );
        store.trash(&a.id, true)?;
        assert!(apply(&store, &b.id, "prepare", "", lookup)?
            .earlier
            .is_empty());
        store.trash(&a.id, false)?;
        apply(&store, &a.id, "unlink", "", lookup)?;
        assert!(apply(&store, &b.id, "prepare", "", lookup)?
            .earlier
            .is_empty());
        assert_eq!(store.user_notes(&a.id)?, "Review launch");
        Ok(())
    }
}
