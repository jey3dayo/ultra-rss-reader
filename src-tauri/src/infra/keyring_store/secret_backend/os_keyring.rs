use super::super::{cloudflare_access, SERVICE};
use super::{credential_kind, SecretEntry, SecretKind};
use crate::domain::error::DomainError;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(not(target_os = "macos"))]
mod other_platforms;

pub(crate) struct OsKeyringBackend;

fn keyring_service(kind: SecretKind) -> &'static str {
    match kind {
        SecretKind::FreshRssPassword => SERVICE,
        SecretKind::CloudflareAccess => cloudflare_access::SERVICE,
    }
}

fn os_keyring_failure(entry: &SecretEntry, step: &str, reason: &str) -> DomainError {
    DomainError::Keychain(format!(
        "OS credential store failed: step={step} service={} credential_kind={} reason={reason}",
        keyring_service(entry.kind),
        credential_kind(entry.kind).label()
    ))
}

#[cfg(test)]
mod tests {
    use super::{os_keyring_failure, SecretEntry, SecretKind};

    #[test]
    fn keyring_failure_identifies_step_and_kind_without_account_or_secret() {
        let entry = SecretEntry {
            kind: SecretKind::FreshRssPassword,
            account_id: "private-account".to_string(),
        };
        let error = os_keyring_failure(&entry, "get-default-keychain", "os-status=-43").to_string();
        assert!(error.contains("step=get-default-keychain service=ultra-rss-reader credential_kind=freshrss-password reason=os-status=-43"));
        assert!(!error.contains("private-account"));
    }
}
