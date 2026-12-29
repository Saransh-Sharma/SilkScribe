//! Keep one verified, private rollback copy only while upgrading a library.
//! SQLite's online backup includes WAL pages and preserves the implicit rowids
//! used as keys in the FTS indexes. A file copy or VACUUM would not suffice.
use super::store::{register_functions, Store};
use anyhow::{ensure, Result};
use rusqlite::{
    backup::{Backup, StepResult},
    Connection, OpenFlags,
};
use std::{fs, io::ErrorKind, path::Path};

const COPY: &str = "history.before-personal-v1.sqlite";
const TEMP: &str = ".history.before-personal-v1.partial";

fn verify(db: &Connection) -> Result<()> {
    register_functions(db)?;
    let check: String = db.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
    ensure!(
        check == "ok",
        "The local library snapshot did not pass verification."
    );
    Ok(())
}

fn remove(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.into()),
    }
}

fn snapshot(source: &Connection, tmp: &Path, target: &Path) -> Result<()> {
    // If a previous migration was interrupted, keep the *original* copy.
    if target.try_exists()? {
        ensure!(
            target.symlink_metadata()?.is_file(),
            "Unexpected rollback file."
        );
        return verify(&Connection::open_with_flags(
            target,
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )?);
    }
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let file = options.open(tmp)?;
    {
        let mut dest = Connection::open(tmp)?;
        {
            let backup = Backup::new(source, &mut dest)?;
            ensure!(
                matches!(backup.step(-1)?, StepResult::Done),
                "Close other library windows and retry the upgrade."
            );
        }
        // Leave the portable snapshot self-contained, with no WAL sidecars.
        dest.pragma_update(None, "journal_mode", "DELETE")?;
        verify(&dest)?;
    }
    file.sync_all()?;
    drop(file);
    fs::rename(tmp, target)?;
    #[cfg(unix)]
    fs::File::open(target.parent().unwrap())?.sync_all()?;
    Ok(())
}

/// The original dictation history and meetings share history.db. Snapshot
/// before either manager can run migrations, including a first upgrade from
/// a dictation-only release.
pub(crate) fn before_history(dir: &Path) -> Result<()> {
    let path = dir.join("history.db");
    if path.try_exists()? {
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        prepare(&db, dir)?;
    }
    Ok(())
}

fn prepare(db: &Connection, dir: &Path) -> Result<bool> {
    let target = dir.join(COPY);
    let tmp = dir.join(TEMP);
    for suffix in ["", "-journal", "-wal", "-shm"] {
        remove(&dir.join(format!("{TEMP}{suffix}")))?;
    }
    let exists = |table: &str| {
        db.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
            [table],
            |r| r.get::<_, bool>(0),
        )
    };
    let current = exists("workspace_meta")?
        && db.query_row(
            "SELECT EXISTS(SELECT 1 FROM workspace_meta WHERE key='personal_schema' AND value>=2)",
            [],
            |r| r.get::<_, bool>(0),
        )?;
    // history.db can contain dictations from before workspace_documents existed.
    let populated = db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%')", [], |r|r.get::<_,bool>(0))?;
    if !current && populated && snapshot(db, &tmp, &target).is_err() {
        remove(&tmp)?;
        anyhow::bail!(
            "Could not verify a private backup. Check disk space and retry before upgrading."
        );
    }
    Ok(current)
}

pub(super) fn upgrade(store: &Store, initialize: impl FnOnce() -> Result<()>) -> Result<()> {
    let dir = store.media.parent().unwrap();
    let target = dir.join(COPY);
    let db = store.conn()?;
    let current = prepare(&db, dir)?;
    if initialize().is_err() {
        log::error!("Local library initialization failed. No rollback copy was retired.");
        anyhow::bail!("Could not initialize the local library. Retry or restore the pre-upgrade backup if present.");
    }
    if !current {
        db.execute_batch("CREATE TABLE IF NOT EXISTS workspace_meta(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
            INSERT OR REPLACE INTO workspace_meta VALUES('personal_schema',2);")?;
    }
    // Retire on success (also repairs a crash between commit and unlink).
    // A stale backup could otherwise resurrect subsequently deleted meetings.
    remove(&target)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn backup_includes_live_wal_and_survives_interrupted_upgrade() -> Result<()> {
        let root = tempfile::tempdir()?;
        let db = Connection::open(root.path().join("history.db"))?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
            CREATE TABLE dictations(text TEXT); INSERT INTO dictations(rowid,text) VALUES(77,'wal sentinel');
            CREATE TABLE workspace_documents(id TEXT PRIMARY KEY,created_at INTEGER,history_id INTEGER,body TEXT);
            INSERT INTO workspace_documents VALUES ('broken',1,NULL,'private malformed data');")?;
        before_history(root.path())?;
        db.execute_batch("ALTER TABLE dictations ADD COLUMN upgraded INTEGER;")?;
        let Err(error) = Store::new(root.path()) else {
            panic!("invalid document accepted")
        };
        assert!(!error.to_string().contains("private malformed"));
        let path = root.path().join(COPY);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(path.metadata()?.permissions().mode() & 0o077, 0);
        }
        // Rehearse a rollback in an isolated profile, never over an open DB.
        let restored = tempfile::tempdir()?;
        fs::copy(&path, restored.path().join("history.db"))?;
        let recovered = Connection::open(restored.path().join("history.db"))?;
        assert_eq!(
            recovered.query_row("SELECT text FROM dictations WHERE rowid=77", [], |r| r
                .get::<_, String>(
                0
            ))?,
            "wal sentinel"
        );
        assert_eq!(
            recovered.query_row("SELECT body FROM workspace_documents", [], |r| r
                .get::<_, String>(0))?,
            "private malformed data"
        );
        assert!(recovered
            .prepare("SELECT upgraded FROM dictations")
            .is_err());
        assert!(recovered
            .prepare("SELECT * FROM workspace_user_notes")
            .is_err());
        db.execute("DELETE FROM workspace_documents", [])?;
        Store::new(root.path())?;
        assert!(!path.exists());
        Store::new(root.path())?;
        assert!(!path.exists());
        assert_eq!(
            db.query_row("SELECT count(*) FROM dictations", [], |r| r
                .get::<_, usize>(0))?,
            1
        );
        Ok(())
    }
}
