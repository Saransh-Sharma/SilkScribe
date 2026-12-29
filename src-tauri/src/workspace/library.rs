//! Library projections stay bounded even when transcripts are long. Search
//! snippets come only from the canonical transcript, never from private text.
use super::{DocumentSummary, Store};
use anyhow::{ensure, Result};
use rusqlite::{params, Connection};

const PAGE_SIZE: usize = 100;

pub(super) fn register_excerpt(conn: &Connection) -> rusqlite::Result<()> {
    use rusqlite::functions::FunctionFlags;
    conn.create_scalar_function(
        "passage_excerpt",
        2,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| Ok(excerpt(&ctx.get::<String>(0)?, &ctx.get::<String>(1)?)),
    )
}

fn excerpt(text: &str, query: &str) -> Option<String> {
    const CAP: usize = 120;
    let folded = text.to_lowercase();
    let needle = query.to_lowercase();
    let at = folded.find(&needle)?;
    let len = text.chars().count();
    if len <= CAP {
        return Some(text.to_owned());
    }
    // An uppercase character can expand to several code points. Convert the
    // match's byte offset in folded text back to an original character index.
    let mut bytes = 0;
    let mut center = 0;
    for c in text.chars() {
        if bytes >= at + needle.len() / 2 {
            break;
        }
        bytes += c.to_lowercase().map(char::len_utf8).sum::<usize>();
        center += 1usize;
    }
    let width = CAP - 2;
    let start = center.saturating_sub(width / 2).min(len - width);
    let mut out = String::new();
    if start > 0 {
        out.push('…');
    }
    out.extend(text.chars().skip(start).take(width));
    if start + width < len {
        out.push('…');
    }
    Some(out)
}

// Filtering includes private note matches in the user's own library. Only
// literal transcript matches yield a navigable segment and visible excerpt.
const SUMMARY: &str = "
    json_patch(json_object(
        'id',id,'attempt_id',coalesce(json_extract(body,'$.attempt_id'),''),
        'revision',coalesce(json_extract(body,'$.revision'),0),
        'private_revision',coalesce((SELECT revision FROM private_blocks WHERE document_id=workspace_documents.id),0),
        'title',json_extract(body,'$.title'),'source',json_extract(body,'$.source'),
        'created_at',coalesce(json_extract(body,'$.meeting_date'),created_at),
        'meeting_date',json_extract(body,'$.meeting_date'),
        'duration',json_extract(body,'$.duration'),'stage',json_extract(body,'$.stage'),
        'progress',json_extract(body,'$.progress'),
        'saved',json(CASE WHEN json_extract(body,'$.saved')=1 THEN 'true' ELSE 'false' END),
        'segment_count',json_array_length(body,'$.segments'),
        'speaker_count',json_array_length(body,'$.speakers'),
        'speaker_preview',json(CASE WHEN ?2='personal' THEN (
            SELECT json_group_array(substr(trim(json_extract(value,'$.name')),1,64))
            FROM json_each(json_extract(workspace_documents.body,'$.speakers'))
            WHERE key < 2 AND length(trim(json_extract(value,'$.name'))) > 0
        ) ELSE '[]' END),
        'notes_available',json(CASE WHEN json_type(body,'$.notes')='object' THEN 'true' ELSE 'false' END),
        'stage_errors',json(coalesce(json_extract(body,'$.stage_errors'),'[]')),
        'folder',json_extract(body,'$.folder'),
        'folders',json((SELECT json_group_array(name) FROM (
            SELECT json_extract(workspace_documents.body,'$.folder') AS name WHERE name IS NOT NULL
            UNION SELECT label FROM personal_labels WHERE document_id=workspace_documents.id AND kind='folder'
            ORDER BY name COLLATE NOCASE, name
        )))
    ),CASE WHEN ?5='' THEN '{}' ELSE coalesce((
        SELECT json_object('match_segment_id',json_extract(s.value,'$.id'),
                           'match_excerpt',passage_excerpt(json_extract(s.value,'$.text'),?5))
        FROM json_each(workspace_documents.body,'$.segments') s
        WHERE unicode_contains(json_extract(s.value,'$.text'),?5) LIMIT 1
    ),'{}') END)";

