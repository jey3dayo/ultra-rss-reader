CREATE TABLE feed_tag_inbox (
    account_id TEXT PRIMARY KEY REFERENCES feed_tag_sync(account_id) ON DELETE CASCADE,
    receiver_id TEXT NOT NULL UNIQUE
);

CREATE TABLE feed_tag_inbox_requests (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    receiver_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    receipt TEXT NOT NULL,
    PRIMARY KEY (account_id, receiver_id, request_id)
);

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (39);
