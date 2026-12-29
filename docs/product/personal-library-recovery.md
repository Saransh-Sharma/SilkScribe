# Personal library recovery

SilkScribe uses one `history.db` for dictation and meetings in the app data directory, next to `recordings` and `workspace-audio`. On portable installations, use the portable data directory. Treat this entire directory as confidential.

## Upgrading a library

Before upgrading an existing library to personal schema 1, SilkScribe makes a consistent SQLite backup, including committed WAL changes, before running history or workspace migrations. Allow free disk space for a second copy of the database and its indexes. The copy preserves row IDs. A partial file is never used for recovery. SilkScribe runs SQLite's quick check before publishing the file as `history.before-personal-v1.sqlite`. Unix permissions restrict a new copy to its owner.

The upgrade retains the original snapshot on failure. Retrying uses the same snapshot. The successful upgrade retires it so later deletions and redactions cannot leave an extra app-managed copy. This temporary snapshot covers the database only. It does not preserve external audio, user files, old credentials, or backups held by the operating system.

## Recovering after an interrupted upgrade

1. Quit SilkScribe completely, including its menu-bar or tray process. Keep the app closed during recovery.
2. Preserve the entire app data directory in a private location. Keep the current database and any matching `history.db-wal` and `history.db-shm` together. Do not use the `.partial` file.
3. Work on a separate copy of the profile. If the verified snapshot exists, copy it as `history.db` in that copy, after moving the existing database and both sidecars out of the way. Never combine a restored database with a WAL from a different version.
4. Run SQLite's `PRAGMA quick_check` on the copied database. Proceed only if the result is `ok`. Validate the restored copy against the original application version before replacing a profile. Check several old dictations and notes as well as audio references. Review any work since the failed upgrade before switching profiles.
5. Never downgrade an already migrated database in place. Without a verified snapshot or independent backup, retain the original library and retry with a compatible build. Keep all recovery copies local, and remove them once recovery is complete.

The native snapshot test rehearses recovery in a temporary profile while the original database has committed WAL data. It injects an interrupted migration, checks that the recovery copy predates both managers' schema changes, then retries and reopens twice.

## Private writing

Markdown text remains in the existing private notes table. Ordered block IDs, revisions, nesting, assistant origins and source references live alongside it. Private text stays separate from the public transcript. An editor cannot commit a stale revision over another writer. Unsaved undo history is in memory and bounded.

Pasting a PNG, JPEG or WebP image into the private editor creates a local attachment. SilkScribe redraws it to strip file metadata and reduces its dimensions to fit. Limits are six attachments and 6 MiB per note, 2 MiB per stored image. Redacting the meeting removes its pasted images. Permanent deletion removes both private writing and images. Images are excluded from chat input, meeting evidence, search and shared exports. These attachments are unrelated to transient call-window frames.

## Choose the right cleanup action

| Action | What to expect |
| --- | --- |
| Move to Trash | Removes the meeting from normal browsing and retrieval. Restore it from Trash to use it again. |
| Delete managed audio | Keeps the transcript and notes. Playback and another transcription pass need audio. An imported original outside the library stays where you put it. |
| Apply recording retention | Choose off, 7, 30 or 90 days for new captures. Check each recording's keep setting before relying on automatic cleanup. Dictation has separate retention. |
| Redact a passage | Replaces affected transcript text, including original wording, and masks the interval in managed audio. Derived material such as recap versions, drafts, automatic names, screen evidence and pasted images can be cleared. Review your own private text separately. |
| Delete permanently | Removes the meeting and its private attachments from the library. Restoring from Trash is no longer available. |

If a cleanup is interrupted, reopen SilkScribe and let it finish the pending operation. Check both playback and search. Independent backups, original imports, exports and material previously copied to other apps remain under your control. An older backup can reintroduce content removed later.

[Privacy implementation](../../src-tauri/src/workspace/privacy.rs) · [Personal archive fields](./transcript-export-schema.md) · [Local test guide](./local-testing.md)
