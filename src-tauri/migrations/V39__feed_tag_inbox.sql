-- destructive-migration: only a later sync folder change removes the old intake registration; migration leaves existing data untouched.
CREATE TABLE feed_tag_inbox (
    account_id TEXT PRIMARY KEY REFERENCES feed_tag_sync(account_id) ON DELETE CASCADE,
    receiver_id TEXT NOT NULL UNIQUE
);

CREATE TABLE feed_tag_inbox_requests (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    receiver_id TEXT,
    request_id TEXT NOT NULL,
    request_digest TEXT,
    receipt TEXT,
    CHECK ((receiver_id IS NULL) = (request_digest IS NULL)
        AND (receiver_id IS NULL) = (receipt IS NULL)),
    PRIMARY KEY (account_id, request_id)
);

CREATE TRIGGER feed_tag_inbox_reset_on_folder_change
AFTER UPDATE OF folder ON feed_tag_sync
WHEN NEW.folder <> OLD.folder
BEGIN
    DELETE FROM feed_tag_inbox WHERE account_id = OLD.account_id;
END;

CREATE TRIGGER feed_tag_inbox_retire_receipts
AFTER DELETE ON feed_tag_inbox
BEGIN
    UPDATE feed_tag_inbox_requests
    SET receiver_id = NULL, request_digest = NULL, receipt = NULL
    WHERE account_id = OLD.account_id AND receiver_id = OLD.receiver_id;
END;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (39);
