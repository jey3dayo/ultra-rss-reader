use zeroize::Zeroizing;

use super::{credential_kind, SecretBackend, SecretEntry};
use crate::domain::error::{DomainError, DomainResult};

#[cfg(test)]
mod tests;

const MIGRATION_COPY_FAILURE: &str =
    "Failed to copy credentials to the new storage. Nothing was changed.";

struct PlannedChange {
    entry: SecretEntry,
    source_value: Option<Zeroizing<String>>,
    target_snapshot: Option<Zeroizing<String>>,
}

fn rollback_target_changes(to: &dyn SecretBackend, changes: &[PlannedChange], indices: &[usize]) {
    for &index in indices {
        let change = &changes[index];
        let result = match &change.target_snapshot {
            Some(snapshot) => to.write(&change.entry, snapshot),
            None => to.delete(&change.entry),
        };
        if let Err(error) = result {
            tracing::warn!(
                "event=secret-migration-rollback-failed op=restore credential_kind={} error={error}",
                credential_kind(change.entry.kind).label()
            );
        }
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct MigrationReport {
    pub(crate) migrated: usize,
    pub(crate) cleanup_failures: usize,
}

pub(crate) fn migrate_secrets(
    from: &dyn SecretBackend,
    to: &dyn SecretBackend,
    entries: &[SecretEntry],
    delete_stale_target: bool,
    commit: impl FnOnce() -> DomainResult<()>,
) -> DomainResult<MigrationReport> {
    let mut plan: Vec<PlannedChange> = Vec::with_capacity(entries.len());
    for entry in entries {
        let source_value = from.read(entry)?.map(Zeroizing::new);
        let target_snapshot = to.read(entry)?.map(Zeroizing::new);
        match source_value {
            Some(value) => plan.push(PlannedChange {
                entry: entry.clone(),
                source_value: Some(value),
                target_snapshot,
            }),
            None if target_snapshot.is_some() && delete_stale_target => plan.push(PlannedChange {
                entry: entry.clone(),
                source_value: None,
                target_snapshot,
            }),
            None => {}
        }
    }

    let mut applied: Vec<usize> = Vec::new();
    for (index, change) in plan.iter().enumerate() {
        let outcome = match &change.source_value {
            Some(value) => {
                if let Err(error) = to.write(&change.entry, value) {
                    applied.push(index);
                    Err(error)
                } else {
                    applied.push(index);
                    match to.read(&change.entry) {
                        Ok(read_back) if read_back.as_deref() == Some(value.as_str()) => Ok(()),
                        Ok(_) => Err(DomainError::Keychain(MIGRATION_COPY_FAILURE.to_string())),
                        Err(error) => Err(error),
                    }
                }
            }
            None => {
                if let Err(error) = to.delete(&change.entry) {
                    applied.push(index);
                    Err(error)
                } else {
                    applied.push(index);
                    match to.read(&change.entry) {
                        Ok(None) => Ok(()),
                        Ok(_) => Err(DomainError::Keychain(MIGRATION_COPY_FAILURE.to_string())),
                        Err(error) => Err(error),
                    }
                }
            }
        };
        if let Err(error) = outcome {
            rollback_target_changes(to, &plan, &applied);
            return Err(error);
        }
    }

    if let Err(error) = commit() {
        let all: Vec<usize> = (0..plan.len()).collect();
        rollback_target_changes(to, &plan, &all);
        return Err(error);
    }

    let mut cleanup_failures = 0;
    for change in &plan {
        if change.source_value.is_some() && from.delete(&change.entry).is_err() {
            cleanup_failures += 1;
            tracing::warn!(
                "event=secret-migration-cleanup-failed credential_kind={}",
                credential_kind(change.entry.kind).label()
            );
        }
    }

    Ok(MigrationReport {
        migrated: plan
            .iter()
            .filter(|change| change.source_value.is_some())
            .count(),
        cleanup_failures,
    })
}
