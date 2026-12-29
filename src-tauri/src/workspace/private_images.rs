//! Only deliberately pasted images reach this path. Capture, OCR, screen
//! context, export, search and model input never read this table.
use super::{store::Store, Workspace};
use anyhow::{ensure, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::sync::Arc;
use tauri::{AppHandle, Manager};

pub(super) fn migrate(db: &Connection) -> Result<()> {
    db.execute_batch(
        "
      CREATE TABLE IF NOT EXISTS private_note_images(
        document_id TEXT NOT NULL, id TEXT NOT NULL, png BLOB NOT NULL, PRIMARY KEY(document_id,id)
      );
      CREATE TRIGGER IF NOT EXISTS private_images_delete AFTER DELETE ON workspace_documents BEGIN
        DELETE FROM private_note_images WHERE document_id=old.id;
      END;
      CREATE TRIGGER IF NOT EXISTS private_images_redact AFTER INSERT ON privacy_revision BEGIN
        DELETE FROM private_note_images WHERE document_id=new.document_id;
      END;
      CREATE TRIGGER IF NOT EXISTS private_images_reredact AFTER UPDATE ON privacy_revision BEGIN
        DELETE FROM private_note_images WHERE document_id=new.document_id;
      END;
    ",
    )?;
    Ok(())
}
#[derive(Deserialize, Type)]
pub struct PrivateImageChange {
    pub epoch: u32,
    pub id: String,
    pub png: Option<String>,
}
#[derive(Serialize, Type)]
pub struct PrivateImage {
    pub id: String,
    pub png: String,
}
#[derive(Serialize, Type)]
pub struct PrivateImages {
    pub epoch: u32,
    pub images: Vec<PrivateImage>,
}

fn images(store: &Store, id: &str, change: Option<PrivateImageChange>) -> Result<PrivateImages> {
    let mut db = store.conn()?;
    let mode = if change.is_some() {
        TransactionBehavior::Immediate
    } else {
        TransactionBehavior::Deferred
    };
    let tx = db.transaction_with_behavior(mode)?;
    let epoch:u32=tx.query_row("SELECT coalesce(p.revision,0) FROM workspace_documents d
      LEFT JOIN privacy_revision p ON p.document_id=d.id WHERE d.id=?1 AND json_extract(d.body,'$.source')!='dictation'",[id],|r|r.get(0))?;
    if let Some(change) = change {
        ensure!(
            change.epoch == epoch,
            "This note was redacted. Reopen it before attaching images."
        );
        ensure!(
            !change.id.is_empty() && change.id.len() <= 64,
            "Invalid attachment id."
        );
        if let Some(encoded) = change.png {
            const MAX: usize = 2 * 1024 * 1024;
            ensure!(
                encoded.len() <= MAX.div_ceil(3) * 4,
                "Paste a smaller image."
            );
            let bytes = STANDARD.decode(encoded)?;
            ensure!(
                bytes.len() <= MAX
                    && bytes.len() >= 33
                    && bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"),
                "Invalid image."
            );
            for offset in [16, 20] {
                let size = u32::from_be_bytes(bytes[offset..offset + 4].try_into()?);
                ensure!((1..=1600).contains(&size), "Unsupported image size.");
            }
            let (count,size):(usize,usize)=tx.query_row("SELECT count(*),coalesce(sum(length(png)),0) FROM private_note_images WHERE document_id=?1",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
            ensure!(
                count < 6 && size + bytes.len() <= 3 * MAX,
                "A note can hold up to six images and 6 MB. Remove an image first."
            );
            tx.execute(
                "INSERT INTO private_note_images VALUES(?1,?2,?3)",
                params![id, change.id, bytes],
            )?;
        } else {
            tx.execute(
                "DELETE FROM private_note_images WHERE document_id=?1 AND id=?2",
                params![id, change.id],
            )?;
        }
    }
    let images = tx
        .prepare("SELECT id,png FROM private_note_images WHERE document_id=?1 ORDER BY rowid")?
        .query_map([id], |r| {
            Ok(PrivateImage {
                id: r.get(0)?,
                png: STANDARD.encode(r.get::<_, Vec<u8>>(1)?),
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    tx.commit()?;
    Ok(PrivateImages { epoch, images })
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_note_images(
    app: AppHandle,
    id: String,
    change: Option<PrivateImageChange>,
) -> Result<PrivateImages, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = app.state::<Arc<Workspace>>();
        images(&ws.store, &id, change).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::types::{JobOptions, Source};
    #[test]
    fn images_are_private_cannot_return_after_redaction_and_follow_permanent_deletion() -> Result<()>
    {
        let dir = tempfile::tempdir()?;
        let db = Store::new(dir.path())?;
        let doc = Workspace::new_document("Meeting".into(), Source::Meeting, JobOptions::default());
        db.put(&doc)?;
        let id = &doc.id;
        let paste = |epoch| {
            Some(PrivateImageChange{epoch,id:"private-photo".into(),png:Some("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lKkAAAAASUVORK5CYII=".into())})
        };
        assert_eq!(images(&db, id, paste(0))?.images.len(), 1);
        assert!(db.user_notes(id)?.is_empty());
        assert!(!serde_json::to_string(&db.get(id)?)?.contains("iVBOR"));
        db.conn()?
            .execute("INSERT INTO privacy_revision VALUES(?1,1)", [id])?;
        assert!(images(&db, id, None)?.images.is_empty());
        assert!(images(&db, id, paste(0)).is_err());
        images(&db, id, paste(1))?;
        db.conn()?
            .execute("DELETE FROM workspace_documents WHERE id=?1", [id])?;
        assert_eq!(
            db.conn()?
                .query_row("SELECT count(*) FROM private_note_images", [], |r| r
                    .get::<_, usize>(0))?,
            0
        );
        assert!(images(&db, id, paste(1)).is_err());
        Ok(())
    }
}
