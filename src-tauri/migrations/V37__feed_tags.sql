CREATE UNIQUE INDEX idx_feeds_account_id ON feeds(account_id, id);

CREATE TABLE feed_tags (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 50),
    normalized_name TEXT GENERATED ALWAYS AS (lower(trim(name))) VIRTUAL,
    PRIMARY KEY (account_id, id),
    UNIQUE (account_id, normalized_name)
);

CREATE TABLE feed_tag_links (
    account_id TEXT NOT NULL,
    feed_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    PRIMARY KEY (account_id, feed_id, tag_id),
    FOREIGN KEY (account_id, feed_id) REFERENCES feeds(account_id, id) ON DELETE CASCADE,
    FOREIGN KEY (account_id, tag_id) REFERENCES feed_tags(account_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_feed_tag_links_by_tag ON feed_tag_links(account_id, tag_id, feed_id);

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (37);
