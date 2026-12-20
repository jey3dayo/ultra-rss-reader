use crate::local_mcp::protocol::{Credential, Failure};
use std::path::Path;

use zeroize::Zeroizing;

use super::{diagnostics::keyring_failure_reason, native_status::keyring_os_status};

#[cfg(all(
    target_os = "macos",
    debug_assertions,
    not(feature = "local-mcp-direct")
))]
mod dev;

#[derive(Clone, Default)]
pub(crate) enum Store {
    #[default]
    System,
    #[cfg(all(
        target_os = "macos",
        debug_assertions,
        not(feature = "local-mcp-direct")
    ))]
    Dev(dev::PairingDirectory),
}

impl Store {
    pub(crate) fn for_app(app_data: &Path, dev_enabled: bool) -> Self {
        #[cfg(all(
            target_os = "macos",
            debug_assertions,
            not(feature = "local-mcp-direct")
        ))]
        if dev_enabled {
            return Self::Dev(dev::PairingDirectory::for_app(app_data));
        }
        let _ = (app_data, dev_enabled);
        Self::System
    }

    pub(crate) fn for_dev_companion(directory: &Path) -> Option<Self> {
        #[cfg(all(
            target_os = "macos",
            debug_assertions,
            not(feature = "local-mcp-direct")
        ))]
        return dev::PairingDirectory::from_client_path(directory).map(Self::Dev);

        #[cfg(not(all(
            target_os = "macos",
            debug_assertions,
            not(feature = "local-mcp-direct")
        )))]
        {
            let _ = directory;
            None
        }
    }

    pub(crate) fn client_args(&self) -> Result<Option<[String; 2]>, Failure> {
        match self {
            Self::System => Ok(None),
            #[cfg(all(
                target_os = "macos",
                debug_assertions,
                not(feature = "local-mcp-direct")
            ))]
            Self::Dev(directory) => Ok(Some([
                "--dev-pairing-dir".to_owned(),
                directory
                    .as_path()
                    .to_str()
                    .ok_or(Failure::Unavailable)?
                    .to_owned(),
            ])),
        }
    }

    pub(crate) fn store(&self, credential: &Credential) -> Result<(), Failure> {
        let password =
            Zeroizing::new(serde_json::to_string(credential).map_err(|_| Failure::Unavailable)?);
        match self {
            Self::System => entry()
                .and_then(|entry| entry.set_password(&password))
                .map_err(|_| Failure::Unavailable),
            #[cfg(all(
                target_os = "macos",
                debug_assertions,
                not(feature = "local-mcp-direct")
            ))]
            Self::Dev(directory) => directory.write(password.as_bytes()),
        }
    }

    pub(crate) fn read(&self) -> Result<Credential, Failure> {
        let password = match self {
            Self::System => Zeroizing::new(
                entry()
                    .and_then(|entry| entry.get_password())
                    .map_err(keyring_read_failure)?
                    .into_bytes(),
            ),
            #[cfg(all(
                target_os = "macos",
                debug_assertions,
                not(feature = "local-mcp-direct")
            ))]
            Self::Dev(directory) => directory.read()?,
        };
        serde_json::from_slice::<Credential>(&password)
            .ok()
            .filter(Credential::is_valid)
            .ok_or_else(|| {
                eprintln!("failure_reason=invalid-pairing");
                Failure::PairingUnavailable
            })
    }

    pub(crate) fn revoke(&self) {
        match self {
            Self::System => {
                if let Ok(entry) = entry() {
                    let _ = entry.delete_credential();
                }
            }
            #[cfg(all(
                target_os = "macos",
                debug_assertions,
                not(feature = "local-mcp-direct")
            ))]
            Self::Dev(directory) => directory.revoke(),
        }
    }
}

#[cfg(feature = "local-mcp-direct")]
const SERVICE: &str = "ultra-rss-reader-local-mcp";
#[cfg(not(feature = "local-mcp-direct"))]
const SERVICE: &str = "ultra-rss-reader-local-mcp-preview";

fn entry() -> keyring::Result<keyring::Entry> {
    keyring::Entry::new(SERVICE, "read-session")
}

fn keyring_read_failure(error: keyring::Error) -> Failure {
    if matches!(error, keyring::Error::NoEntry) {
        return Failure::AppNotRunning;
    }
    let reason = keyring_failure_reason(&error);
    match keyring_os_status(&error) {
        Some(status) => eprintln!("failure_reason={reason} os_status={status}"),
        None => eprintln!("failure_reason={reason}"),
    }
    Failure::PairingUnavailable
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyring_read_failure_has_its_own_code() {
        let error = keyring::Error::PlatformFailure(Box::new(std::io::Error::from(
            std::io::ErrorKind::PermissionDenied,
        )));
        assert_eq!(keyring_read_failure(error).code(), "pairing_unavailable");
    }

    #[test]
    fn missing_keyring_entry_still_reports_app_not_running() {
        assert_eq!(
            keyring_read_failure(keyring::Error::NoEntry).code(),
            "app_not_running"
        );
    }
}
