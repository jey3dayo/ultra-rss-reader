CREATE VIRTUAL TABLE IF NOT EXISTS articles_trigram USING fts5(
    title,
    body,
    content='',
    detail=none,
    tokenize='trigram'
);

INSERT INTO articles_trigram(articles_trigram) VALUES ('delete-all');
INSERT INTO articles_trigram(rowid, title, body)
SELECT rowid, title,
       CASE WHEN trim(coalesce(content_text, '')) = '' THEN coalesce(summary, '') ELSE content_text END
FROM articles;

CREATE TRIGGER IF NOT EXISTS articles_trigram_insert AFTER INSERT ON articles BEGIN
    INSERT INTO articles_trigram(rowid, title, body)
    VALUES (NEW.rowid, NEW.title,
        CASE WHEN trim(coalesce(NEW.content_text, '')) = '' THEN coalesce(NEW.summary, '') ELSE NEW.content_text END);
END;

CREATE TRIGGER IF NOT EXISTS articles_trigram_delete AFTER DELETE ON articles BEGIN
    INSERT INTO articles_trigram(articles_trigram, rowid, title, body)
    VALUES ('delete', OLD.rowid, OLD.title,
        CASE WHEN trim(coalesce(OLD.content_text, '')) = '' THEN coalesce(OLD.summary, '') ELSE OLD.content_text END);
END;

CREATE TRIGGER IF NOT EXISTS articles_trigram_update
AFTER UPDATE OF title, content_text, summary, rowid, _rowid_, oid ON articles
WHEN NEW.rowid != OLD.rowid OR NEW.title IS NOT OLD.title
    OR NEW.content_text IS NOT OLD.content_text OR NEW.summary IS NOT OLD.summary
BEGIN
    INSERT INTO articles_trigram(articles_trigram, rowid, title, body)
    VALUES ('delete', OLD.rowid, OLD.title,
        CASE WHEN trim(coalesce(OLD.content_text, '')) = '' THEN coalesce(OLD.summary, '') ELSE OLD.content_text END);
    INSERT INTO articles_trigram(rowid, title, body)
    VALUES (NEW.rowid, NEW.title,
        CASE WHEN trim(coalesce(NEW.content_text, '')) = '' THEN coalesce(NEW.summary, '') ELSE NEW.content_text END);
END;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (34);
