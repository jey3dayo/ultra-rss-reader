ALTER TABLE feed_tag_sync ADD COLUMN last_sync_at TEXT;
ALTER TABLE local_account_sync_settings ADD COLUMN last_sync_at TEXT;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (43);
