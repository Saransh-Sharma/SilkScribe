//! Local spelling review. One take and its Library copy share a passage.
//! Nothing below calls the recognizer or changes text in existing documents.
mod external;
mod spelling;
#[cfg(test)]
mod tests;
pub(crate) use external::{
    after_paste, before_paste, cancel_external, focused_field, still_focused, FieldIdentity,
};

use crate::{
    dictionary::{validate_word, word_key},
    settings::get_settings,
    workspace::{store::Store, types::Document, Workspace},
};
use anyhow::{anyhow, ensure, Result};
use hmac::{Hmac, Mac};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use specta::Type;
use std::{
    collections::HashSet,
    sync::{Arc, Mutex, RwLock},
};
use tauri::{AppHandle, Emitter, Manager};

const STALE: &str = "The dictionary changed. Check the latest entries and try again.";
const LOCKED: &str =
    "Can’t read the local spelling data. Check that SilkScribe can save files on this Mac.";
const UNAVAILABLE: &str = "Couldn’t open the dictionary. Try again.";
type Key = [u8; 32];

// Keep the first correction out of the database in plaintext. This key is
// private to the local profile, separate from database snapshots and exports.
// A user with access to both files can still test candidate spellings.
fn local_key(store: &Store, create: bool) -> Option<Key> {
    use std::io::{Read, Write};
    let dir = store.media.parent()?;
    let path = dir.join(".spelling-key-v2");
    if create && !path.try_exists().ok()? {
        let mut key = [0u8; 32];
        getrandom::fill(&mut key).ok()?;
        let mut file = tempfile::NamedTempFile::new_in(dir).ok()?;
        file.write_all(&key).ok()?;
        file.as_file().sync_all().ok()?;
        match file.persist_noclobber(&path) {
            Ok(_) => return Some(key),
            Err(e) if e.error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(_) => return None,
        }
    }
    let metadata = path.symlink_metadata().ok()?;
    if !metadata.is_file() || metadata.len() != 32 {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if metadata.permissions().mode() & 0o077 != 0 {
            return None;
        }
    }
    let mut key = [0u8; 32];
    std::fs::File::open(path).ok()?.read_exact(&mut key).ok()?;
    Some(key)
}

fn secret(app: &AppHandle, create: bool) -> Option<Key> {
    local_key(&app.try_state::<Arc<Workspace>>()?.store, create)
}

fn fingerprint(key: &Key, values: &[&str]) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("fixed-size key");
    for value in values {
        mac.update(&(value.len() as u64).to_be_bytes());
        mac.update(value.as_bytes());
    }
    mac.finalize().into_bytes().to_vec()
}

struct Learning {
    // Serializes publication after commit without holding the ASR lock.
    writer: Mutex<()>,
    active: RwLock<Active>,
    external: std::sync::atomic::AtomicBool,
}

fn words(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT display FROM dictionary_words ORDER BY rowid")?;
    let result = stmt
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(result)
}

struct Active {
    words: Vec<String>,
    aliases: Vec<(String, String)>,
}

fn active(db: &Connection) -> Result<Active> {
    let mut stmt =
        db.prepare("SELECT alias, display FROM dictionary_words WHERE alias IS NOT NULL")?;
    let aliases = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(Active {
        words: words(db)?,
        aliases,
    })
}

fn open(store: &Store, legacy: &[String]) -> Result<Learning> {
    let mut db = store.conn()?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute_batch(include_str!("schema.sql"))?;
    if tx.execute("INSERT OR IGNORE INTO dictionary_state(id) VALUES(1)", [])? == 1 {
        let mut insert =
            tx.prepare("INSERT OR IGNORE INTO dictionary_words(lookup, display) VALUES(?1, ?2)")?;
        for word in legacy {
            if let Ok(value) = validate_word(word) {
                insert.execute(params![word_key(&value), value])?;
            }
        }
    }
    // v1 used an unprefixed tag. Never access its Keychain item. Keep
    // approved words and reviewable suggestions, but single observations
    // and dismissals cannot be matched under a new key.
    if tx.query_row(
        "SELECT enabled AND length(key_tag)=32 FROM dictionary_state",
        [],
        |row| row.get::<_, Option<bool>>(0),
    )? == Some(true)
    {
        if let Some(key) = local_key(store, true) {
            install_key(&tx, &key)?;
            tx.execute(
                "UPDATE dictionary_state SET revision=revision+1, epoch=epoch+1",
                [],
            )?;
        }
    }
    retire(&tx)?;
    let active = active(&tx)?;
    let external = tx.query_row(
        "SELECT enabled AND external FROM dictionary_state",
        [],
        |r| r.get(0),
    )?;
    tx.commit()?;
    Ok(Learning {
        writer: Mutex::new(()),
        active: RwLock::new(active),
        external: std::sync::atomic::AtomicBool::new(external),
    })
}

