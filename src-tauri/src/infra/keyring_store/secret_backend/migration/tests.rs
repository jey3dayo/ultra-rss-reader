use std::cell::Cell;
use std::collections::HashMap;
use std::sync::Mutex;

use super::{migrate_secrets, MigrationReport, MIGRATION_COPY_FAILURE};
use crate::domain::error::{DomainError, DomainResult};
use crate::infra::keyring_store::secret_backend::{SecretBackend, SecretEntry, SecretKind};

const MEMORY_WRITE_FAILURE: &str = "memory backend write failure";
const MEMORY_DELETE_FAILURE: &str = "memory backend delete failure";
const MEMORY_COMMIT_FAILURE: &str = "memory backend commit failure";

#[derive(Default)]
struct MemoryStorage {
    entries: HashMap<String, String>,
    write_attempts: usize,
}

struct MemoryBackend {
    storage: Mutex<MemoryStorage>,
    fail_write_on_attempt: Option<usize>,
    corrupt_read_back: bool,
    fail_delete: bool,
}

impl MemoryBackend {
    fn new() -> Self {
        Self {
            storage: Mutex::new(MemoryStorage::default()),
            fail_write_on_attempt: None,
            corrupt_read_back: false,
            fail_delete: false,
        }
    }

    fn with_fail_write_on_attempt(mut self, attempt: usize) -> Self {
        self.fail_write_on_attempt = Some(attempt);
        self
    }

    fn with_corrupt_read_back(mut self) -> Self {
        self.corrupt_read_back = true;
        self
    }

    fn with_fail_delete(mut self) -> Self {
        self.fail_delete = true;
        self
    }

    fn seed(&self, entry: &SecretEntry, value: &str) {
        self.storage
            .lock()
            .expect("memory backend storage should lock")
            .entries
            .insert(memory_key(entry), value.to_string());
    }

    fn get(&self, entry: &SecretEntry) -> Option<String> {
        self.storage
            .lock()
            .expect("memory backend storage should lock")
            .entries
            .get(&memory_key(entry))
            .cloned()
    }
}

impl SecretBackend for MemoryBackend {
    fn read(&self, entry: &SecretEntry) -> DomainResult<Option<String>> {
        let storage = self
            .storage
            .lock()
            .expect("memory backend storage should lock");
        if self.corrupt_read_back && storage.write_attempts > 0 {
            if let Some(value) = storage.entries.get(&memory_key(entry)) {
                return Ok(Some(format!("{value}#mismatched")));
            }
        }
        Ok(storage.entries.get(&memory_key(entry)).cloned())
    }

    fn write(&self, entry: &SecretEntry, value: &str) -> DomainResult<()> {
        let mut storage = self
            .storage
            .lock()
            .expect("memory backend storage should lock");
        storage.write_attempts += 1;
        if self.fail_write_on_attempt == Some(storage.write_attempts) {
            return Err(DomainError::Keychain(MEMORY_WRITE_FAILURE.to_string()));
        }
        storage.entries.insert(memory_key(entry), value.to_string());
        Ok(())
    }

    fn delete(&self, entry: &SecretEntry) -> DomainResult<()> {
        if self.fail_delete {
            return Err(DomainError::Keychain(MEMORY_DELETE_FAILURE.to_string()));
        }
        let mut storage = self
            .storage
            .lock()
            .expect("memory backend storage should lock");
        storage.entries.remove(&memory_key(entry));
        Ok(())
    }
}

fn memory_key(entry: &SecretEntry) -> String {
    format!("[{:?}]{}", entry.kind, entry.account_id)
}

fn password_entry(account_id: &str) -> SecretEntry {
    SecretEntry {
        kind: SecretKind::FreshRssPassword,
        account_id: account_id.to_string(),
    }
}

fn access_entry(account_id: &str) -> SecretEntry {
    SecretEntry {
        kind: SecretKind::CloudflareAccess,
        account_id: account_id.to_string(),
    }
}

fn expect_keychain_error(result: DomainResult<MigrationReport>) -> String {
    match result {
        Err(DomainError::Keychain(message)) => message,
        _ => panic!("migration should fail with a Keychain error"),
    }
}

#[test]
fn migration_moves_both_kinds_deletes_source_and_skips_missing_entries() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new();
    let password = password_entry("acct");
    let access = access_entry("acct");
    let missing = password_entry("never-saved");
    source
        .write(&password, "freshrss-secret")
        .expect("source password seed should be written");
    source
        .write(&access, "cloudflare-secret")
        .expect("source access seed should be written");
    let entries = [password.clone(), access.clone(), missing.clone()];

    let commit_calls = Cell::new(0usize);
    let report = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    })
    .expect("migration should succeed");

    assert_eq!(
        report,
        MigrationReport {
            migrated: 2,
            cleanup_failures: 0
        }
    );
    assert_eq!(commit_calls.get(), 1);
    assert_eq!(target.get(&password).as_deref(), Some("freshrss-secret"));
    assert_eq!(target.get(&access).as_deref(), Some("cloudflare-secret"));
    assert_eq!(source.get(&password), None);
    assert_eq!(source.get(&access), None);
    assert_eq!(source.get(&missing), None);
}

#[test]
fn write_failure_restores_target_and_keeps_source_untouched() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new().with_fail_write_on_attempt(2);
    let first = password_entry("first");
    let second = access_entry("second");
    let entries = [first.clone(), second.clone()];
    source
        .write(&first, "first-secret")
        .expect("source first seed should be written");
    source
        .write(&second, "second-secret")
        .expect("source second seed should be written");
    target.seed(&first, "prior-first");

    let commit_calls = Cell::new(0usize);
    let result = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    });

    let message = expect_keychain_error(result);
    assert_eq!(message, MEMORY_WRITE_FAILURE);
    assert_eq!(commit_calls.get(), 0);
    assert_eq!(target.get(&first).as_deref(), Some("prior-first"));
    assert_eq!(target.get(&second), None);
    assert_eq!(source.get(&first).as_deref(), Some("first-secret"));
    assert_eq!(source.get(&second).as_deref(), Some("second-secret"));
}

