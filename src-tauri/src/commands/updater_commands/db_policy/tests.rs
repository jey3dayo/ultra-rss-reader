use super::*;

const VERSION: &str = "0.99.1";
const INSTALLED: i32 = 37;
const ARTIFACT: &[u8] = b"synthetic MSI package";
const SIGNATURE: &str = "fixture updater signature";

fn windows_policy(schema: i32) -> (Vec<u8>, Url) {
    let names = installer_names(VERSION, "windows-x86_64").unwrap();
    let url = Url::parse(&tag_asset(VERSION, &names[0])).unwrap();
    let bytes = serde_json::to_vec(&serde_json::json!({
        "format": FORMAT,
        "version": VERSION,
        "platform": "windows-x86_64",
        "db_schema": schema,
        "artifacts": [
            { "name": &names[0], "sha256": hash(ARTIFACT), "signature_sha256": hash(SIGNATURE.as_bytes()) },
            { "name": &names[1], "sha256": hash(b"synthetic NSIS package"), "signature_sha256": hash(b"nsis signature") }
        ]
    }))
    .unwrap();
    (bytes, url)
}

#[test]
fn migration_install_requires_consent_for_actual_schema_and_exact_package() {
    let (bytes, url) = windows_policy(38);
    let verified = match_policy(&bytes, VERSION, "windows-x86_64", SIGNATURE, &url).unwrap();
    assert!(verified.requires_confirmation(INSTALLED).unwrap());
    assert!(verified.authorize_install(INSTALLED, None).is_err());
    assert!(verified
        .authorize_install(INSTALLED - 1, Some(INSTALLED))
        .is_err());
    assert!(verified.verify_artifact(b"wrong package".to_vec()).is_err());
    assert!(verified.verify_artifact(ARTIFACT.to_vec()).is_ok());
    assert!(verified
        .authorize_install(INSTALLED, Some(INSTALLED))
        .is_ok());
}

#[test]
fn same_schema_does_not_require_consent_and_older_schema_cannot_install() {
    let (bytes, url) = windows_policy(INSTALLED);
    let verified = match_policy(&bytes, VERSION, "windows-x86_64", SIGNATURE, &url).unwrap();
    assert!(!verified.requires_confirmation(INSTALLED).unwrap());
    assert!(verified.authorize_install(INSTALLED, None).is_ok());
    assert!(verified
        .authorize_install(INSTALLED + 1, Some(INSTALLED + 1))
        .is_err());
}

#[test]
fn policy_cannot_approve_another_version_platform_signature_or_destination() {
    let (bytes, url) = windows_policy(INSTALLED);
    assert!(match_policy(&bytes, "0.99.2", "windows-x86_64", SIGNATURE, &url).is_err());
    assert!(match_policy(&bytes, VERSION, "darwin-aarch64", SIGNATURE, &url).is_err());
    assert!(match_policy(&bytes, VERSION, "windows-x86_64", "other signature", &url).is_err());
    let url = Url::parse("https://example.com/another-download").unwrap();
    assert!(match_policy(&bytes, VERSION, "windows-x86_64", SIGNATURE, &url).is_err());
}

#[test]
fn macos_policy_matches_only_its_signed_archive() {
    let platform = "darwin-aarch64";
    let name = &installer_names(VERSION, platform).unwrap()[0];
    let bytes = serde_json::to_vec(&serde_json::json!({
        "format": FORMAT,
        "version": VERSION,
        "platform": platform,
        "db_schema": 38,
        "artifacts": [{
            "name": name,
            "sha256": hash(b"archive"),
            "signature_sha256": hash(b"archive signature")
        }]
    }))
    .unwrap();
    let url = Url::parse(&tag_asset(VERSION, name)).unwrap();
    let verified = match_policy(&bytes, VERSION, platform, "archive signature", &url).unwrap();
    assert!(verified.authorize_install(INSTALLED, None).is_err());
    assert!(verified
        .authorize_install(INSTALLED, Some(INSTALLED))
        .is_ok());
}