#[derive(Default)]
struct Page<'a> {
    query: Option<&'a str>,
    filter: Option<&'a str>,
    limit: usize,
    offset: usize,
    personal: bool,
    from: Option<i64>,
    to: Option<i64>,
}

impl Store {
    #[cfg(test)]
    pub fn list(
        &self,
        query: Option<&str>,
        filter: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<super::Document>> {
        self.list_rows(
            "body",
            Page {
                query,
                filter,
                limit,
                offset,
                ..Page::default()
            },
        )
    }

    pub fn summaries(
        &self,
        query: Option<&str>,
        filter: Option<&str>,
        limit: usize,
        offset: usize,
    ) -> Result<Vec<DocumentSummary>> {
        self.list_rows(
            SUMMARY,
            Page {
                query,
                filter,
                limit,
                offset,
                ..Page::default()
            },
        )
    }

    pub(crate) fn library(
        &self,
        query: Option<&str>,
        filter: Option<&str>,
        offset: usize,
        from: Option<i64>,
        to: Option<i64>,
    ) -> Result<Vec<DocumentSummary>> {
        ensure!(
            !matches!((from,to), (Some(a),Some(b)) if b <= a),
            "Choose an end date after the start date."
        );
        self.list_rows(
            SUMMARY,
            Page {
                query,
                filter,
                limit: PAGE_SIZE,
                offset,
                personal: true,
                from,
                to,
            },
        )
    }

    fn list_rows<T: serde::de::DeserializeOwned>(
        &self,
        projection: &str,
        page: Page<'_>,
    ) -> Result<Vec<T>> {
        let query = page.query.unwrap_or("");
        ensure!(!query.contains('\0'), "Invalid search text.");
        let (search, value) = if query.is_empty() {
            ("1", String::new())
        } else if query.chars().count() < 3 {
            // Trigrams cannot find one- and two-character literal strings.
            ("rowid IN (SELECT rowid FROM workspace_search WHERE unicode_contains(title,?1) OR unicode_contains(transcript,?1))",query.into())
        } else {
            (
                "rowid IN (SELECT rowid FROM workspace_search WHERE workspace_search MATCH ?1)",
                format!("\"{}\"", query.replace('"', "\"\"")),
            )
        };
        let filter = page.filter.unwrap_or("");
        // Do not run json_each over off-page transcripts. The page contains
        // row IDs only. Filter before LIMIT, with a stable tie-break by ID.
        let sql = format!("WITH page AS MATERIALIZED (
            SELECT rowid FROM workspace_documents
            WHERE coalesce(json_extract(body,'$.meeting_date'),created_at) >= ?6
              AND coalesce(json_extract(body,'$.meeting_date'),created_at) < ?7
              AND (?8=0 OR ?2='dictation' OR json_extract(body,'$.source') IN ('meeting','file'))
              AND ((?2='trash')=(id IN (SELECT document_id FROM personal_trash)))
              AND (?2 IN ('trash','','all')
                   OR (?2='personal' AND json_extract(body,'$.source') IN ('meeting','file'))
                   OR json_extract(body,'$.source')=?2
                   OR (?2='saved' AND json_extract(body,'$.saved')=1)
                   OR (?2='attention' AND (json_extract(body,'$.stage') IN ('failed','interrupted')
                       OR (json_extract(body,'$.stage')='complete' AND json_array_length(body,'$.stage_errors')>0)))
                   OR (?2='jobs' AND json_extract(body,'$.stage') IN ('queued','preparing','transcribing','diarizing','notes','recording','paused'))
                   OR (substr(?2,1,7)='folder:' AND json_extract(body,'$.folder')=substr(?2,8))
                   OR id IN (SELECT document_id FROM personal_labels WHERE kind=?9 AND label=?10))
              AND ({search} OR id IN (
                  SELECT document_id FROM workspace_user_notes WHERE ?5<>'' AND unicode_contains(body,?5)))
            ORDER BY coalesce(json_extract(body,'$.meeting_date'),created_at) DESC, id DESC
            LIMIT ?3 OFFSET ?4
        ) SELECT {projection} FROM workspace_documents WHERE rowid IN (SELECT rowid FROM page)
          ORDER BY coalesce(json_extract(body,'$.meeting_date'),created_at) DESC, id DESC");
        let (kind, label) = filter.split_once(':').unwrap_or_default();
        let conn = self.conn()?;
        let mut stmt = conn.prepare(&sql)?;
        let mut rows = stmt.query(params![
            value,
            filter,
            page.limit.min(10000),
            page.offset,
            query,
            page.from.unwrap_or(i64::MIN),
            page.to.unwrap_or(i64::MAX),
            page.personal,
            kind,
            label
        ])?;
        let mut items = Vec::new();
        while let Some(row) = rows.next()? {
            items.push(serde_json::from_str(&row.get::<_, String>(0)?)?);
        }
        Ok(items)
    }
}

impl Store {
    /// Move out of an explicit source folder, preserving unrelated memberships.
    /// With no source folder this promotes the destination and keeps all others.
    pub(crate) fn move_to_folder(
        &self,
        ids: &[String],
        folder: &str,
        from_folder: Option<&str>,
    ) -> Result<()> {
        use std::collections::HashSet;
        ensure!(
            (1..=PAGE_SIZE).contains(&ids.len())
                && ids.iter().all(|id| !id.is_empty())
                && ids.iter().collect::<HashSet<_>>().len() == ids.len(),
            "Select between 1 and 100 distinct notes."
        );
        let folder = folder.trim();
        let source = from_folder.map(str::trim);
        for name in std::iter::once(folder).chain(source) {
            ensure!(
                !name.is_empty()
                    && name.chars().count() <= 80
                    && !name.chars().any(char::is_control),
                "Use a folder name of 1–80 characters."
            );
        }
        ensure!(
            source != Some(folder),
            "Choose a different destination folder."
        );

        let selected = serde_json::to_string(ids)?;
        let mut conn = self.conn()?;
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        // One write lock covers scope validation and all three membership
        // changes. No stale selection may produce a partially applied move.
        let eligible: usize = tx.query_row(
            "SELECT count(*) FROM workspace_documents
             WHERE id IN (SELECT value FROM json_each(?1))
               AND json_extract(body,'$.source') IN ('meeting','file')
               AND id NOT IN (SELECT document_id FROM personal_trash)
               AND (?2 IS NULL OR json_extract(body,'$.folder')=?2 OR id IN (
                    SELECT document_id FROM personal_labels WHERE kind='folder' AND label=?2))",
            params![selected, source],
            |row| row.get(0),
        )?;
        ensure!(
            eligible == ids.len(),
            "The selected notes have changed. Refresh and select them again."
        );
        tx.execute(
            "INSERT OR IGNORE INTO personal_labels(document_id,kind,label)
             SELECT id,'folder',json_extract(body,'$.folder') FROM workspace_documents
             WHERE id IN (SELECT value FROM json_each(?1))
               AND json_extract(body,'$.folder') IS NOT NULL
               AND json_extract(body,'$.folder') IS NOT ?2 AND json_extract(body,'$.folder')<>?3",
            params![selected, source, folder],
        )?;
        tx.execute(
            "DELETE FROM personal_labels WHERE kind='folder' AND label IN (?2,?3)
            AND document_id IN (SELECT value FROM json_each(?1))",
            params![selected, source, folder],
        )?;
        tx.execute(
            "UPDATE workspace_documents SET body=json_set(body,'$.folder',?2)
            WHERE id IN (SELECT value FROM json_each(?1))
              AND json_extract(body,'$.folder') IS NOT ?2",
            params![selected, folder],
        )?;
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{store::tests_support::document, types::Source};

    #[test]
    fn only_home_gets_two_bounded_speaker_labels() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let mut doc = document();
        doc.speakers = ["Asha".to_string(), "流".repeat(80), "Third".to_string()]
            .into_iter()
            .enumerate()
            .map(|(i, name)| crate::workspace::types::Speaker {
                id: i.to_string(),
                name,
            })
            .collect();
        store.put(&doc)?;
        let row = store.summaries(None, Some("personal"), 1, 0)?.remove(0);
        assert_eq!(row.speaker_count, 3);
        assert_eq!(
            row.speaker_preview,
            vec!["Asha".to_string(), "流".repeat(64)]
        );
        let other = store.summaries(None, None, 1, 0)?.remove(0);
        assert!(other.speaker_preview.is_empty());
        assert!(!serde_json::to_string(&other)?.contains("Asha"));
        Ok(())
    }