#[test]
fn read_back_mismatch_restores_target_and_keeps_source_untouched() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new().with_corrupt_read_back();
    let first = password_entry("first");
    let second = access_entry("second");
    let entries = [first.clone(), second.clone()];
    source
        .write(&first, "first-secret")
        .expect("source first seed should be written");
    source
        .write(&second, "second-secret")
        .expect("source second seed should be written");
    target.seed(&first, "prior-first");

    let commit_calls = Cell::new(0usize);
    let result = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    });

    let message = expect_keychain_error(result);
    assert_eq!(message, MIGRATION_COPY_FAILURE);
    assert_eq!(commit_calls.get(), 0);
    assert_eq!(target.get(&first).as_deref(), Some("prior-first"));
    assert_eq!(target.get(&second), None);
    assert_eq!(source.get(&first).as_deref(), Some("first-secret"));
    assert_eq!(source.get(&second).as_deref(), Some("second-secret"));
}

#[test]
fn commit_failure_restores_target_and_keeps_source_untouched() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new();
    let first = password_entry("first");
    let second = access_entry("second");
    let entries = [first.clone(), second.clone()];
    source
        .write(&first, "first-secret")
        .expect("source first seed should be written");
    source
        .write(&second, "second-secret")
        .expect("source second seed should be written");
    target.seed(&first, "prior-first");

    let commit_calls = Cell::new(0usize);
    let result = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Err(DomainError::Keychain(MEMORY_COMMIT_FAILURE.to_string()))
    });

    let message = expect_keychain_error(result);
    assert_eq!(message, MEMORY_COMMIT_FAILURE);
    assert_eq!(commit_calls.get(), 1);
    assert_eq!(target.get(&first).as_deref(), Some("prior-first"));
    assert_eq!(target.get(&second), None);
    assert_eq!(source.get(&first).as_deref(), Some("first-secret"));
    assert_eq!(source.get(&second).as_deref(), Some("second-secret"));
}

#[test]
fn cleanup_delete_failures_are_counted_and_target_keeps_values() {
    let source = MemoryBackend::new().with_fail_delete();
    let target = MemoryBackend::new();
    let first = password_entry("first");
    let second = access_entry("second");
    let entries = [first.clone(), second.clone()];
    source
        .write(&first, "first-secret")
        .expect("source first seed should be written");
    source
        .write(&second, "second-secret")
        .expect("source second seed should be written");

    let commit_calls = Cell::new(0usize);
    let report = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    })
    .expect("migration should succeed with counted cleanup failures");

    assert_eq!(
        report,
        MigrationReport {
            migrated: 2,
            cleanup_failures: 2
        }
    );
    assert_eq!(commit_calls.get(), 1);
    assert_eq!(target.get(&first).as_deref(), Some("first-secret"));
    assert_eq!(target.get(&second).as_deref(), Some("second-secret"));
}

#[test]
fn migration_deletes_stale_destination_value_missing_from_source() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new();
    let fresh = password_entry("fresh");
    let stale = password_entry("stale");
    source
        .write(&fresh, "fresh-secret")
        .expect("source fresh seed should be written");
    target.seed(&stale, "stale-value");
    let entries = [fresh.clone(), stale.clone()];

    let commit_calls = Cell::new(0usize);
    let report = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    })
    .expect("migration should succeed");

    assert_eq!(
        report,
        MigrationReport {
            migrated: 1,
            cleanup_failures: 0
        }
    );
    assert_eq!(commit_calls.get(), 1);
    assert_eq!(target.get(&fresh).as_deref(), Some("fresh-secret"));
    assert_eq!(target.get(&stale), None);
    assert_eq!(source.get(&stale), None);
}

#[test]
fn migration_without_stale_deletion_keeps_target_value_when_source_is_empty() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new();
    let stale = password_entry("stale");
    target.seed(&stale, "stale-value");
    let entries = [stale.clone()];

    let commit_calls = Cell::new(0usize);
    let report = migrate_secrets(&source, &target, &entries, false, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    })
    .expect("migration should succeed");

    assert_eq!(
        report,
        MigrationReport {
            migrated: 0,
            cleanup_failures: 0
        }
    );
    assert_eq!(commit_calls.get(), 1);
    assert_eq!(target.get(&stale).as_deref(), Some("stale-value"));
    assert_eq!(source.get(&stale), None);
}

#[test]
fn write_failure_after_stale_deletion_restores_deleted_value() {
    let source = MemoryBackend::new();
    let target = MemoryBackend::new().with_fail_write_on_attempt(1);
    let stale = password_entry("stale");
    let fresh = access_entry("fresh");
    target.seed(&stale, "stale-value");
    source
        .write(&fresh, "fresh-secret")
        .expect("source fresh seed should be written");
    let entries = [stale.clone(), fresh.clone()];

    let commit_calls = Cell::new(0usize);
    let result = migrate_secrets(&source, &target, &entries, true, || {
        commit_calls.set(commit_calls.get() + 1);
        Ok(())
    });

    let message = expect_keychain_error(result);
    assert_eq!(message, MEMORY_WRITE_FAILURE);
    assert_eq!(commit_calls.get(), 0);
    assert_eq!(target.get(&stale).as_deref(), Some("stale-value"));
    assert_eq!(target.get(&fresh), None);
    assert_eq!(source.get(&stale), None);
    assert_eq!(source.get(&fresh).as_deref(), Some("fresh-secret"));
}
