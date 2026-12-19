-- destructive-migration: a later account identity change revokes its organization grant and receipts.
CREATE TABLE local_mcp_organization_grants (
    account_id TEXT NOT NULL PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    grant_id TEXT NOT NULL UNIQUE
);

CREATE TABLE local_mcp_organization_receipts (
    grant_id TEXT NOT NULL REFERENCES local_mcp_organization_grants(grant_id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    result TEXT NOT NULL,
    PRIMARY KEY (grant_id, request_id)
);

CREATE TABLE local_mcp_pending_folder_moves (
    grant_id TEXT NOT NULL REFERENCES local_mcp_organization_grants(grant_id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL,
    recovery TEXT NOT NULL,
    PRIMARY KEY (grant_id, request_id)
);

CREATE TRIGGER local_mcp_organization_grants_revoke_on_identity_change
AFTER UPDATE OF kind, server_url, username ON accounts
WHEN NEW.kind IS NOT OLD.kind OR NEW.server_url IS NOT OLD.server_url OR NEW.username IS NOT OLD.username
BEGIN
    DELETE FROM local_mcp_organization_grants WHERE account_id = NEW.id;
END;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (42);
