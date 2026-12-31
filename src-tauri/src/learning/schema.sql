-- Approved words and unapproved observations deliberately use different tables.
CREATE TABLE IF NOT EXISTS dictionary_state(
    id INTEGER PRIMARY KEY CHECK(id=1),
    revision INTEGER NOT NULL DEFAULT 0,
    epoch INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 0,
    external INTEGER NOT NULL DEFAULT 0,
    key_tag BLOB
);
CREATE TABLE IF NOT EXISTS dictionary_words(
    lookup TEXT PRIMARY KEY,
    display TEXT NOT NULL,
    approval_id TEXT UNIQUE,
    alias TEXT,
    alias_key TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS dictionary_observations(
    pair BLOB NOT NULL,
    document_id TEXT NOT NULL,
    segment_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    external INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    PRIMARY KEY (pair, document_id, segment_id)
);
CREATE INDEX IF NOT EXISTS dictionary_passage ON dictionary_observations(document_id, segment_id);
CREATE TABLE IF NOT EXISTS dictionary_suggestions(
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    pair BLOB UNIQUE NOT NULL,
    heard TEXT NOT NULL,
    spelling TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dictionary_dismissals(pair BLOB PRIMARY KEY);

CREATE TRIGGER IF NOT EXISTS dictionary_vote_lost AFTER DELETE ON dictionary_observations
BEGIN
    DELETE FROM dictionary_suggestions WHERE pair=old.pair AND
       (SELECT count(*) FROM dictionary_observations WHERE pair=old.pair) < 2;
    UPDATE dictionary_state SET revision=revision+1;
END;
CREATE TRIGGER IF NOT EXISTS dictionary_deleted AFTER DELETE ON workspace_documents BEGIN
    DELETE FROM dictionary_observations WHERE document_id=old.id;
END;
CREATE TRIGGER IF NOT EXISTS dictionary_history_deleted AFTER DELETE ON transcription_history BEGIN
    DELETE FROM dictionary_observations WHERE document_id='dictation-' || old.id;
END;
CREATE TRIGGER IF NOT EXISTS dictionary_retried AFTER UPDATE OF transcription_text,post_processed_text ON transcription_history
WHEN old.transcription_text IS NOT new.transcription_text OR old.post_processed_text IS NOT new.post_processed_text BEGIN
    DELETE FROM dictionary_observations WHERE document_id='dictation-' || old.id;
END;
CREATE TRIGGER IF NOT EXISTS dictionary_trashed AFTER INSERT ON personal_trash BEGIN
    DELETE FROM dictionary_observations WHERE document_id=new.document_id;
END;
CREATE TRIGGER IF NOT EXISTS dictionary_redacted AFTER INSERT ON privacy_revision BEGIN
    DELETE FROM dictionary_observations WHERE document_id=new.document_id;
END;
CREATE TRIGGER IF NOT EXISTS dictionary_redacted_again AFTER UPDATE ON privacy_revision BEGIN
    DELETE FROM dictionary_observations WHERE document_id=new.document_id;
END;
-- Withdraw evidence on undo, retry, changed text, or new disputes. Keep it
-- through unrelated edits to the title, notes, or a different passage.
CREATE TRIGGER IF NOT EXISTS dictionary_edited AFTER UPDATE OF body ON workspace_documents
WHEN EXISTS (SELECT 1 FROM dictionary_observations WHERE document_id=old.id) BEGIN
    DELETE FROM dictionary_observations WHERE document_id=old.id AND (
        json_extract(new.body,'$.stage') != 'complete'
        OR segment_id IN (SELECT value FROM json_each(new.body,'$.review_sources'))
        OR NOT EXISTS (
            SELECT 1 FROM json_each(old.body,'$.segments') a
            JOIN json_each(new.body,'$.segments') b ON a.key=b.key
            WHERE json_extract(a.value,'$.id')=segment_id
                AND json_extract(b.value,'$.id')=segment_id
                AND json_extract(a.value,'$.text')=json_extract(b.value,'$.text')
                AND json_extract(a.value,'$.start')=json_extract(b.value,'$.start')
                AND json_extract(a.value,'$.end')=json_extract(b.value,'$.end')
        )
    );
    UPDATE dictionary_observations SET revision=json_extract(new.body,'$.revision') WHERE document_id=old.id;
END;
