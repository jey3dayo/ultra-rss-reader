#[cfg(target_os = "macos")]
use super::dev_store_file::validate_dev_credential_account_id;
#[cfg(target_os = "macos")]
use super::diagnostics::CredentialKind;
#[cfg(any(target_os = "macos", test))]
use super::redaction::redact_diagnostic_text;
#[cfg(any(target_os = "macos", test))]
use super::redaction::redact_stderr_text;
#[cfg(target_os = "macos")]
use crate::domain::error::{
    CredentialFailure, CredentialFailureCause, CredentialTarget, DomainError, DomainResult,
};
#[cfg(target_os = "macos")]
use std::time::Duration;

#[cfg(target_os = "macos")]
mod process;
#[cfg(target_os = "macos")]
use process::run_keyring_read_command;
#[cfg(all(test, target_os = "macos"))]
use process::wait_for_security_cli_output_with_failure;

#[cfg(all(test, target_os = "macos"))]
pub(super) const KEYRING_SECURITY_CLI_TIMEOUT: Duration = Duration::from_secs(5);
#[cfg(target_os = "macos")]
const SECURITY_CLI_PATH: &str = "/usr/bin/security";

/// The CLI reports the OSStatus as its exit code truncated to one byte, so an exit code cannot
/// tell a cancelled prompt from a denied one: it is only ever "not allowed".
#[cfg(target_os = "macos")]
fn not_allowed(target: CredentialTarget, message: String) -> DomainError {
    DomainError::CredentialStore {
        failure: CredentialFailure::new(target, CredentialFailureCause::NotAllowed),
        message,
    }
}

#[cfg(target_os = "macos")]
#[derive(Clone, Copy)]
enum KeyringReadFailureReason {
    Spawn,
    Poll,
    ReadOutput,
    Timeout,
    CliExit,
    InvalidEncoding,
    ParseOutput,
}

#[cfg(target_os = "macos")]
impl KeyringReadFailureReason {
    fn label(self) -> &'static str {
        match self {
            Self::Spawn => "spawn",
            Self::Poll => "poll",
            Self::ReadOutput => "read-output",
            Self::Timeout => "timeout",
            Self::CliExit => "cli-exit",
            Self::InvalidEncoding => "invalid-encoding",
            Self::ParseOutput => "parse-output",
        }
    }
}

#[cfg(target_os = "macos")]
fn log_keyring_read_failure(
    credential_kind: CredentialKind,
    mode: super::CredentialLookupMode,
    failure_reason: KeyringReadFailureReason,
    elapsed: Duration,
    timeout: Duration,
    os_error_code: Option<i32>,
    exit_code: Option<i32>,
) {
    let mode = match mode {
        super::CredentialLookupMode::Background => "background",
        super::CredentialLookupMode::Interactive => "interactive",
    };
    let mut diagnostic = format!(
        "event=keyring-read-failed credential_kind={} mode={} failure_reason={} elapsed_ms={} timeout_ms={}",
        credential_kind.label(),
        mode,
        failure_reason.label(),
        elapsed.as_millis(),
        timeout.as_millis()
    );
    if let Some(code) = os_error_code {
        diagnostic.push_str(&format!(" os_error_code={code}"));
    }
    if let Some(code) = exit_code {
        diagnostic.push_str(&format!(" exit_code={code}"));
    }
    log::warn!(target: "keyring_store::macos_security_cli", "{diagnostic}");
}

#[cfg(test)]
pub(super) fn keyring_force_delete_fallback_warning(status: &str, stderr: &str) -> String {
    format!(
        "keyring force-delete fallback failed status={} stderr={}",
        redact_diagnostic_text(status),
        redact_stderr_text(stderr)
    )
}

#[cfg(all(test, target_os = "macos"))]
fn run_force_delete_keychain_entry(mut command: std::process::Command, timeout: Duration) {
    let child = match command
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            tracing::warn!("keyring force-delete fallback failed to run: {error}");
            return;
        }
    };

    match wait_for_security_cli_output(child, timeout) {
        Ok(output) if output.status.success() => {}
        Ok(output) => tracing::warn!(
            "{}",
            keyring_force_delete_fallback_warning(
                &output.status.to_string(),
                &String::from_utf8_lossy(&output.stderr)
            )
        ),
        Err(error) => tracing::warn!("keyring force-delete fallback failed: {error}"),
    }
}

#[cfg(all(test, target_os = "macos"))]
pub(super) fn wait_for_security_cli_output(
    child: std::process::Child,
    timeout: Duration,
) -> DomainResult<std::process::Output> {
    wait_for_security_cli_output_with_failure(child, timeout)
        .map_err(|failure| DomainError::Keychain(failure.to_string()))
}

