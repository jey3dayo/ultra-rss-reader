ALTER TABLE feed_tags ADD COLUMN sort_order INTEGER CHECK (sort_order IS NULL OR sort_order >= 0);
ALTER TABLE tags ADD COLUMN sort_order INTEGER CHECK (sort_order IS NULL OR sort_order >= 0);

DELETE FROM schema_version;
INSERT INTO schema_version (version) VALUES (44);
