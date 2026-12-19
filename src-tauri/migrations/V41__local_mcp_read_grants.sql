-- destructive-migration: a later account identity change revokes its local MCP read grant.
CREATE TABLE local_mcp_read_grants (
    account_id TEXT NOT NULL PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    grant_id TEXT NOT NULL
);

CREATE TRIGGER local_mcp_read_grants_revoke_on_identity_change
AFTER UPDATE OF kind, server_url, username ON accounts
WHEN NEW.kind IS NOT OLD.kind OR NEW.server_url IS NOT OLD.server_url OR NEW.username IS NOT OLD.username
BEGIN
    DELETE FROM local_mcp_read_grants WHERE account_id = NEW.id;
END;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (41);