pub(crate) fn initialize(app: &AppHandle, store: &Store) {
    match open(store, &get_settings(app).custom_words) {
        Ok(state) => {
            app.manage(state);
        }
        Err(_) => {
            log::warn!("Dictionary storage is unavailable. Existing spellings remain readable.")
        }
    }
}

/// One read lock for both collections. A take can never pair an old alias
/// with a word from a later version of the dictionary.
pub(crate) fn active_dictionary(
    app: &AppHandle,
    legacy: &[String],
) -> (Vec<String>, Vec<(String, String)>) {
    app.try_state::<Learning>()
        .and_then(|state| {
            state
                .active
                .read()
                .ok()
                .map(|v| (v.words.clone(), v.aliases.clone()))
        })
        .unwrap_or_else(|| (legacy.to_vec(), Vec::new()))
}

pub(crate) fn replace_words(
    app: &AppHandle,
    expected: &[String],
    updated: &[String],
) -> Result<(), String> {
    let result = (|| -> Result<()> {
        let state = app
            .try_state::<Learning>()
            .ok_or_else(|| anyhow!(UNAVAILABLE))?;
        let _guard = state.writer.lock().map_err(|_| anyhow!(UNAVAILABLE))?;
        let mut db = app.state::<Arc<Workspace>>().store.conn()?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        ensure!(words(&tx)? == expected, STALE);
        let retained: HashSet<_> = updated.iter().collect();
        let previous: HashSet<_> = expected.iter().collect();
        for word in expected.iter().filter(|s| !retained.contains(s)) {
            tx.execute(
                "DELETE FROM dictionary_words WHERE lookup=?1",
                [word_key(word)],
            )?;
        }
        for word in updated.iter().filter(|s| !previous.contains(s)) {
            add_word(&tx, word, None)?;
        }
        tx.execute("UPDATE dictionary_state SET revision=revision+1", [])?;
        let current = active(&tx)?;
        tx.commit()?;
        *state.active.write().map_err(|_| anyhow!(UNAVAILABLE))? = current;
        Ok(())
    })();
    result.map_err(safe_error)?;
    let _ = app.emit("dictionary-changed", ());
    Ok(())
}

fn safe_error(err: anyhow::Error) -> String {
    if err.downcast_ref::<rusqlite::Error>().is_some() {
        UNAVAILABLE.into()
    } else {
        err.to_string()
    }
}

/// Piggyback on idle privacy maintenance, including when Settings stays closed.
pub(crate) fn expire(app: &AppHandle, store: &Store) -> Result<()> {
    if app.try_state::<Learning>().is_some()
        && store.conn()?.execute(
            "DELETE FROM dictionary_observations WHERE expires<=unixepoch()",
            [],
        )? > 0
    {
        let _ = app.emit("dictionary-changed", ());
    }
    Ok(())
}

fn key_tag(key: &Key) -> Vec<u8> {
    let mut tag = vec![2];
    tag.extend(fingerprint(key, &["dictionary", "installation"]));
    tag
}

fn install_key(db: &Connection, key: &Key) -> Result<()> {
    if !matches_key(db, key)? {
        db.execute("DELETE FROM dictionary_observations WHERE pair NOT IN (SELECT pair FROM dictionary_suggestions)", [])?;
        db.execute("DELETE FROM dictionary_dismissals", [])?;
        db.execute("UPDATE dictionary_state SET key_tag=?1", [key_tag(key)])?;
    }
    Ok(())
}

fn matches_key(db: &Connection, key: &Key) -> Result<bool> {
    Ok(db.query_row(
        "SELECT key_tag IS ?1 FROM dictionary_state",
        [key_tag(key)],
        |r| r.get(0),
    )?)
}

