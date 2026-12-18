use super::*;

#[test]
fn release_bundle_identifier_contract_matches_app_data_migration_policy() {
    let tauri_config = include_str!("../../tauri.conf.json");
    let release_tauri_config = include_str!("../../tauri.release.conf.json");
    let release_manual =
        collapse_whitespace(include_str!("../../../docs/release-manual-verification.md"));

    assert!(tauri_config.contains("\"identifier\": \"com.jey3dayo.ultra-rss-reader\""));
    assert!(release_tauri_config.contains("\"identifier\": \"com.jey3dayo.ultra-rss-reader\""));
    assert!(release_manual.contains("Keep the release bundle identifier stable"));
    assert!(release_manual.contains("No automatic app data directory rename"));
    assert!(release_manual.contains("OS keyring credentials may need user re-entry"));
}
