#[cfg(target_os = "macos")]
use super::session_cache;
#[cfg(target_os = "macos")]
use super::uses_dev_credential_store;
#[cfg(target_os = "macos")]
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CredentialLookupMode {
    Background,
    Interactive,
}

impl CredentialLookupMode {
    pub(crate) fn user_sync_mode(is_macos: bool, uses_file_store: bool, has_lease: bool) -> Self {
        if !is_macos {
            return Self::Interactive;
        }
        if uses_file_store || has_lease {
            Self::Background
        } else {
            Self::Interactive
        }
    }

    pub(crate) fn for_user_sync(account_id: &str) -> Self {
        #[cfg(target_os = "macos")]
        {
            Self::user_sync_mode(
                cfg!(target_os = "macos"),
                uses_dev_credential_store(),
                session_cache::has_lease(account_id),
            )
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = account_id;
            Self::user_sync_mode(cfg!(target_os = "macos"), false, false)
        }
    }

    /// Startup sync reads the credential store only on macOS; other targets keep Background.
    pub(crate) fn startup_sync_mode(
        is_macos: bool,
        uses_file_store: bool,
        has_lease: bool,
    ) -> Self {
        if is_macos {
            Self::user_sync_mode(is_macos, uses_file_store, has_lease)
        } else {
            Self::Background
        }
    }

    pub(crate) fn for_startup_sync(account_id: &str) -> Self {
        #[cfg(target_os = "macos")]
        {
            Self::startup_sync_mode(
                cfg!(target_os = "macos"),
                uses_dev_credential_store(),
                session_cache::has_lease(account_id),
            )
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = account_id;
            Self::startup_sync_mode(cfg!(target_os = "macos"), false, false)
        }
    }

    #[cfg(target_os = "macos")]
    pub(crate) fn timeout(self) -> Duration {
        match self {
            Self::Background => Duration::from_secs(5),
            Self::Interactive => Duration::from_secs(60),
        }
    }
}