fn retire(db: &Connection) -> Result<()> {
    db.execute("DELETE FROM dictionary_observations WHERE expires<=unixepoch()
        OR NOT EXISTS (SELECT 1 FROM workspace_documents w WHERE w.id=dictionary_observations.document_id
          AND json_extract(w.body,'$.revision')=dictionary_observations.revision
          AND json_extract(w.body,'$.stage')='complete'
          AND NOT EXISTS(SELECT 1 FROM json_each(w.body,'$.review_sources') WHERE value=dictionary_observations.segment_id)
          AND EXISTS(SELECT 1 FROM json_each(w.body,'$.segments') s
            WHERE json_extract(s.value,'$.id')=dictionary_observations.segment_id
              AND json_extract(s.value,'$.original_text') != '[Redacted]')
          AND (w.history_id IS NULL OR EXISTS(SELECT 1 FROM transcription_history h WHERE h.id=w.history_id))
          AND NOT EXISTS (SELECT 1 FROM personal_trash t WHERE t.document_id=w.id)
          AND NOT EXISTS (SELECT 1 FROM privacy_cleanup p WHERE p.document_id=w.id))", [])?;
    db.execute("DELETE FROM dictionary_suggestions WHERE
        (SELECT count(*) FROM dictionary_observations o WHERE o.pair=dictionary_suggestions.pair)<2", [])?;
    Ok(())
}

#[derive(Serialize, Type)]
pub struct SpellingSuggestion {
    id: String,
    heard: String,
    spelling: String,
    count: u32,
}

#[derive(Serialize, Type)]
pub struct DictionaryReview {
    revision: u32,
    enabled: bool,
    external: bool,
    external_supported: bool,
    pending: bool,
    dismissed: bool,
    locked: bool,
    aliases: Vec<(String, String)>,
    suggestions: Vec<SpellingSuggestion>,
    words: Vec<String>,
}

#[derive(Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DictionaryAction {
    Read,
    Enable {
        enabled: bool,
    },
    External {
        enabled: bool,
    },
    ClearPending,
    ResetDismissals,
    Edit {
        id: String,
        spelling: String,
    },
    Approve {
        id: String,
    },
    Dismiss {
        id: String,
    },
    SaveWord {
        previous: Option<String>,
        word: String,
    },
    RemoveWord {
        word: String,
    },
}

fn read(db: &Connection) -> Result<DictionaryReview> {
    let (revision, enabled, external, pending, dismissed) = db.query_row(
        "SELECT revision, enabled, external, EXISTS(SELECT 1 FROM dictionary_observations),
        EXISTS(SELECT 1 FROM dictionary_dismissals) FROM dictionary_state",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )?;
    let mut stmt = db.prepare("SELECT s.id, s.heard, s.spelling, count(*) FROM dictionary_suggestions s
        JOIN dictionary_observations o ON o.pair=s.pair GROUP BY s.id HAVING count(*)>=2 ORDER BY s.rowid DESC")?;
    let suggestions = stmt
        .query_map([], |r| {
            Ok(SpellingSuggestion {
                id: r.get(0)?,
                heard: r.get(1)?,
                spelling: r.get(2)?,
                count: r.get(3)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let saved = active(db)?;
    Ok(DictionaryReview {
        revision,
        enabled,
        external,
        pending,
        dismissed,
        suggestions,
        external_supported: cfg!(all(target_os = "macos", not(feature = "mac-app-store"))),
        words: saved.words,
        aliases: saved.aliases,
        locked: false,
    })
}

fn validate_new(db: &Connection, word: &str) -> Result<String> {
    let display = validate_word(word).map_err(anyhow::Error::msg)?;
    ensure!(
        !db.query_row(
            "SELECT EXISTS(SELECT 1 FROM dictionary_words WHERE lookup=?1 OR alias_key=?1)",
            [word_key(&display)],
            |r| r.get::<_, bool>(0)
        )?,
        "This spelling is already in Saved words."
    );
    Ok(display)
}

fn add_word(db: &Connection, word: &str, approval: Option<&str>) -> Result<()> {
    let display = validate_new(db, word)?;
    db.execute(
        "INSERT INTO dictionary_words(lookup, display, approval_id) VALUES(?1, ?2, ?3)",
        params![word_key(&display), display, approval],
    )?;
    Ok(())
}

fn apply(
    db: &Connection,
    expected: Option<u32>,
    action: &DictionaryAction,
    conflicts: &[String],
) -> Result<()> {
    use DictionaryAction::*;
    if matches!(action, Read) {
        return Ok(());
    }
    if let Approve { id } = action {
        if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM dictionary_words WHERE approval_id=?1)",
            [id],
            |r| r.get::<_, bool>(0),
        )? {
            return Ok(());
        }
    }
    let (revision, enabled) =
        db.query_row("SELECT revision, enabled FROM dictionary_state", [], |r| {
            Ok((r.get::<_, u32>(0)?, r.get::<_, bool>(1)?))
        })?;
    ensure!(Some(revision) == expected, STALE);
    match action {
        Read => unreachable!(),
        Enable { enabled } => {
            db.execute(
                "UPDATE dictionary_state SET enabled=?1, external=0, epoch=epoch+1",
                [enabled],
            )?;
            if !enabled {
                db.execute("DELETE FROM dictionary_observations", [])?;
            }
        }
        External { enabled: allow } => {
            ensure!(
                enabled && cfg!(all(target_os = "macos", not(feature = "mac-app-store"))),
                STALE
            );
            db.execute(
                "UPDATE dictionary_state SET external=?1, epoch=epoch+1",
                [allow],
            )?;
            if !allow {
                db.execute("DELETE FROM dictionary_observations WHERE external", [])?;
            }
        }
        ClearPending => {
            db.execute("DELETE FROM dictionary_observations", [])?;
            db.execute("UPDATE dictionary_state SET epoch=epoch+1", [])?;
        }
        ResetDismissals => {
            db.execute("DELETE FROM dictionary_dismissals", [])?;
        }
        Edit { id, .. } | Approve { id } | Dismiss { id } => {
            ensure!(enabled, STALE);
            let (pair,heard,spelling): (Vec<u8>,String,String) = db.query_row(
                "SELECT pair,heard,spelling FROM dictionary_suggestions WHERE id=?1
                 AND (SELECT count(*) FROM dictionary_observations o WHERE o.pair=dictionary_suggestions.pair)>=2",
                [id],|r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?.ok_or_else(|| anyhow!(STALE))?;
            if matches!(action, Dismiss { .. }) {
                db.execute(
                    "INSERT OR IGNORE INTO dictionary_dismissals VALUES(?1)",
                    [&pair],
                )?;
            } else {
                let requested = if let Edit { spelling, .. } = action {
                    spelling
                } else {
                    &spelling
                };
                let value = validate_new(db, requested)?;
                ensure!(
                    !conflicts.contains(&word_key(&heard))
                        && !conflicts.contains(&word_key(&value)),
                    "This term has a replacement or snippet. Review that rule first."
                );
                if matches!(action, Edit { .. }) {
                    db.execute(
                        "UPDATE dictionary_suggestions SET spelling=?2 WHERE id=?1",
                        params![id, value],
                    )?;
                    db.execute("UPDATE dictionary_state SET revision=revision+1", [])?;
                    return Ok(());
                }

                let lookup = word_key(&heard);
                ensure!(!db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM dictionary_words WHERE alias_key=?1 OR lookup=?1)",
                    [&lookup],|r| r.get::<_,bool>(0))?,
                    "That spelling is already linked to a saved word.");
                add_word(db, &value, Some(id))?;
                db.execute(
                    "UPDATE dictionary_words SET alias=?1, alias_key=?2 WHERE approval_id=?3",
                    params![heard, lookup, id],
                )?;
            }
            db.execute("DELETE FROM dictionary_observations WHERE pair=?1", [&pair])?;
            return Ok(());
        }
        SaveWord { previous, word } => {
            if let Some(old) = previous {
                ensure!(
                    db.execute("DELETE FROM dictionary_words WHERE display=?1", [old])? == 1,
                    STALE
                );
            }
            add_word(db, word, None)?;
        }
        RemoveWord { word } => {
            ensure!(
                db.execute("DELETE FROM dictionary_words WHERE display=?1", [word])? == 1,
                STALE
            );
        }
    }
    db.execute("UPDATE dictionary_state SET revision=revision+1", [])?;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn dictionary_review(
    app: AppHandle,
    expected: Option<u32>,
    action: DictionaryAction,
) -> Result<DictionaryReview, String> {
    tauri::async_runtime::spawn_blocking(move || review(&app, expected, action).map_err(safe_error))
        .await
        .map_err(|_| UNAVAILABLE.to_owned())?
}

fn review(
    app: &AppHandle,
    expected: Option<u32>,
    action: DictionaryAction,
) -> Result<DictionaryReview> {
    use DictionaryAction::*;
    let state = app
        .try_state::<Learning>()
        .ok_or_else(|| anyhow!(UNAVAILABLE))?;
    let _guard = state.writer.lock().map_err(|_| anyhow!(UNAVAILABLE))?;
    let mut db = app.state::<Arc<Workspace>>().store.conn()?;
    // Only opt-in can create the profile key during normal operation.
    let provision = matches!(action, Enable { enabled: true });
    let key = if provision || consent(&db, false)?.is_some() {
        secret(app, provision)
    } else {
        None
    };
    let conflicts = if matches!(action, Approve { .. } | Edit { .. }) {
        let settings = get_settings(app);
        settings
            .replacements
            .iter()
            .map(|r| word_key(&r.from))
            .chain(settings.snippets.iter().map(|s| word_key(&s.trigger)))
            .collect::<Vec<_>>()
    } else {
        vec![]
    };
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    retire(&tx)?;
    let unlocked = key
        .as_ref()
        .map(|k| matches_key(&tx, k))
        .transpose()?
        .unwrap_or(false);
    if matches!(
        action,
        Approve { .. } | Edit { .. } | External { enabled: true }
    ) {
        ensure!(unlocked, LOCKED);
    }
    if provision {
        let key = key.as_ref().ok_or_else(|| anyhow!(LOCKED))?;
        ensure!(consent(&tx, false)?.is_none(), STALE);
        install_key(&tx, key)?;
    }
    apply(&tx, expected, &action, &conflicts)?;
    let mut view = read(&tx)?;
    view.locked = view.enabled && !unlocked && !provision;
    if view.locked {
        view.suggestions.clear();
    }
    let publication = matches!(action, SaveWord { .. } | RemoveWord { .. } | Approve { .. })
        .then(|| active(&tx))
        .transpose()?;
    tx.commit()?;
    state.external.store(
        view.enabled && view.external && !view.locked,
        std::sync::atomic::Ordering::Release,
    );
    if view.locked || matches!(action, Enable { .. } | External { .. } | ClearPending) {
        cancel_external();
    }
    if let Some(current) = publication {
        *state.active.write().map_err(|_| anyhow!(UNAVAILABLE))? = current;
    }
    if !matches!(action, Read) {
        let _ = app.emit("dictionary-changed", ());
    }
    Ok(view)
}

#[derive(Serialize, Deserialize, Type)]
pub struct PassageTicket {
    epoch: u32,
    revision: u32,
    proof: Vec<u8>,
}

fn passage(db: &Connection, id: &str, segment: &str, revision: u32) -> Result<Option<String>> {
    let Some(body) = db.query_row(
        "SELECT body FROM workspace_documents w WHERE w.id=?1
          AND json_extract(body,'$.revision')=?2 AND json_extract(body,'$.stage')='complete'
          AND (history_id IS NULL OR EXISTS(SELECT 1 FROM transcription_history h WHERE h.id=w.history_id))
          AND id NOT IN (SELECT document_id FROM personal_trash)
          AND id NOT IN (SELECT document_id FROM privacy_cleanup)",
        params![id,revision], |r| r.get::<_,String>(0)).optional()? else {return Ok(None)};
    let doc: Document = serde_json::from_str(&body)?;
    if doc.review_sources.contains(segment) {
        return Ok(None);
    }
    Ok(doc
        .segments
        .into_iter()
        .find(|s| {
            s.id == segment
                && s.original_text != "[Redacted]"
                && !s.text.contains("[Translation unclear. Check audio.]")
        })
        .map(|s| s.text))
}

fn consent(db: &Connection, external: bool) -> Result<Option<u32>> {
    Ok(db
        .query_row(
            "SELECT epoch FROM dictionary_state WHERE enabled AND (?1=0 OR external)",
            [external],
            |r| r.get(0),
        )
        .optional()?)
}

fn ticket(
    key: &Key,
    id: &str,
    segment: &str,
    epoch: u32,
    revision: u32,
    text: &str,
) -> PassageTicket {
    PassageTicket {
        epoch,
        revision,
        proof: fingerprint(
            key,
            &[
                "edit",
                id,
                segment,
                &epoch.to_string(),
                &revision.to_string(),
                text,
            ],
        ),
    }
}

/// Sign the current displayed revision. A client cannot submit the recognizer's
/// raw output, an unsaved draft, or some private text as the prior wording.
#[tauri::command]
#[specta::specta]
pub async fn begin_dictionary_edit(
    app: AppHandle,
    id: String,
    segment: String,
    revision: u32,
) -> Option<PassageTicket> {
    tauri::async_runtime::spawn_blocking(move || {
        let db = app.state::<Arc<Workspace>>().store.conn().ok()?;
        let epoch = consent(&db, false).ok()??;
        let before = passage(&db, &id, &segment, revision).ok()??;
        if before.len() > 8192 {
            return None;
        }
        Some(ticket(
            &secret(&app, false)?,
            &id,
            &segment,
            epoch,
            revision,
            &before,
        ))
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
#[specta::specta]
pub async fn settle_dictionary_edit(
    app: AppHandle,
    id: String,
    segment: String,
    revision: u32,
    before: String,
    receipt: PassageTicket,
) {
    let _ = tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        let Some(key) = secret(&app, false) else {
            return Ok(());
        };
        if revision <= receipt.revision
            || ticket(
                &key,
                &id,
                &segment,
                receipt.epoch,
                receipt.revision,
                &before,
            )
            .proof
                != receipt.proof
        {
            return Ok(());
        }
        let mut db = app.state::<Arc<Workspace>>().store.conn()?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let Some(after) = passage(&tx, &id, &segment, revision)? else {
            return Ok(());
        };
        let changed = observe(
            &tx,
            &key,
            Observation {
                id: &id,
                segment: &segment,
                revision,
                epoch: receipt.epoch,
                external: false,
                before: &before,
                after: &after,
            },
        )?;
        tx.commit()?;
        if changed {
            let _ = app.emit("dictionary-changed", ());
        }
        Ok(())
    })
    .await;
}

struct Observation<'a> {
    id: &'a str,
    segment: &'a str,
    revision: u32,
    epoch: u32,
    external: bool,
    before: &'a str,
    after: &'a str,
}

fn observe(db: &Connection, key: &Key, edit: Observation<'_>) -> Result<bool> {
    if consent(db, edit.external)? != Some(edit.epoch) || !matches_key(db, key)? {
        return Ok(false);
    }
    let Some((heard, spelling)) = spelling::candidate(edit.before, edit.after) else {
        return Ok(false);
    };
    let pair = fingerprint(key, &["pair", &word_key(&heard), &spelling]);
    db.execute(
        "DELETE FROM dictionary_observations WHERE pair=?1 AND expires<=unixepoch()",
        [&pair],
    )?;
    let inserted = db.execute("INSERT OR IGNORE INTO dictionary_observations(pair,document_id,segment_id,revision,external,expires)
         SELECT ?1,?2,?3,?4,?5,unixepoch()+2592000 WHERE
           NOT EXISTS(SELECT 1 FROM dictionary_dismissals WHERE pair=?1)
           AND NOT EXISTS(SELECT 1 FROM dictionary_words WHERE lookup=?6)",
        params![pair,edit.id,edit.segment,edit.revision,edit.external,word_key(&spelling)])?;
    if inserted == 0 {
        return Ok(false);
    }
    db.execute(
        "INSERT OR IGNORE INTO dictionary_suggestions(pair,heard,spelling)
        SELECT ?1,?2,?3 WHERE (SELECT count(*) FROM dictionary_observations WHERE pair=?1)>=2",
        params![pair, heard, spelling],
    )?;
    db.execute("UPDATE dictionary_state SET revision=revision+1", [])?;
    Ok(true)
}

#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
fn record_external(
    app: &AppHandle,
    take: &str,
    before: &str,
    after: &str,
    generation: u64,
) -> Result<()> {
    let Some(key) = secret(app, false) else {
        return Ok(());
    };
    let mut db = app.state::<Arc<Workspace>>().store.conn()?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let Some(epoch) = consent(&tx, true)? else {
        return Ok(());
    };
    if external::cancelled(generation) {
        return Ok(());
    }
    // History and the Library mirror save asynchronously. Never guess using
    // the latest history item, a timestamp or a text search.
    let source = tx
        .query_row(
            "SELECT w.id, json_extract(w.body,'$.segments[0].id'),json_extract(w.body,'$.revision')
         FROM workspace_documents w JOIN transcription_history h ON w.history_id=h.id
         WHERE h.file_name=?1 AND json_array_length(w.body,'$.segments')=1
         AND json_extract(w.body,'$.revision')=0",
            [take],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, u32>(2)?,
                ))
            },
        )
        .optional()?;
    let Some((id, segment, revision)) = source else {
        return Ok(());
    };
    if passage(&tx, &id, &segment, revision)?.as_deref() != Some(before) {
        return Ok(());
    }
    let changed = observe(
        &tx,
        &key,
        Observation {
            id: &id,
            segment: &segment,
            revision,
            epoch,
            external: true,
            before,
            after,
        },
    )?;
    if external::cancelled(generation) {
        return Ok(());
    }
    tx.commit()?;
    if changed {
        let _ = app.emit("dictionary-changed", ());
    }
    Ok(())
}
