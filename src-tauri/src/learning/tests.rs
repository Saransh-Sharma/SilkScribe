use super::*;
use DictionaryAction::*;

const KEY: Key = [7; 32];
const FIRST: &str = "dictation-7";
const SECOND: &str = "meeting-2";

fn fixture() -> Result<(tempfile::TempDir, Store, Connection)> {
    let tmp = tempfile::tempdir()?;
    let store = Store::new(tmp.path())?;
    let db = store.conn()?;
    db.execute_batch(
        "CREATE TABLE transcription_history(id INTEGER PRIMARY KEY, file_name TEXT);
        INSERT INTO transcription_history VALUES(7,'silkscribe-fixture.wav');",
    )?;
    let _ = open(&store, &["OpenFGA".into()])?;
    db.execute(
        "UPDATE dictionary_state SET enabled=1, external=1,key_tag=?1",
        [key_tag(&KEY)],
    )?;
    for id in [FIRST, SECOND] {
        let mut doc = crate::workspace::store::tests_support::document();
        doc.id = id.into();
        doc.revision = 1;
        if id == FIRST {
            doc.history_id = Some(7);
            doc.source = crate::workspace::types::Source::Dictation;
        }
        doc.segments[0].original_text = "Open Silk Scribe".into();
        doc.segments[0].text = "Open SilkScribe".into();
        store.put(&doc)?;
    }
    Ok((tmp, store, db))
}

fn vote(db: &Connection, id: &str, external: bool) -> Result<bool> {
    observe(
        db,
        &KEY,
        Observation {
            id,
            segment: "s0",
            revision: 1,
            epoch: 0,
            external,
            before: "Open Silk Scribe",
            after: "Open SilkScribe",
        },
    )
}

fn proposal(db: &Connection) -> Result<String> {
    assert!(vote(db, FIRST, true)?);
    assert!(vote(db, SECOND, false)?);
    let v = read(db)?;
    assert_eq!(v.suggestions.len(), 1);
    assert_eq!(v.suggestions[0].count, 2);
    assert_eq!(v.words, ["OpenFGA"]);
    assert!(active(db)?.aliases.is_empty());
    Ok(v.suggestions[0].id.clone())
}

fn act(db: &Connection, action: DictionaryAction) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    apply(&tx, Some(read(&tx)?.revision), &action, &[])?;
    tx.commit()?;
    Ok(())
}

#[test]
fn same_take_and_library_passage_are_one_vote_without_plaintext() -> Result<()> {
    let (_tmp, _, db) = fixture()?;
    assert!(!matches_key(&db, &[42; 32])?);
    assert!(vote(&db, FIRST, true)?);
    assert!(!vote(&db, FIRST, false)?);
    assert!(read(&db)?.suggestions.is_empty());
    assert_eq!(
        db.query_row(
            "SELECT length(pair) FROM dictionary_observations",
            [],
            |r| r.get::<_, u32>(0)
        )?,
        32
    );
    assert_eq!(
        db.query_row("SELECT count(*) FROM dictionary_suggestions", [], |r| r
            .get::<_, u32>(0))?,
        0
    );
    assert_eq!(
        passage(&db, FIRST, "s0", 1)?.as_deref(),
        Some("Open SilkScribe")
    );
    assert_eq!(passage(&db, FIRST, "s0", 0)?, None);
    let proof = ticket(&KEY, FIRST, "s0", 0, 1, "Open SilkScribe").proof;
    assert_ne!(
        proof,
        ticket(&KEY, FIRST, "s0", 0, 1, "Open Silk Scribe").proof
    );
    assert_ne!(
        proof,
        ticket(&KEY, SECOND, "s0", 0, 1, "Open SilkScribe").proof
    );
    Ok(())
}