#[cfg(target_os = "macos")]
pub(super) fn get_password_from_security_cli(
    account_id: &str,
    mode: super::CredentialLookupMode,
) -> DomainResult<String> {
    if mode == super::CredentialLookupMode::Background {
        return Err(super::session_cache::needs_auth());
    }
    read_password_from_security_cli_command(
        std::process::Command::new(SECURITY_CLI_PATH),
        super::SERVICE,
        account_id,
        mode,
        mode.timeout(),
    )
}

#[cfg(target_os = "macos")]
fn read_password_from_security_cli_command(
    mut command: std::process::Command,
    service: &str,
    account_id: &str,
    mode: super::CredentialLookupMode,
    timeout: Duration,
) -> DomainResult<String> {
    validate_dev_credential_account_id(account_id)?;
    command.args([
        "find-generic-password",
        "-s",
        service,
        "-a",
        account_id,
        "-g",
    ]);
    let output = run_keyring_read_command(command, timeout).map_err(|failure| {
        failure.log(CredentialKind::FreshRssPassword, mode, timeout);
        failure.password_error()
    })?;

    if output.output.status.success() {
        let password = parse_security_cli_password(&output.output.stderr).map_err(|failure| {
            log_keyring_read_failure(
                CredentialKind::FreshRssPassword,
                mode,
                failure.reason(),
                output.elapsed,
                timeout,
                None,
                None,
            );
            failure.into_password_error()
        })?;
        if password.is_empty() {
            return Err(super::missing_password_error());
        }
        return Ok(password);
    }

    if output.output.status.code() == Some(ERR_SEC_ITEM_NOT_FOUND_EXIT_CODE) {
        return Err(super::missing_password_error());
    }
    log_keyring_read_failure(
        CredentialKind::FreshRssPassword,
        mode,
        KeyringReadFailureReason::CliExit,
        output.elapsed,
        timeout,
        None,
        output.output.status.code(),
    );
    Err(not_allowed(
        CredentialTarget::Password,
        format!(
            "macOS Keychain CLI failed status={} stderr={}",
            redact_diagnostic_text(&output.output.status.to_string()),
            redact_stderr_text(&String::from_utf8_lossy(&output.output.stderr))
        ),
    ))
}

#[cfg(target_os = "macos")]
pub(super) fn get_credential_from_security_cli(
    credential_kind: CredentialKind,
    service: &str,
    account_id: &str,
    mode: super::CredentialLookupMode,
) -> DomainResult<Option<String>> {
    if mode == super::CredentialLookupMode::Background {
        return Err(super::session_cache::needs_auth());
    }
    read_credential_from_security_cli_command(
        std::process::Command::new(SECURITY_CLI_PATH),
        credential_kind,
        service,
        account_id,
        mode,
        mode.timeout(),
    )
}

#[cfg(target_os = "macos")]
fn read_credential_from_security_cli_command(
    mut command: std::process::Command,
    credential_kind: CredentialKind,
    service: &str,
    account_id: &str,
    mode: super::CredentialLookupMode,
    timeout: Duration,
) -> DomainResult<Option<String>> {
    command.args([
        "find-generic-password",
        "-s",
        service,
        "-a",
        account_id,
        "-g",
    ]);
    let output = run_keyring_read_command(command, timeout).map_err(|failure| {
        failure.log(credential_kind, mode, timeout);
        match credential_kind.target() {
            Some(target) => failure.credential_error(target),
            None => DomainError::Keychain("Failed to read credential from OS keyring".into()),
        }
    })?;
    decode_credential_output_with_failure(output.output).map_err(|failure| {
        log_keyring_read_failure(
            credential_kind,
            mode,
            failure.reason(),
            output.elapsed,
            timeout,
            None,
            failure.exit_code(),
        );
        match credential_kind.target() {
            Some(target) => failure.into_domain_error(target),
            None => DomainError::Keychain("Failed to read credential from OS keyring".into()),
        }
    })
}

#[cfg(all(test, target_os = "macos"))]
fn decode_credential_output(output: std::process::Output) -> DomainResult<Option<String>> {
    decode_credential_output_with_failure(output)
        .map_err(|failure| failure.into_domain_error(CredentialTarget::CloudflareAccess))
}

#[cfg(target_os = "macos")]
fn decode_credential_output_with_failure(
    output: std::process::Output,
) -> Result<Option<String>, CredentialOutputFailure> {
    if output.status.success() {
        return parse_security_cli_password(&output.stderr)
            .map(Some)
            .map_err(CredentialOutputFailure::from);
    }
    if output.status.code() == Some(ERR_SEC_ITEM_NOT_FOUND_EXIT_CODE) {
        return Ok(None);
    }
    Err(CredentialOutputFailure::CliExit(output.status.code()))
}

#[cfg(target_os = "macos")]
const ERR_SEC_ITEM_NOT_FOUND_EXIT_CODE: i32 = 44;

