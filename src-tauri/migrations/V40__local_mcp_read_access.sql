ALTER TABLE feed_tag_inbox ADD COLUMN mcp_read_enabled INTEGER NOT NULL DEFAULT 0 CHECK (mcp_read_enabled IN (0, 1));
CREATE UNIQUE INDEX feed_tag_inbox_one_mcp_account ON feed_tag_inbox(mcp_read_enabled) WHERE mcp_read_enabled = 1;

CREATE TRIGGER local_mcp_revoke_on_pause AFTER UPDATE OF enabled ON feed_tag_sync
WHEN NEW.enabled = 0
BEGIN
    UPDATE feed_tag_inbox SET mcp_read_enabled = 0 WHERE account_id = NEW.account_id;
END;

CREATE TRIGGER local_mcp_revoke_on_identity_change AFTER UPDATE OF server_url, username ON accounts
WHEN NEW.server_url IS NOT OLD.server_url OR NEW.username IS NOT OLD.username
BEGIN
    UPDATE feed_tag_inbox SET mcp_read_enabled = 0 WHERE account_id = NEW.id;
END;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (40);