    #[test]
    fn private_revisions_survive_reopen_without_exposing_private_text() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let doc = document();
        store.put(&doc)?;
        let initial = store.summaries(None, None, 1, 0)?.remove(0);
        assert_eq!(initial.private_revision, 0);
        store.save_user_notes(&doc.id, "first canary")?;
        store.save_user_notes(&doc.id, "second canary")?;
        drop(store);
        let updated = Store::new(dir.path())?
            .summaries(None, None, 1, 0)?
            .remove(0);
        assert_eq!(updated.revision, initial.revision);
        assert_eq!(updated.private_revision, 2);
        assert!(!serde_json::to_string(&updated)?.contains("canary"));
        Ok(())
    }

    #[test]
    fn range_is_half_open_and_personal_scope_precedes_pagination() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let doc = document();
        let conn = store.conn()?;
        conn.execute(
            "WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x+1 FROM n WHERE x<103)
            INSERT INTO workspace_documents(id,created_at,body)
            SELECT printf('n%03d',x),100,json_set(?1,'$.id',printf('n%03d',x),
                '$.source',CASE WHEN x=102 THEN 'dictation' ELSE 'file' END,
                '$.meeting_date',CASE WHEN x=103 THEN 200 ELSE 150 END) FROM n",
            [serde_json::to_string(&doc)?],
        )?;
        conn.execute("INSERT INTO personal_trash VALUES('n101',0)", [])?;
        let first = store.library(None, None, 0, Some(150), Some(200))?;
        assert_eq!(first.len(), 100);
        assert_eq!(first[0].id, "n100");
        assert_eq!(first[99].id, "n001");
        assert_eq!(first[0].created_at, 150);
        assert_eq!(first[0].meeting_date, Some(150));
        assert!(first[0].match_segment_id.is_none());
        assert!(first[0].folders.is_empty());
        let next = store.library(None, Some("all"), 100, Some(150), Some(200))?;
        assert_eq!(next.len(), 1);
        assert_eq!(next[0].id, "n000");
        assert!(store.library(None, None, 0, None, Some(150))?.is_empty());
        assert_eq!(store.library(None, None, 0, Some(200), None)?[0].id, "n103");
        assert_eq!(
            store.library(None, Some("trash"), 0, None, None)?[0].id,
            "n101"
        );
        // Activity still has its original unrestricted projection. A personal
        // Library page can only show dictations with an explicit opt-in.
        assert_eq!(store.summaries(None, Some("all"), 200, 0)?.len(), 103);
        let explicit = store.library(Some("Friday"), Some("dictation"), 0, Some(150), Some(200))?;
        assert_eq!(explicit.len(), 1);
        assert_eq!(explicit[0].id, "n102");
        assert!(store
            .library(None, Some("dictation"), 0, Some(200), None)?
            .is_empty());
        assert!(store
            .move_to_folder(std::slice::from_ref(&explicit[0].id), "Work", None)
            .is_err());
        assert!(store.library(None, None, 0, Some(200), Some(200)).is_err());
        Ok(())
    }

    #[test]
    fn exact_matching_segment_survives_date_and_folder_filters_without_leaking_private_text(
    ) -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        let mut doc = document();
        doc.source = Source::File;
        doc.folder = Some("Work:Review".into());
        doc.meeting_date = Some(400);
        let mut segment = doc.segments[0].clone();
        segment.id = "hit-2".into();
        segment.text = format!("{}ÜBER invoice 91{}", "🍎".repeat(200), "ô".repeat(200));
        doc.segments.push(segment);
        store.put(&doc)?;
        store.save_user_notes(&doc.id, "personal-only remark")?;
        let find = |term: &str| {
            store.library(
                Some(term),
                Some("folder:Work:Review"),
                0,
                Some(400),
                Some(401),
            )
        };
        let hits = find("über invoice")?;
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].match_segment_id.as_deref(), Some("hit-2"));
        let snippet = hits[0].match_excerpt.as_ref().unwrap();
        assert!(snippet.contains("ÜBER invoice"));
        assert_eq!(snippet.chars().count(), 120);
        assert_eq!(find("91")?[0].match_segment_id.as_deref(), Some("hit-2"));
        for term in ["personal-only", "Design review"] {
            let matches = find(term)?;
            assert_eq!(matches.len(), 1);
            assert!(matches[0].match_segment_id.is_none() && matches[0].match_excerpt.is_none());
        }
        let mut stale = doc.clone();
        stale.meeting_date = None;
        stale.folder = None;
        store.put_processed(&stale)?;
        assert_eq!(store.get(&doc.id)?.created_at, 100);
        assert_eq!(store.meetings_since(400, 10)?, [doc.id.clone()]);
        assert_eq!(
            store.search_meetings("invoice", 1, false)?[0].created_at,
            400
        );
        store.update(&doc.id, |d| d.segments[1].text = "replaced".into())?;
        assert!(find("invoice")?.is_empty());
        Ok(())
    }

    #[test]
    fn stale_or_unauthorized_selection_cannot_partially_move_a_note() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let store = Store::new(dir.path())?;
        for (id, source) in [
            ("good", Source::File),
            ("removed", Source::Meeting),
            ("voice", Source::Dictation),
            ("elsewhere", Source::Meeting),
        ] {
            let mut doc = document();
            doc.source = source;
            doc.id = id.into();
            doc.folder = (id != "elsewhere").then(|| "Start".into());
            store.put(&doc)?;
        }
        store
            .conn()?
            .execute("INSERT INTO personal_trash VALUES('removed',0)", [])?;
        for id in ["removed", "voice", "elsewhere", "missing", "good"] {
            assert!(store
                .move_to_folder(&["good".into(), id.into()], "Destination", Some("Start"))
                .is_err());
        }
        assert!(store
            .move_to_folder(&["good".into()], "Start", Some("Start"))
            .is_err());
        assert!(store.move_to_folder(&["good".into()], " ", None).is_err());
        assert!(store.move_to_folder(&[], "Destination", None).is_err());
        // Even after successful validation, a failure while promoting the
        // destination must roll back every newly added secondary membership.
        store.conn()?.execute_batch(
            "CREATE TRIGGER simulate_write_failure BEFORE UPDATE ON workspace_documents
            WHEN old.id='elsewhere' BEGIN SELECT raise(ABORT,'write failed'); END",
        )?;
        assert!(store
            .move_to_folder(&["good".into(), "elsewhere".into()], "Destination", None)
            .is_err());
        let secondary_count: i64 = store.conn()?.query_row(
            "SELECT count(*) FROM personal_labels WHERE kind='folder'",
            [],
            |r| r.get(0),
        )?;
        assert_eq!(secondary_count, 0);
        assert_eq!(store.get("good")?.folder.as_deref(), Some("Start"));
        assert_eq!(store.folders()?, ["Start"]);
        Ok(())
    }
}