#[cfg(target_os = "macos")]
enum PasswordParseFailure {
    Unparseable,
    InvalidEncoding,
}

#[cfg(target_os = "macos")]
impl PasswordParseFailure {
    fn reason(&self) -> KeyringReadFailureReason {
        match self {
            Self::Unparseable => KeyringReadFailureReason::ParseOutput,
            Self::InvalidEncoding => KeyringReadFailureReason::InvalidEncoding,
        }
    }

    fn into_password_error(self) -> DomainError {
        DomainError::Keychain(
            match self {
                Self::Unparseable => "Failed to parse password from macOS Keychain CLI output",
                Self::InvalidEncoding => "Failed to decode password from macOS Keychain CLI",
            }
            .into(),
        )
    }
}

/// Parses the `password:` line that `security -g` writes to stderr. `-w` is not
/// used because it prints non-ASCII or backslash-containing values as bare hex.
/// Errors carry no output bytes because the line holds the secret.
#[cfg(target_os = "macos")]
fn parse_security_cli_password(stderr: &[u8]) -> Result<String, PasswordParseFailure> {
    let remainder = stderr
        .split(|byte| *byte == b'\n')
        .find_map(|line| line.strip_prefix(b"password:"))
        .ok_or(PasswordParseFailure::Unparseable)?;
    let remainder = remainder.strip_prefix(b" ").unwrap_or(remainder);
    let bytes = match remainder.first() {
        None => Vec::new(),
        Some(b'"') => {
            let end = remainder
                .iter()
                .rposition(|byte| *byte == b'"')
                .filter(|end| *end > 0)
                .ok_or(PasswordParseFailure::Unparseable)?;
            remainder[1..end].to_vec()
        }
        Some(_) => decode_hex_password(remainder)?,
    };
    String::from_utf8(bytes).map_err(|_| PasswordParseFailure::InvalidEncoding)
}

#[cfg(target_os = "macos")]
fn decode_hex_password(remainder: &[u8]) -> Result<Vec<u8>, PasswordParseFailure> {
    let digits = remainder
        .strip_prefix(b"0x")
        .ok_or(PasswordParseFailure::Unparseable)?;
    let digits = digits
        .split(|byte| byte.is_ascii_whitespace())
        .next()
        .unwrap_or_default();
    if digits.is_empty() || digits.len() % 2 != 0 {
        return Err(PasswordParseFailure::Unparseable);
    }
    let (pairs, _) = digits.as_chunks::<2>();
    pairs
        .iter()
        .map(|pair| {
            let high = hex_digit_value(pair[0])?;
            let low = hex_digit_value(pair[1])?;
            Ok(high << 4 | low)
        })
        .collect()
}

#[cfg(target_os = "macos")]
fn hex_digit_value(digit: u8) -> Result<u8, PasswordParseFailure> {
    char::from(digit)
        .to_digit(16)
        .and_then(|value| u8::try_from(value).ok())
        .ok_or(PasswordParseFailure::Unparseable)
}

#[cfg(target_os = "macos")]
enum CredentialOutputFailure {
    InvalidEncoding,
    ParseOutput,
    CliExit(Option<i32>),
}

#[cfg(target_os = "macos")]
impl From<PasswordParseFailure> for CredentialOutputFailure {
    fn from(failure: PasswordParseFailure) -> Self {
        match failure {
            PasswordParseFailure::Unparseable => Self::ParseOutput,
            PasswordParseFailure::InvalidEncoding => Self::InvalidEncoding,
        }
    }
}

#[cfg(target_os = "macos")]
impl CredentialOutputFailure {
    fn reason(&self) -> KeyringReadFailureReason {
        match self {
            Self::InvalidEncoding => KeyringReadFailureReason::InvalidEncoding,
            Self::ParseOutput => KeyringReadFailureReason::ParseOutput,
            Self::CliExit(_) => KeyringReadFailureReason::CliExit,
        }
    }

    fn exit_code(&self) -> Option<i32> {
        match self {
            Self::InvalidEncoding | Self::ParseOutput => None,
            Self::CliExit(code) => *code,
        }
    }

    fn into_domain_error(self, target: CredentialTarget) -> DomainError {
        match self {
            Self::InvalidEncoding => {
                DomainError::Keychain("Invalid OS keyring entry encoding".into())
            }
            Self::ParseOutput => {
                DomainError::Keychain("Failed to parse OS keyring entry output".into())
            }
            Self::CliExit(_) => not_allowed(
                target,
                "Could not read OS keyring entry. Allow keyring access and try again.".into(),
            ),
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests;

#[cfg(all(test, target_os = "macos"))]
#[path = "macos_security_cli_diagnostics_tests.rs"]
mod diagnostics_tests;

#[cfg(all(test, target_os = "macos"))]
#[path = "macos_security_cli_real_keychain_tests.rs"]
mod real_keychain_tests;
