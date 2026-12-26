ALTER TABLE feeds ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'unknown' CHECK (source_kind IN ('publisher', 'transform', 'unknown'));
ALTER TABLE feeds ADD COLUMN source_provenance TEXT NOT NULL DEFAULT 'unknown' CHECK (source_provenance IN ('unknown', 'user_confirmed'));
ALTER TABLE feeds ADD COLUMN public_site_domain TEXT;

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (45);