#[test]
fn stale_edit_rejected_atomic_approval_and_retry_survive_reopen() -> Result<()> {
    let (_tmp, store, db) = fixture()?;
    let id = proposal(&db)?;
    let old = Some(read(&db)?.revision);
    let approve = Approve { id: id.clone() };
    act(
        &db,
        Edit {
            id,
            spelling: "SilkSCRIBE".into(),
        },
    )?;
    assert!(apply(&db, old, &approve, &[]).is_err());
    assert!(apply(
        &db,
        Some(read(&db)?.revision),
        &approve,
        &[word_key("Silk Scribe")]
    )
    .is_err());
    assert_eq!(words(&db)?, ["OpenFGA"]);
    let rev = Some(read(&db)?.revision);
    apply(&db, rev, &approve, &[])?;
    let state = open(&store, &["StaleSnapshot".into()])?;
    let another = store.conn()?;
    apply(&another, rev, &approve, &[])?;
    assert_eq!(
        state.active.read().unwrap().words,
        ["OpenFGA", "SilkSCRIBE"]
    );
    assert_eq!(
        active(&db)?.aliases,
        vec![("Silk Scribe".into(), "SilkSCRIBE".into())]
    );
    assert!(!read(&db)?.pending);
    assert!(act(
        &db,
        SaveWord {
            previous: Some("SilkSCRIBE".into()),
            word: "OpenFGA".into()
        }
    )
    .is_err());
    assert_eq!(words(&db)?, ["OpenFGA", "SilkSCRIBE"]);
    act(
        &db,
        RemoveWord {
            word: "SilkSCRIBE".into(),
        },
    )?;
    assert_eq!(words(&db)?, ["OpenFGA"]);
    assert!(active(&db)?.aliases.is_empty());
    assert_eq!(
        passage(&db, FIRST, "s0", 1)?.as_deref(),
        Some("Open SilkScribe")
    );
    Ok(())
}

#[test]
fn suppression_clear_and_disable_reject_in_flight_evidence() -> Result<()> {
    let (_tmp, _, db) = fixture()?;
    let id = proposal(&db)?;
    act(&db, Dismiss { id })?;
    assert!(!vote(&db, FIRST, true)?);
    assert!(read(&db)?.dismissed);
    act(&db, ResetDismissals)?;
    assert!(!read(&db)?.dismissed);
    let _ = proposal(&db)?;
    act(&db, ClearPending)?;
    assert!(!vote(&db, FIRST, true)?);
    assert!(!read(&db)?.pending);
    act(&db, Enable { enabled: false })?;
    assert_eq!(consent(&db, false)?, None);
    assert_eq!(consent(&db, true)?, None);
    assert_eq!(words(&db)?, ["OpenFGA"]);
    Ok(())
}

#[test]
fn unrelated_title_survives_but_undo_retires_suggestion() -> Result<()> {
    let (_tmp, store, db) = fixture()?;
    let id = proposal(&db)?;
    let mut doc = store.get(SECOND)?;
    doc.revision += 1;
    doc.title = "A new title".into();
    store.put(&doc)?;
    retire(&db)?;
    assert_eq!(read(&db)?.suggestions.len(), 1);
    doc.revision += 1;
    doc.segments[0].text = doc.segments[0].original_text.clone();
    store.put(&doc)?;
    assert!(read(&db)?.suggestions.is_empty());
    assert!(act(&db, Approve { id }).is_err());
    Ok(())
}

#[test]
fn source_loss_withdraws_review_before_approval() -> Result<()> {
    for sql in [
        "DELETE FROM transcription_history WHERE id=7",
        "DELETE FROM workspace_documents WHERE id='meeting-2'",
        "INSERT INTO personal_trash VALUES('meeting-2',0)",
        "INSERT INTO privacy_revision VALUES('meeting-2',2)",
        "UPDATE dictionary_observations SET expires=0 WHERE document_id='meeting-2'",
        "UPDATE workspace_documents SET body=json_set(body,'$.review_sources',json_array('s0')) WHERE id='meeting-2'",
    ] {
        let (_tmp,_,db)=fixture()?;
        let id=proposal(&db)?;
        db.execute_batch(sql)?;
        retire(&db)?;
        assert!(read(&db)?.suggestions.is_empty(),"{sql}");
        assert!(act(&db,Approve{id}).is_err());
        assert_eq!(words(&db)?,["OpenFGA"]);
    }
    Ok(())
}

