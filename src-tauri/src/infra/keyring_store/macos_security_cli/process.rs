use super::super::{diagnostics::CredentialKind, CredentialLookupMode};
use super::{log_keyring_read_failure, not_allowed, KeyringReadFailureReason};
use crate::domain::error::{CredentialTarget, DomainError};
use std::time::{Duration, Instant};

const KEYRING_SECURITY_CLI_RETRY_DELAY: Duration = Duration::from_millis(25);

pub(super) fn wait_for_security_cli_output_with_failure(
    mut child: std::process::Child,
    timeout: Duration,
) -> Result<std::process::Output, SecurityCliWaitFailure> {
    let started_at = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => {
                return child
                    .wait_with_output()
                    .map_err(SecurityCliWaitFailure::ReadOutput);
            }
            Ok(None) if started_at.elapsed() >= timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(SecurityCliWaitFailure::Timeout);
            }
            Ok(None) => std::thread::sleep(
                KEYRING_SECURITY_CLI_RETRY_DELAY.min(timeout.saturating_sub(started_at.elapsed())),
            ),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(SecurityCliWaitFailure::Poll(error));
            }
        }
    }
}

pub(super) struct SecurityCliReadOutput {
    pub(super) output: std::process::Output,
    pub(super) elapsed: Duration,
}

pub(super) enum SecurityCliWaitFailure {
    ReadOutput(std::io::Error),
    Timeout,
    Poll(std::io::Error),
}

impl SecurityCliWaitFailure {
    fn reason(&self) -> KeyringReadFailureReason {
        match self {
            Self::ReadOutput(_) => KeyringReadFailureReason::ReadOutput,
            Self::Timeout => KeyringReadFailureReason::Timeout,
            Self::Poll(_) => KeyringReadFailureReason::Poll,
        }
    }

    fn os_error_code(&self) -> Option<i32> {
        match self {
            Self::ReadOutput(error) | Self::Poll(error) => error.raw_os_error(),
            Self::Timeout => None,
        }
    }
}

impl std::fmt::Display for SecurityCliWaitFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::ReadOutput(error) => {
                write!(
                    f,
                    "Failed to read password from macOS Keychain CLI: {error}"
                )
            }
            Self::Timeout => write!(f, "Timed out reading password from macOS Keychain CLI"),
            Self::Poll(error) => {
                write!(f, "Failed to poll macOS Keychain CLI: {error}")
            }
        }
    }
}

pub(super) enum SecurityCliRunFailure {
    Spawn(std::io::Error, Duration),
    Wait(SecurityCliWaitFailure, Duration),
}

impl SecurityCliRunFailure {
    pub(super) fn log(
        &self,
        credential_kind: CredentialKind,
        mode: CredentialLookupMode,
        timeout: Duration,
    ) {
        let (reason, elapsed, os_error_code) = match self {
            Self::Spawn(error, elapsed) => (
                KeyringReadFailureReason::Spawn,
                *elapsed,
                error.raw_os_error(),
            ),
            Self::Wait(failure, elapsed) => (failure.reason(), *elapsed, failure.os_error_code()),
        };
        log_keyring_read_failure(
            credential_kind,
            mode,
            reason,
            elapsed,
            timeout,
            os_error_code,
            None,
        );
    }

    pub(super) fn password_error(self) -> DomainError {
        match self {
            Self::Spawn(error, _) => {
                DomainError::Keychain(format!("Failed to run macOS Keychain CLI: {error}"))
            }
            Self::Wait(failure @ SecurityCliWaitFailure::Timeout, _) => {
                not_allowed(CredentialTarget::Password, failure.to_string())
            }
            Self::Wait(failure, _) => DomainError::Keychain(failure.to_string()),
        }
    }

    pub(super) fn credential_error(self, target: CredentialTarget) -> DomainError {
        match self {
            Self::Spawn(_, _) => DomainError::Keychain("Could not read OS keyring entry".into()),
            Self::Wait(failure @ SecurityCliWaitFailure::Timeout, _) => {
                not_allowed(target, failure.to_string())
            }
            Self::Wait(failure, _) => DomainError::Keychain(failure.to_string()),
        }
    }
}

pub(super) fn run_keyring_read_command(
    mut command: std::process::Command,
    timeout: Duration,
) -> Result<SecurityCliReadOutput, SecurityCliRunFailure> {
    let started_at = Instant::now();
    let child = command
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|error| SecurityCliRunFailure::Spawn(error, started_at.elapsed()))?;
    let output = wait_for_security_cli_output_with_failure(child, timeout)
        .map_err(|failure| SecurityCliRunFailure::Wait(failure, started_at.elapsed()))?;
    Ok(SecurityCliReadOutput {
        output,
        elapsed: started_at.elapsed(),
    })
}
