use crate::local_mcp::protocol::{Credential, Failure};
use std::path::Path;

use zeroize::Zeroizing;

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
            Self::System => entry()?
                .set_password(&password)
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
                entry()?
                    .get_password()
                    .map_err(|error| match error {
                        keyring::Error::NoEntry => Failure::AppNotRunning,
                        _ => Failure::AccessDenied,
                    })?
                    .into_bytes(),
            ),
            #[cfg(all(
                target_os = "macos",
                debug_assertions,
                not(feature = "local-mcp-direct")
            ))]
            Self::Dev(directory) => directory.read()?,
        };
        let credential: Credential =
            serde_json::from_slice(&password).map_err(|_| Failure::AccessDenied)?;
        if !credential.is_valid() {
            return Err(Failure::AccessDenied);
        }
        Ok(credential)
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

fn entry() -> Result<keyring::Entry, Failure> {
    keyring::Entry::new(SERVICE, "read-session").map_err(|_| Failure::Unavailable)
}