#[test]
fn external_edit_then_saved_library_correction_counts_one_take() -> Result<()> {
    let (_tmp, store, db) = fixture()?;
    let mut doc = store.get(FIRST)?;
    doc.segments[0].text = doc.segments[0].original_text.clone();
    doc.revision = 0;
    store.put(&doc)?;
    let edit = Observation {
        id: FIRST,
        segment: "s0",
        revision: 0,
        epoch: 0,
        external: true,
        before: "Open Silk Scribe",
        after: "Open SilkScribe",
    };
    assert!(observe(&db, &KEY, edit)?);
    doc.segments[0].text = "Open SilkScribe".into();
    doc.revision = 1;
    store.put(&doc)?;
    assert!(vote(&db, FIRST, false)?);
    assert!(!vote(&db, FIRST, true)?);
    assert!(read(&db)?.suggestions.is_empty());
    assert!(vote(&db, SECOND, false)?);
    let view = read(&db)?;
    assert_eq!(view.suggestions[0].count, 2);
    db.execute("DELETE FROM transcription_history WHERE id=7", [])?;
    assert!(read(&db)?.suggestions.is_empty());
    assert!(passage(&db, FIRST, "s0", 1)?.is_none());
    Ok(())
}

#[test]
fn disabling_clears_votes_and_keeps_approved_words_and_aliases() -> Result<()> {
    let (_tmp, _, db) = fixture()?;
    let id = proposal(&db)?;
    act(&db, Approve { id })?;
    assert!(observe(
        &db,
        &KEY,
        Observation {
            id: SECOND,
            segment: "s0",
            revision: 1,
            epoch: 0,
            external: false,
            before: "Send to May",
            after: "Send to Mae"
        }
    )?);
    assert!(read(&db)?.pending);
    act(&db, Enable { enabled: false })?;
    assert!(!vote(&db, FIRST, true)?);
    let view = read(&db)?;
    assert!(!view.enabled && !view.external && !view.pending);
    assert_eq!(view.words, ["OpenFGA", "SilkScribe"]);
    assert_eq!(
        view.aliases,
        vec![("Silk Scribe".into(), "SilkScribe".into())]
    );
    Ok(())
}

#[test]
fn profile_key_is_private_durable_and_never_created_by_a_read() -> Result<()> {
    let (tmp, store, _) = fixture()?;
    assert!(local_key(&store, false).is_none());
    let key = local_key(&store, true).unwrap();
    let path = tmp.path().join(".spelling-key-v2");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(path.metadata()?.permissions().mode() & 0o077, 0);
    }
    assert_eq!(local_key(&Store::new(tmp.path())?, false), Some(key));
    let (_other, second, _) = fixture()?;
    assert_ne!(local_key(&second, true), Some(key));
    std::fs::write(&path, b"incomplete")?;
    assert!(local_key(&store, true).is_none());
    assert_eq!(std::fs::read(path)?, b"incomplete");
    Ok(())
}

#[test]
fn legacy_suggestions_stay_pending_without_accessing_the_old_key() -> Result<()> {
    let (_tmp, store, db) = fixture()?;
    let id = proposal(&db)?;
    db.execute("UPDATE dictionary_state SET key_tag=zeroblob(32)", [])?;
    open(&store, &[])?;
    let key = local_key(&store, false).unwrap();
    assert!(matches_key(&db, &key)?);
    let view = read(&db)?;
    assert_eq!(view.suggestions.len(), 1);
    assert_eq!(view.words, ["OpenFGA"]);
    act(&db, Approve { id })?;
    open(&store, &[])?;
    assert_eq!(read(&db)?.words, ["OpenFGA", "SilkScribe"]);
    assert_eq!(local_key(&store, false), Some(key));
    Ok(())
}
