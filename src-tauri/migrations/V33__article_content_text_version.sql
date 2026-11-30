-- The startup content-text repair must tell "already derived by the current
-- body-text pipeline" apart from "legitimately empty text": the old predicate
-- (content_text is empty) re-selected legitimately empty rows on every
-- startup. Rows whose stored text is non-empty were necessarily produced by
-- the derivation, so they are stamped as processed at version 1, the initial
-- CONTENT_TEXT_VERSION stamped by the article write paths and the repair.
-- Empty rows stay at 0 and are repaired (and stamped) once on a later startup.
-- The stamp trusts stored text as current derivation output. An older
-- derivation could join adjacent inline elements without a space where the
-- current one emits one, so stamped text is not guaranteed current; such a
-- row is re-derived when the sanitizer repair next reprocesses it, which
-- remains the refresh path for stored text.
ALTER TABLE articles ADD COLUMN content_text_version INTEGER NOT NULL DEFAULT 0;

UPDATE articles
SET content_text_version = 1
WHERE trim(coalesce(content_text, '')) != '';

-- The repair filters on `content_text_version < ?` and orders by
-- (content_text_version, fetched_at, id), mirroring the sanitizer backfill
-- index from V26 so the lookup needs neither a full scan nor a sort step.
CREATE INDEX IF NOT EXISTS idx_articles_content_text_version_fetched_id
    ON articles(content_text_version, fetched_at, id);

-- A schema from before V14 can leave every article pending derivation, more
-- than one ordinary startup may repair. This flag records that the migration
-- still owes the full backfill: it is set here, in the migration transaction,
-- and the startup repair clears it only once an unbounded pass leaves no
-- pending row. A launch interrupted after this commit therefore resumes the
-- full backfill instead of falling back to the per-launch batch limit.
CREATE TABLE IF NOT EXISTS content_text_backfill (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    pending INTEGER NOT NULL DEFAULT 0 CHECK (pending IN (0, 1))
);

INSERT OR REPLACE INTO content_text_backfill (id, pending) VALUES (1, 1);

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (33);
