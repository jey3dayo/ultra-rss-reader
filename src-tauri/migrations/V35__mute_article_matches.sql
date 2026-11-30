-- destructive-migration: only trigger bodies delete rows from the derived match table.
CREATE TABLE article_mute_matches (
    article_id TEXT NOT NULL
        REFERENCES articles(id) ON DELETE CASCADE ON UPDATE CASCADE,
    keyword_id TEXT NOT NULL
        REFERENCES mute_keywords(id) ON DELETE CASCADE ON UPDATE CASCADE,
    PRIMARY KEY (article_id, keyword_id)
) WITHOUT ROWID;

CREATE INDEX idx_article_mute_matches_keyword ON article_mute_matches(keyword_id);

-- Keep the SQL matcher identical to the on-demand article visibility filter.
CREATE VIEW matching_article_mute_keywords AS
SELECT a.id AS article_id, mk.id AS keyword_id
FROM articles a
JOIN mute_keywords mk ON
    (mk.scope IN ('title', 'title_and_body')
        AND instr(lower(coalesce(a.title, '')), lower(mk.keyword)) > 0)
    OR
    (mk.scope IN ('body', 'title_and_body')
        AND instr(lower(CASE WHEN trim(coalesce(a.content_text, '')) = ''
                       THEN coalesce(a.summary, '') ELSE a.content_text END), lower(mk.keyword)) > 0);

INSERT INTO article_mute_matches (article_id, keyword_id)
SELECT article_id, keyword_id FROM matching_article_mute_keywords;

CREATE TRIGGER article_mute_matches_on_article_insert
AFTER INSERT ON articles
WHEN EXISTS (SELECT 1 FROM mute_keywords)
BEGIN
    INSERT INTO article_mute_matches (article_id, keyword_id)
    SELECT article_id, keyword_id FROM matching_article_mute_keywords WHERE article_id = NEW.id;
END;

CREATE TRIGGER article_mute_matches_on_article_update
AFTER UPDATE OF title, content_text, summary ON articles
WHEN (NEW.title IS NOT OLD.title OR NEW.content_text IS NOT OLD.content_text
    OR NEW.summary IS NOT OLD.summary)
    AND EXISTS (SELECT 1 FROM mute_keywords)
BEGIN
    DELETE FROM article_mute_matches WHERE article_id = NEW.id;
    INSERT INTO article_mute_matches (article_id, keyword_id)
    SELECT article_id, keyword_id FROM matching_article_mute_keywords WHERE article_id = NEW.id;
END;

CREATE TRIGGER article_mute_matches_on_keyword_insert
AFTER INSERT ON mute_keywords
BEGIN
    INSERT INTO article_mute_matches (article_id, keyword_id)
    SELECT article_id, keyword_id FROM matching_article_mute_keywords WHERE keyword_id = NEW.id;
END;

CREATE TRIGGER article_mute_matches_on_keyword_update
AFTER UPDATE OF keyword, scope ON mute_keywords
WHEN NEW.keyword IS NOT OLD.keyword OR NEW.scope IS NOT OLD.scope
BEGIN
    DELETE FROM article_mute_matches WHERE keyword_id = NEW.id;
    INSERT INTO article_mute_matches (article_id, keyword_id)
    SELECT article_id, keyword_id FROM matching_article_mute_keywords WHERE keyword_id = NEW.id;
END;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (35);
