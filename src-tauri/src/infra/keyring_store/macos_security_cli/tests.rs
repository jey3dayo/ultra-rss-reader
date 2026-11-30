use std::io::{Read, Write};
use std::time::Duration;

fn permission_child() -> (std::process::Child, std::process::ChildStdin) {
    let mut child = std::process::Command::new("/bin/sh")
        .args([
            "-c",
            "printf R; IFS= read -r permission && test \"$permission\" = allow",
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .expect("dummy permission child should start");
    let mut ready = [0];
    child
        .stdout
        .as_mut()
        .expect("dummy child should have a readiness pipe")
        .read_exact(&mut ready)
        .expect("dummy child should signal readiness before the deadline starts");
    assert_eq!(ready, [b'R']);
    let permission = child
        .stdin
        .take()
        .expect("dummy child should have a permission pipe");
    (child, permission)
}

fn release_permission_after(
    mut permission: std::process::ChildStdin,
    delay: Duration,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        writeln!(permission, "allow").expect("dummy child should receive permission");
    })
}

#[test]
fn interactive_lookup_allows_permission_delay_beyond_background_deadline() {
    use crate::infra::keyring_store::CredentialLookupMode;
    let background_timeout = CredentialLookupMode::Background.timeout();
    let interactive_timeout = CredentialLookupMode::Interactive.timeout();
    assert!(
        interactive_timeout > background_timeout,
        "interactive permission budget must exceed the background budget"
    );
    let (background_child, _background_permission) = permission_child();
    let background_error =
        super::wait_for_security_cli_output(background_child, background_timeout)
            .expect_err("background lookup should retain its shorter deadline");
    assert!(background_error.to_string().contains("Timed out"));
    let (interactive_child, interactive_permission) = permission_child();
    let release = release_permission_after(
        interactive_permission,
        background_timeout + Duration::from_millis(25),
    );
    let interactive = super::wait_for_security_cli_output(interactive_child, interactive_timeout);
    release.join().expect("permission release should finish");
    let interactive =
        interactive.expect("interactive lookup should wait long enough for permission success");
    assert!(interactive.status.success());
}

#[test]
fn deadline_reaps_child_and_allows_a_fresh_retry() {
    let (child, _permission) = permission_child();
    let child_id = child.id().to_string();
    let error = super::wait_for_security_cli_output(child, std::time::Duration::from_millis(10))
        .expect_err("deadline should kill and reap the permission child");
    assert!(error.to_string().contains("Timed out"));
    let still_exists = std::process::Command::new("/bin/kill")
        .args(["-0", &child_id])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .expect("dummy child existence check should run");
    assert!(
        !still_exists.success(),
        "deadline must leave no live or unreaped child"
    );
    let (retry_child, retry_permission) = permission_child();
    let release = release_permission_after(retry_permission, Duration::from_secs(1));
    let retry = super::wait_for_security_cli_output(
        retry_child,
        super::super::CredentialLookupMode::Interactive.timeout(),
    );
    release
        .join()
        .expect("retry permission release should finish");
    assert!(retry
        .expect("fresh retry should not inherit the first child's deadline")
        .status
        .success());
}

fn parse(stderr: &str) -> Option<String> {
    super::parse_security_cli_password(stderr.as_bytes()).ok()
}

#[test]
fn parses_quoted_and_hex_password_lines_from_security_g_output() {
    for (stderr, expected) in [
        ("password: \"0x41\"\n", "0x41"),
        ("password: \"c3a9\"\n", "c3a9"),
        (
            "password: \"{\"client_id\":\"x\",\"client_secret\":\"y\"}\"\n",
            "{\"client_id\":\"x\",\"client_secret\":\"y\"}",
        ),
        (
            "keychain: \"/x\"\nversion: 512\npassword: 0x70C3A4737377C3B672642DE38386E382B9E38388  \"p\\303\\244ssw\\303\\266rd-\\343\\203\\206\\343\\202\\271\\343\\203\\210\"\n",
            "pässwörd-テスト",
        ),
        (
            "password: 0x77697468202271756F74652220616E64205C6261636B  \"with \"quote\" and \\134back\"\n",
            "with \"quote\" and \\back",
        ),
        ("password: 0x6162\n", "ab"),
        ("password: \n", ""),
    ] {
        assert_eq!(parse(stderr).as_deref(), Some(expected), "{stderr}");
    }
}

#[test]
fn malformed_security_g_output_fails_without_leaking_stderr() {
    let sentinel = "leak-sentinel";
    for stderr in [
        format!("{sentinel}\n"),
        String::new(),
        format!("password: 0x123 {sentinel}\n"),
        format!("password: 0xZZ {sentinel}\n"),
        format!("password: 0x {sentinel}\n"),
        format!("password: {sentinel}\n"),
        format!("password: \"{sentinel}\n"),
    ] {
        let Err(failure) = super::parse_security_cli_password(stderr.as_bytes()) else {
            panic!("expected parse failure for {stderr:?}");
        };
        let message = format!("{}", failure.into_password_error());
        assert!(!message.contains(sentinel), "{message}");
    }
}

#[test]
fn force_delete_keychain_entry_ignores_cli_timeout() {
    let mut command = std::process::Command::new("sh");
    command.args(["-c", "sleep 1"]);

    super::run_force_delete_keychain_entry(command, Duration::from_millis(10));
}

#[test]
fn cloudflare_access_security_output_distinguishes_absence_and_redacts_failures() {
    use std::os::unix::process::ExitStatusExt;
    let output = |code, stderr: &[u8]| std::process::Output {
        status: std::process::ExitStatus::from_raw(code << 8),
        stdout: vec![],
        stderr: stderr.to_vec(),
    };
    assert_eq!(
        super::decode_credential_output(output(44, b"")).unwrap(),
        None
    );
    assert_eq!(
        super::decode_credential_output(output(0, b"password: \"dummy-json\"\n"))
            .unwrap()
            .as_deref(),
        Some("dummy-json")
    );
    for response in [
        output(36, b"cfast_dummy_secret"),
        output(0, b"cfast_dummy_secret"),
        output(0, b"password: 0xFF\n"),
    ] {
        let error = super::decode_credential_output(response).unwrap_err();
        assert!(!format!("{error:?} {error}").contains("cfast_dummy_secret"));
    }
}

#[test]
fn security_cli_exit_codes_are_not_allowed_never_a_confirmed_cancellation() {
    use super::{CredentialFailure, CredentialFailureCause, CredentialTarget, DomainError};
    use std::os::unix::process::ExitStatusExt;

    // The CLI exit code is the OSStatus truncated to a byte: 128 is -128 (user cancelled)
    // but also any other status that ends in the same byte.
    for code in [36, 128] {
        let error = super::decode_credential_output(std::process::Output {
            status: std::process::ExitStatus::from_raw(code << 8),
            stdout: vec![],
            stderr: vec![],
        })
        .unwrap_err();

        assert!(
            matches!(
                error,
                DomainError::CredentialStore { failure, .. }
                    if failure == CredentialFailure::new(
                        CredentialTarget::CloudflareAccess,
                        CredentialFailureCause::NotAllowed,
                    )
            ),
            "exit {code}"
        );
    }
}
