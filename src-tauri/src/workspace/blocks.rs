//! Private writing has an independent revision while audio processing and
//! transcript editing are in flight. Text stays in workspace_user_notes (the
//! only searchable copy). This table contains ordered metadata, never text,
//! excerpts or a second copy of a private answer.
use super::{store::Store, Workspace};
use anyhow::{ensure, Context, Result};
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

// A private inline chat never retrieves a meeting or neighboring passages.
// Require the caller to supply the exact text as well as its saved position.
// A recipe ID alone must not grant access to the notebook.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BulletEdit {
    request_id: String,
    revision: u32,
    line: usize,
    original: String,
    instruction: String,
}

impl BulletEdit {
    fn checked_text<'a>(&'a self, note: &PrivateNotebook) -> Result<&'a str> {
        ensure!(
            self.revision == note.revision
                && note.body.split('\n').nth(self.line) == Some(self.original.as_str()),
            "Your note changed. Select the bullet again."
        );
        ensure!(
            !self.instruction.trim().is_empty()
                && self.instruction.chars().count() <= 500
                && self.original.chars().count() <= 2000,
            "Use a shorter bullet or instruction."
        );
        let marker = regex::Regex::new(r"^[ \t]*(?:[-*•]|[0-9]+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?")?;
        let text = marker
            .find(&self.original)
            .map(|prefix| self.original[prefix.end()..].trim())
            .filter(|text| !text.is_empty() && !text.contains(['\r', '\n']))
            .context("Choose one nonempty bullet.")?;
        Ok(text)
    }

    fn suggestion(result: &serde_json::Value) -> Result<super::types::AskAnswer> {
        let error = "The local model couldn’t suggest a single replacement. Try again.";
        ensure!(
            result["citations"] == serde_json::json!(["p1"]) && result["truncated"] != true,
            error
        );
        let answer = result["answer"]
            .as_str()
            .context(error)?
            .replace("[p1]", "");
        let answer = answer.trim();
        ensure!(
            !answer.is_empty()
                && answer.chars().count() <= 2000
                && !answer.contains(['\n', '\r', '\u{2028}', '\u{2029}']),
            error
        );
        // No passage, notebook metadata or citation may enter chat history.
        Ok(super::types::AskAnswer {
            answer: answer.to_owned(),
            sources: Vec::new(),
            truncated: false,
        })
    }
}

impl Workspace {
    pub(super) fn rewrite_bullet(
        &self,
        app: &AppHandle,
        ids: &[String],
        input: &str,
        model: Option<&str>,
    ) -> Result<super::types::AskAnswer> {
        ensure!(ids.len() == 1 && input.len() < 16_384, "Choose one bullet.");
        let edit: BulletEdit = serde_json::from_str(input).context("Choose one bullet.")?;
        ensure!(
            !edit.request_id.trim().is_empty() && edit.request_id.len() <= 64,
            "Invalid rewrite ID."
        );
        let _guard = self.ask_worker.acquire(Some(&edit.request_id))?;
        ensure!(
            !self
                .meeting_active
                .load(std::sync::atomic::Ordering::SeqCst)
                && self.active.lock().unwrap().is_none(),
            super::ASK_BUSY
        );
        let selected = || {
            self.store.available(&ids[0])?;
            edit.checked_text(&notebook(&self.store, &ids[0], None)?)
        };
        let text = selected()?;
        let model_path = super::chat_engine(app, model, false).context(super::ASK_NO_ENGINE)?;
        let request = serde_json::json!({
            "protocol":1, "task":"recipe", "private":true, "model_path":model_path,
            "instruction":format!("Rewrite just this private bullet in English. Preserve its meaning, names, numbers, dates and uncertainty. Return one line, no list marker or explanation. Requested edit: {}", edit.instruction),
            "passages":[{"id":"p1","text":text}],
        });
        let result = super::worker::run(
            app,
            request,
            &self.ask_worker.child,
            &self.ask_worker.cancelled,
        )?;
        selected()?;
        BulletEdit::suggestion(&result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::types::{JobOptions, Source};
    #[test]
    fn private_rewrite_needs_an_exact_current_line_and_returns_no_source_text() -> Result<()> {
        let mut note = PrivateNotebook {
            revision: 3,
            body: "- unrelated\n  - [x] Call Sam\n- personal".into(),
            blocks: vec![],
        };
        let mut edit = BulletEdit {
            request_id: "test-request".into(),
            revision: 3,
            line: 1,
            original: "  - [x] Call Sam".into(),
            instruction: "Shorten".into(),
        };
        assert_eq!(edit.checked_text(&note)?, "Call Sam");
        note.revision += 1;
        assert!(edit.checked_text(&note).is_err());
        edit.revision += 1;
        edit.line = 2;
        assert!(edit.checked_text(&note).is_err());
        edit.line = 1;
        edit.original.push_str("\n- personal");
        assert!(edit.checked_text(&note).is_err());
        let result = |answer: &str| {
            BulletEdit::suggestion(&serde_json::json!({"answer":answer,"citations":["p1"]}))
        };
        let valid = result("Phone Sam. [p1]")?;
        assert_eq!(valid.answer, "Phone Sam.");
        assert!(valid.sources.is_empty());
        assert!(result("Two\nlines").is_err());
        assert!(result("[p1]").is_err());
        assert!(BulletEdit::suggestion(
            &serde_json::json!({"answer":"Unknown [p2]","citations":["p2"]})
        )
        .is_err());
        Ok(())
    }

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
