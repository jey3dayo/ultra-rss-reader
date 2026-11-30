use std::path::PathBuf;

use super::super::dev_store_file::{read_dev_store, write_dev_store};
use super::super::dev_store_lock::with_dev_store_lock;
use super::{SecretBackend, SecretEntry, SecretKind};
use crate::domain::error::DomainResult;

pub(crate) struct LocalFileBackend {
    path: PathBuf,
}

impl LocalFileBackend {
    pub(crate) fn new(path: PathBuf) -> Self {
        Self { path }
    }

    fn store_key(entry: &SecretEntry) -> String {
        match entry.kind {
            SecretKind::FreshRssPassword => entry.account_id.clone(),
            SecretKind::CloudflareAccess => format!("cloudflare-access:{}", entry.account_id),
        }
    }
}

impl SecretBackend for LocalFileBackend {
    fn read(&self, entry: &SecretEntry) -> DomainResult<Option<String>> {
        let key = Self::store_key(entry);
        Ok(read_dev_store(&self.path)?.get(&key).cloned())
    }

    fn write(&self, entry: &SecretEntry, value: &str) -> DomainResult<()> {
        let key = Self::store_key(entry);
        with_dev_store_lock(&self.path, || {
            let mut store = read_dev_store(&self.path)?;
            store.insert(key, value.to_string());
            write_dev_store(&self.path, &store)
        })
    }

    fn delete(&self, entry: &SecretEntry) -> DomainResult<()> {
        let key = Self::store_key(entry);
        with_dev_store_lock(&self.path, || {
            let mut store = read_dev_store(&self.path)?;
            store.remove(&key);
            write_dev_store(&self.path, &store)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{LocalFileBackend, SecretBackend, SecretEntry, SecretKind};

    #[test]
    fn local_file_backend_round_trips_both_kinds_with_distinct_keys() {
        let dir = tempfile::tempdir().expect("temp dir should be created");
        let store_path = dir.path().join("credentials.json");
        let backend = LocalFileBackend::new(store_path.clone());
        let password = SecretEntry {
            kind: SecretKind::FreshRssPassword,
            account_id: "acct".to_string(),
        };
        let access = SecretEntry {
            kind: SecretKind::CloudflareAccess,
            account_id: "acct".to_string(),
        };

        backend
            .write(&password, "freshrss-secret")
            .expect("password write should succeed");
        backend
            .write(&access, "cloudflare-secret")
            .expect("access write should succeed");

        assert_eq!(
            backend
                .read(&password)
                .expect("password read should succeed")
                .as_deref(),
            Some("freshrss-secret")
        );
        assert_eq!(
            backend
                .read(&access)
                .expect("access read should succeed")
                .as_deref(),
            Some("cloudflare-secret")
        );

        let content =
            std::fs::read_to_string(&store_path).expect("credentials file should be readable");
        let store: serde_json::Value =
            serde_json::from_str(&content).expect("credentials file should be JSON");
        assert_eq!(
            store.get("acct"),
            Some(&serde_json::Value::String("freshrss-secret".into()))
        );
        assert_eq!(
            store.get("cloudflare-access:acct"),
            Some(&serde_json::Value::String("cloudflare-secret".into()))
        );

        backend
            .delete(&password)
            .expect("password delete should succeed");
        assert_eq!(
            backend
                .read(&password)
                .expect("password read should succeed"),
            None
        );
        assert_eq!(
            backend
                .read(&access)
                .expect("access read should succeed")
                .as_deref(),
            Some("cloudflare-secret")
        );

        backend
            .delete(&access)
            .expect("access delete should succeed");
        backend
            .delete(&password)
            .expect("deleting a missing entry should succeed");

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;

            let mode = std::fs::metadata(&store_path)
                .expect("credentials file should exist")
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
    }
}
