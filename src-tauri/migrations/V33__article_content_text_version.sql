-- The startup content-text repair must tell "already derived by the current
-- body-text pipeline" apart from "legitimately empty text": the old predicate
-- (content_text is empty) re-selected legitimately empty rows on every
-- startup. Rows whose stored text is non-empty were necessarily produced by
-- the derivation, so they are stamped as processed at version 1, the initial
-- CONTENT_TEXT_VERSION stamped by the article write paths and the repair.
-- Empty rows stay at 0 and are repaired (and stamped) once on a later startup.
ALTER TABLE articles ADD COLUMN content_text_version INTEGER NOT NULL DEFAULT 0;

UPDATE articles
SET content_text_version = 1
WHERE trim(coalesce(content_text, '')) != '';

-- The repair filters on `content_text_version < ?` and orders by
-- (content_text_version, fetched_at, id), mirroring the sanitizer backfill
-- index from V26 so the lookup needs neither a full scan nor a sort step.
CREATE INDEX IF NOT EXISTS idx_articles_content_text_version_fetched_id
    ON articles(content_text_version, fetched_at, id);

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (33);
