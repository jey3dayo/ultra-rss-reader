use crate::local_mcp::protocol::{Credential, Failure};
use zeroize::Zeroizing;

#[cfg(feature = "local-mcp-direct")]
const SERVICE: &str = "ultra-rss-reader-local-mcp";
#[cfg(not(feature = "local-mcp-direct"))]
const SERVICE: &str = "ultra-rss-reader-local-mcp-preview";

fn entry() -> Result<keyring::Entry, Failure> {
    keyring::Entry::new(SERVICE, "read-session").map_err(|_| Failure::Unavailable)
}

pub(crate) fn store(credential: &Credential) -> Result<(), Failure> {
    let password =
        Zeroizing::new(serde_json::to_string(credential).map_err(|_| Failure::Unavailable)?);
    entry()?
        .set_password(&password)
        .map_err(|_| Failure::Unavailable)
}

pub(crate) fn read() -> Result<Credential, Failure> {
    let password = Zeroizing::new(entry()?.get_password().map_err(|error| match error {
        keyring::Error::NoEntry => Failure::AppNotRunning,
        _ => Failure::AccessDenied,
    })?);
    let credential: Credential =
        serde_json::from_str(&password).map_err(|_| Failure::AccessDenied)?;
    if !credential.is_valid() {
        return Err(Failure::AccessDenied);
    }
    Ok(credential)
}

pub(crate) fn revoke() {
    if let Ok(entry) = entry() {
        let _ = entry.delete_credential();
    }
}
