CREATE TABLE feed_tag_sync (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    group_digest TEXT NOT NULL,
    device_id TEXT NOT NULL,
    folder TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
    UNIQUE (group_digest, device_id)
);

CREATE TABLE feed_tag_sync_events (
    account_id TEXT NOT NULL REFERENCES feed_tag_sync(account_id) ON DELETE CASCADE,
    device_id TEXT NOT NULL,
    sequence INTEGER NOT NULL CHECK (sequence > 0),
    clock INTEGER NOT NULL CHECK (clock >= 0),
    payload TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('shared', 'outbox', 'paused', 'private')),
    PRIMARY KEY (account_id, device_id, sequence)
);

CREATE INDEX idx_feed_tag_sync_order ON feed_tag_sync_events(account_id, clock, device_id, sequence);

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (38);
