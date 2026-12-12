use std::fmt::Display;
use std::io::{self, ErrorKind};

use rusqlite::{ffi, ErrorCode};

use super::DomainError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DatabaseErrorKind {
    Locked,
    PermissionDenied,
    FileMoved,
    DiskFull,
    Corrupt,
}

impl DatabaseErrorKind {
    fn from_sqlite(error: &rusqlite::Error) -> Option<Self> {
        if error.sqlite_extended_error_code() == Some(ffi::SQLITE_READONLY_DBMOVED) {
            return Some(Self::FileMoved);
        }

        match error.sqlite_error_code()? {
            ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked => Some(Self::Locked),
            ErrorCode::PermissionDenied | ErrorCode::ReadOnly => Some(Self::PermissionDenied),
            ErrorCode::DiskFull => Some(Self::DiskFull),
            ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase => Some(Self::Corrupt),
            _ => None,
        }
    }

    fn from_io(error: &io::Error) -> Option<Self> {
        match error.kind() {
            ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => {
                Some(Self::PermissionDenied)
            }
            ErrorKind::StorageFull => Some(Self::DiskFull),
            _ => None,
        }
    }
}

impl DomainError {
    fn database_persistence(kind: Option<DatabaseErrorKind>, message: String) -> Self {
        match kind {
            Some(kind) => Self::DatabasePersistence { kind, message },
            None => Self::Persistence(message),
        }
    }

    fn database_migration(kind: Option<DatabaseErrorKind>, message: String) -> Self {
        match kind {
            Some(kind) => Self::DatabaseMigration { kind, message },
            None => Self::Migration(message),
        }
    }

    pub(crate) fn with_database_persistence_context(self, context: impl Display) -> Self {
        let kind = match &self {
            Self::DatabasePersistence { kind, .. } | Self::DatabaseMigration { kind, .. } => {
                Some(*kind)
            }
            _ => None,
        };
        Self::database_persistence(kind, format!("{context}: {self}"))
    }

    pub(crate) fn database_migration_sqlite(context: impl Display, error: rusqlite::Error) -> Self {
        Self::database_migration(
            DatabaseErrorKind::from_sqlite(&error),
            format!("{context}: {error}"),
        )
    }

    pub(crate) fn database_migration_io(context: impl Display, error: io::Error) -> Self {
        Self::database_migration(
            DatabaseErrorKind::from_io(&error),
            format!("{context}: {error}"),
        )
    }
}

impl From<rusqlite::Error> for DomainError {
    fn from(error: rusqlite::Error) -> Self {
        Self::database_persistence(DatabaseErrorKind::from_sqlite(&error), error.to_string())
    }
}
