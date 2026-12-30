use std::fs;
use std::io::{self, Write};
use std::path::Path;

use chrono::Utc;
use serde::Serialize;
use uuid::Uuid;

use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::transfer::snapshot;
use crate::infra::feed_tag_sync_files::directory;
use crate::service::app_error::{AppError, AppErrorKind};
use crate::service::opml::export::generate_export_opml_in_db;
use crate::service::settings_profile::export::export_settings_profile_from_db;

#[derive(Serialize)]
pub struct MigrationBundleSummary {
    folder: String,
    omitted: usize,
}

pub(crate) struct MigrationBundle {
    profile: String,
    opml: String,
    tags: String,
    omitted: usize,
}

pub(crate) fn failed() -> AppError {
    AppError::UserVisible {
        message: "Failed to export migration files".into(),
    }
}

impl MigrationBundle {
    pub(crate) fn collect(db: &DbManager, account_id: String) -> Result<Self, AppError> {
        let (tags, summary) = snapshot(db.reader(), &account_id)?.export()?;
        Ok(Self {
            profile: export_settings_profile_from_db(db)?,
            opml: generate_export_opml_in_db(db, account_id)?,
            tags,
            omitted: summary.omitted,
        })
    }

    pub(crate) fn save(self, parent: &Path) -> Result<MigrationBundleSummary, AppError> {
        if !parent.is_absolute() || directory(parent, false).is_err() {
            return Err(failed());
        }
        let folder = format!(
            "URR-{}-{}",
            Utc::now().format("%Y%m%d-%H%M%SZ"),
            Uuid::new_v4()
        );
        publish(parent, &folder, |staging| {
            write_new(&staging.join("settings-profile.json"), &self.profile)?;
            write_new(&staging.join("feeds.opml"), &self.opml)?;
            write_new(&staging.join("feed-tags.json"), &self.tags)
        })?;
        Ok(MigrationBundleSummary {
            folder,
            omitted: self.omitted,
        })
    }
}

fn write_new(path: &Path, contents: &str) -> io::Result<()> {
    let mut options = fs::OpenOptions::new();
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.create_new(true).write(true).open(path)?;
    file.write_all(contents.as_bytes())?;
    file.sync_all()
}

fn publish(
    parent: &Path,
    folder: &str,
    write: impl FnOnce(&Path) -> io::Result<()>,
) -> Result<(), AppError> {
    let staging = parent.join(format!(".urr-{}.partial", Uuid::new_v4()));
    let destination = parent.join(folder);
    #[cfg(unix)]
    let mut builder = fs::DirBuilder::new();
    #[cfg(not(unix))]
    let builder = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(&staging).map_err(|_| failed())?;
    let result = write(&staging).and_then(|()| {
        if destination.try_exists()? {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        fs::rename(&staging, destination)
    });
    if result.is_err() {
        fs::remove_dir_all(&staging).map_err(|_| AppError::UserVisibleWithKind {
            kind: AppErrorKind::MigrationBundleCleanupFailed,
            message: "Private migration files may remain in the selected folder".into(),
        })?;
        return Err(failed());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::feed_tag::transfer::TagFile;
    use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
    use crate::infra::db::test_fixtures::{AccountFixture, ArticleFixture, FeedFixture};
    use crate::service::settings_profile::types::SettingsProfile;

    #[test]
    fn exports_global_settings_and_only_the_requested_accounts_subscriptions() {
        let db = DbManager::new_in_memory().unwrap();
        let conn = db.writer();
        for id in ["local", "remote"] {
            let account = AccountFixture::local(id);
            account.insert(conn);
            let feed = FeedFixture::new(&account.id, id);
            feed.insert(conn);
            ArticleFixture::new(&feed.id, id).insert(conn);
            SqliteFeedTagRepository::new(conn, id)
                .unwrap()
                .create(&format!("tag-{id}"))
                .unwrap();
        }
        conn.execute("UPDATE accounts SET kind='FreshRss', server_url='https://example.test', username='reader' WHERE id='remote'", []).unwrap();
        let root = tempfile::tempdir().unwrap();
        for (selected, other) in [("local", "remote"), ("remote", "local")] {
            let result = MigrationBundle::collect(&db, selected.into())
                .unwrap()
                .save(root.path())
                .unwrap();
            assert_eq!(result.omitted, 0);
            let path = root.path().join(result.folder);
            assert_eq!(fs::read_dir(&path).unwrap().count(), 3);
            let profile = fs::read_to_string(path.join("settings-profile.json")).unwrap();
            let settings: SettingsProfile = serde_json::from_str(&profile).unwrap();
            assert_eq!(settings.accounts.len(), 2);
            assert!(!profile.contains("Test Article"));
            let opml = fs::read_to_string(path.join("feeds.opml")).unwrap();
            assert!(opml.contains(&format!("/{selected}.xml")));
            assert!(!opml.contains(&format!("/{other}.xml")));
            let tags = fs::read_to_string(path.join("feed-tags.json")).unwrap();
            assert!(TagFile::parse(&tags).is_ok());
            assert!(tags.contains(&format!("tag-{selected}")));
            assert!(!tags.contains(&format!("tag-{other}")));
        }
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 2);
    }

    #[test]
    fn rejects_unknown_and_invalid_accounts_and_non_directory_targets() {
        let db = DbManager::new_in_memory().unwrap();
        assert!(MigrationBundle::collect(&db, "missing".into()).is_err());
        let mut invalid = AccountFixture::local("incomplete");
        invalid.kind = "FreshRss";
        invalid.insert(db.writer());
        assert!(MigrationBundle::collect(&db, "incomplete".into()).is_err());
        AccountFixture::local("local").insert(db.writer());
        let file = tempfile::NamedTempFile::new().unwrap();
        assert!(MigrationBundle::collect(&db, "local".into())
            .unwrap()
            .save(file.path())
            .is_err());
    }

    #[test]
    fn warns_when_staging_is_moved_before_cleanup() {
        let root = tempfile::tempdir().unwrap();
        let moved = root.path().join(".urr-moved.partial");
        let result = publish(root.path(), "new", |stage| {
            write_new(&stage.join("first"), "private")?;
            fs::rename(stage, &moved)?;
            Err(io::ErrorKind::Interrupted.into())
        });
        assert!(matches!(
            result,
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::MigrationBundleCleanupFailed,
                ..
            })
        ));
        assert!(moved.join("first").is_file());
        assert!(!root.path().join("new").exists());
    }

    #[test]
    fn failed_writes_and_name_collisions_leave_only_the_original_folder() {
        let root = tempfile::tempdir().unwrap();
        let existing = root.path().join("existing");
        fs::create_dir(&existing).unwrap();
        let result = publish(root.path(), "new", |stage| {
            write_new(&stage.join("first"), "private")?;
            write_new(&stage.join("first"), "duplicate")
        });
        assert!(matches!(result, Err(AppError::UserVisible { .. })));
        assert!(publish(root.path(), "existing", |stage| write_new(
            &stage.join("first"),
            "private"
        ))
        .is_err());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
        assert_eq!(fs::read_dir(existing).unwrap().count(), 0);
    }
}
