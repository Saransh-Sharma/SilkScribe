//! Private writing has an independent revision while audio processing and
//! transcript editing are in flight. Text stays in workspace_user_notes (the
//! only searchable copy). This table contains ordered metadata, never text,
//! excerpts or a second copy of a private answer.
use super::{store::Store, Workspace};
use anyhow::{ensure, Result};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::{collections::HashSet, sync::Arc};
use tauri::{AppHandle, Manager};

pub(super) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch("
      CREATE TABLE IF NOT EXISTS private_blocks (
        document_id TEXT PRIMARY KEY, revision INTEGER NOT NULL,
        metadata TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TRIGGER IF NOT EXISTS private_blocks_insert AFTER INSERT ON workspace_user_notes BEGIN
        INSERT INTO private_blocks(document_id,revision) VALUES(new.document_id,1)
        ON CONFLICT(document_id) DO UPDATE SET revision=revision+1,metadata='[]';
      END;
      CREATE TRIGGER IF NOT EXISTS private_blocks_update AFTER UPDATE OF body ON workspace_user_notes BEGIN
        INSERT INTO private_blocks(document_id,revision) VALUES(new.document_id,1)
        ON CONFLICT(document_id) DO UPDATE SET revision=revision+1,metadata='[]';
      END;
      CREATE TRIGGER IF NOT EXISTS private_blocks_delete AFTER DELETE ON workspace_user_notes BEGIN
        DELETE FROM private_blocks WHERE document_id=old.document_id;
      END;")?;
    Ok(())
}

#[derive(Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum PrivateOrigin {
    Written,
    Assistant,
    EditedAssistant,
}

#[derive(Clone, Serialize, Deserialize, Type)]
pub struct PrivateReference {
    pub document_id: String,
    pub revision: u32,
    pub attempt_id: String,
    pub start: Option<f64>,
}

#[derive(Clone, Serialize, Deserialize, Type)]
pub struct PrivateBlock {
    pub id: String,
    pub revision: u32,
    pub depth: u32,
    pub origin: PrivateOrigin,
    pub sources: Vec<PrivateReference>,
}

#[derive(Clone, Serialize, Deserialize, Type)]
pub struct PrivateNotebook {
    pub body: String,
    pub revision: u32,
    pub blocks: Vec<PrivateBlock>,
}

impl PrivateNotebook {
    fn validate(&self) -> Result<()> {
        let mut ids = HashSet::new();
        ensure!(
            self.body.split('\n').count() == self.blocks.len(),
            "Note lines changed. Reopen your note."
        );
        for block in &self.blocks {
            ensure!(
                !block.id.is_empty()
                    && block.id.len() <= 80
                    && ids.insert(&block.id)
                    && block.revision > 0,
                "Invalid note block."
            );
            ensure!(
                block.sources.len() <= 128
                    && block.sources.iter().all(|s| !s.document_id.is_empty()
                        && s.document_id.len() <= 128
                        && s.attempt_id.len() <= 128
                        && s.start.is_none_or(|time| time.is_finite() && time >= 0.)),
                "Invalid note references."
            );
        }
        Ok(())
    }
}

fn notebook(store: &Store, id: &str, change: Option<PrivateNotebook>) -> Result<PrivateNotebook> {
    let mut conn = store.conn()?;
    let mode = if change.is_some() {
        TransactionBehavior::Immediate
    } else {
        TransactionBehavior::Deferred
    };
    let tx = conn.transaction_with_behavior(mode)?;
    let (body, revision, metadata): (String, u32, String) = tx
        .query_row(
            "SELECT coalesce(n.body,''),coalesce(b.revision,0),coalesce(b.metadata,'[]')
         FROM workspace_documents d LEFT JOIN workspace_user_notes n ON n.document_id=d.id
         LEFT JOIN private_blocks b ON b.document_id=d.id WHERE d.id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
        .ok_or_else(|| anyhow::anyhow!("This note was removed."))?;
    if let Some(mut next) = change {
        next.validate()?;
        ensure!(
            next.revision == revision,
            "This note changed elsewhere. Copy your changes before reloading."
        );
        tx.execute("INSERT INTO workspace_user_notes(document_id,body,updated_at) VALUES(?1,?2,unixepoch())
            ON CONFLICT(document_id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at",
            params![id,next.body])?;
        next.revision = tx.query_row(
            "UPDATE private_blocks SET metadata=?2 WHERE document_id=?1 RETURNING revision",
            params![id, serde_json::to_string(&next.blocks)?],
            |r| r.get(0),
        )?;
        tx.commit()?;
        return Ok(next);
    }
    // A legacy editor may have rewritten only the text. Empty metadata tells
    // the editor to assign fresh line identities. Never hide the user's words.
    let blocks = serde_json::from_str(&metadata).unwrap_or_default();
    Ok(PrivateNotebook {
        body,
        revision,
        blocks,
    })
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_note_blocks(
    app: AppHandle,
    id: String,
    change: Option<PrivateNotebook>,
) -> Result<PrivateNotebook, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = app.state::<Arc<Workspace>>();
        notebook(&ws.store, &id, change).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::types::{JobOptions, Source};
    #[test]
    fn legacy_notes_and_blocks_share_revision_and_deletion_boundary() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let db = Store::new(dir.path())?;
        let doc = Workspace::new_document("Review".into(), Source::Meeting, JobOptions::default());
        let id = &doc.id;
        db.put(&doc)?;
        db.save_user_notes(id, "still private")?;
        let mut draft = notebook(&db, id, None)?;
        assert_eq!(draft.body, "still private");
        draft.body = "secret insertion".into();
        draft.blocks.push(PrivateBlock {
            id: "a".into(),
            revision: 1,
            depth: 1,
            origin: PrivateOrigin::Assistant,
            sources: vec![PrivateReference {
                document_id: id.clone(),
                revision: 3,
                attempt_id: String::new(),
                start: Some(4.),
            }],
        });
        let saved = notebook(&db, id, Some(draft.clone()))?;
        assert_eq!(saved.revision, draft.revision + 1);
        assert!(notebook(&db, id, Some(draft)).is_err());
        assert!(db.search_meetings("secret", 10, false)?.is_empty());
        assert_eq!(db.user_notes(id)?, "secret insertion");
        let reopened = Store::new(dir.path())?;
        let mut edited = notebook(&reopened, id, None)?;
        assert_eq!(edited.blocks[0].sources[0].start, Some(4.));
        edited.body.push_str("\nsecond");
        assert!(notebook(&db, id, Some(edited)).is_err());
        db.save_user_notes(id, "manual override")?;
        assert!(notebook(&db, id, None)?.blocks.is_empty());
        assert!(notebook(&db, id, Some(saved)).is_err());
        db.conn()?
            .execute("DELETE FROM workspace_documents WHERE id=?1", [id])?;
        assert_eq!(
            db.conn()?
                .query_row("SELECT COUNT(*) FROM private_blocks", [], |r| r
                    .get::<_, usize>(0))?,
            0
        );
        assert!(notebook(&db, id, None).is_err());
        Ok(())
    }
}
