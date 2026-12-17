use std::{cmp::Ordering, time::Duration};

use reqwest::{Client, Url};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::Update;

use super::super::dto::AppError;
use super::super::{try_lock_db, AppState};
use super::policy::parse_semantic_version_parts;
use crate::infra::db::migration::read_schema_version;

const FORMAT: &str = "urr-db-update-policy/v1";
const REPOSITORY: &str = "jey3dayo/ultra-rss-reader";
const MAX_POLICY_BYTES: usize = 8_192;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Policy {
    format: String,
    version: String,
    platform: String,
    db_schema: i32,
    artifacts: Vec<Artifact>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Artifact {
    name: String,
    sha256: String,
    signature_sha256: String,
}

#[derive(PartialEq, Eq)]
pub(super) struct VerifiedDbUpdate {
    pub(super) schema: i32,
    artifact_hash: String,
}

pub(super) struct VerifiedPackage(Vec<u8>);

impl AsRef<[u8]> for VerifiedPackage {
    fn as_ref(&self) -> &[u8] {
        &self.0
    }
}

pub(super) fn unavailable() -> AppError {
    AppError::Retryable {
        message: "Update safety information could not be verified".to_owned(),
    }
}

fn tag_asset(version: &str, asset: &str) -> String {
    format!("https://github.com/{REPOSITORY}/releases/download/v{version}/{asset}")
}

fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

fn is_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn installer_names(version: &str, platform: &str) -> Option<Vec<String>> {
    match platform {
        "darwin-aarch64" => Some(vec![format!(
            "Ultra.RSS.Reader_{version}_aarch64.app.tar.gz"
        )]),
        "windows-x86_64" => Some(vec![
            format!("Ultra.RSS.Reader_{version}_x64_en-US.msi"),
            format!("Ultra.RSS.Reader_{version}_x64-setup.exe"),
        ]),
        _ => None,
    }
}

fn valid_installer_url(url: &Url, version: &str, name: &str) -> bool {
    if url.as_str() == tag_asset(version, name) {
        return true;
    }
    url.as_str()
        .strip_prefix(&format!(
            "https://api.github.com/repos/{REPOSITORY}/releases/assets/"
        ))
        .is_some_and(|id| !id.is_empty() && id.bytes().all(|char| char.is_ascii_digit()))
}

fn match_policy(
    bytes: &[u8],
    version: &str,
    platform: &str,
    artifact_signature: &str,
    download_url: &Url,
) -> Result<VerifiedDbUpdate, AppError> {
    let policy: Policy = serde_json::from_slice(bytes).map_err(|_| unavailable())?;
    let names = installer_names(version, platform).ok_or_else(unavailable)?;
    if policy.format != FORMAT
        || policy.version != version
        || policy.platform != platform
        || policy.db_schema <= 0
        || policy.artifacts.len() != names.len()
        || !names
            .iter()
            .zip(&policy.artifacts)
            .all(|(expected, artifact)| {
                expected == &artifact.name
                    && is_hash(&artifact.sha256)
                    && is_hash(&artifact.signature_sha256)
            })
    {
        return Err(unavailable());
    }
    let actual_signature = hash(artifact_signature.trim().as_bytes());
    let mut candidates = policy
        .artifacts
        .into_iter()
        .filter(|artifact| artifact.signature_sha256 == actual_signature);
    let artifact = candidates.next().ok_or_else(unavailable)?;
    if candidates.next().is_some() || !valid_installer_url(download_url, version, &artifact.name) {
        return Err(unavailable());
    }
    Ok(VerifiedDbUpdate {
        schema: policy.db_schema,
        artifact_hash: artifact.sha256,
    })
}

async fn small_asset(client: &Client, url: String) -> Result<Vec<u8>, AppError> {
    let response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| unavailable())?;
    if response
        .content_length()
        .is_some_and(|size| size > MAX_POLICY_BYTES as u64)
    {
        return Err(unavailable());
    }
    let mut response = response;
    let mut content = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| unavailable())? {
        if MAX_POLICY_BYTES.saturating_sub(content.len()) < chunk.len() {
            return Err(unavailable());
        }
        content.extend_from_slice(&chunk);
    }
    Ok(content)
}

pub(super) async fn fetch_verified_policy(update: &Update) -> Result<VerifiedDbUpdate, AppError> {
    if parse_semantic_version_parts(&update.version).is_none() {
        return Err(unavailable());
    }
    let platform = format!("{}-{}", update.target, std::env::consts::ARCH);
    if installer_names(&update.version, &platform).is_none() {
        return Err(unavailable());
    }
    let name = format!("db-update-policy-{platform}.json");
    let client = Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let url = attempt.url();
            if attempt.previous().len() >= 4
                || url.scheme() != "https"
                || !matches!(
                    url.host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                    )
                )
            {
                attempt.error("Invalid update policy asset redirect")
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|_| unavailable())?;
    let (policy, signature) = tokio::try_join!(
        small_asset(&client, tag_asset(&update.version, &name)),
        small_asset(&client, tag_asset(&update.version, &format!("{name}.sig"))),
    )?;
    let mut verifier = update.clone();
    verifier.signature = String::from_utf8(signature)
        .map_err(|_| unavailable())?
        .trim()
        .to_owned();
    verifier.verify(&policy).map_err(|_| unavailable())?;
    match_policy(
        &policy,
        &update.version,
        &platform,
        &update.signature,
        &update.download_url,
    )
}

pub(super) fn current_schema(state: &AppState) -> Result<i32, AppError> {
    let db = try_lock_db(&state.db)?;
    read_schema_version(db.reader()).map_err(|_| unavailable())
}

impl VerifiedDbUpdate {
    pub(super) fn requires_confirmation(&self, current_schema: i32) -> Result<bool, AppError> {
        match self.schema.cmp(&current_schema) {
            Ordering::Greater => Ok(true),
            Ordering::Equal => Ok(false),
            Ordering::Less => Err(unavailable()),
        }
    }

    pub(super) fn verify_artifact(&self, bytes: Vec<u8>) -> Result<VerifiedPackage, AppError> {
        if hash(&bytes) != self.artifact_hash {
            return Err(unavailable());
        }
        Ok(VerifiedPackage(bytes))
    }

    pub(super) fn authorize_install(
        &self,
        current_schema: i32,
        consent_schema: Option<i32>,
    ) -> Result<(), AppError> {
        if self.requires_confirmation(current_schema)? && consent_schema != Some(current_schema) {
            return Err(unavailable());
        }
        Ok(())
    }
}

pub(super) async fn confirm_database_update(
    app: &AppHandle,
    language: &str,
    version: &str,
    current_schema: i32,
    target_schema: i32,
) -> bool {
    let (title, message, approve, cancel) = if language == "ja" {
        (
            "データベースを更新しますか？",
            format!(
                "v{version} に更新すると、データベースは v{current_schema} から v{target_schema} に移行します。\n\n更新後のデータベースは現在のアプリでは開けません。元の版に戻すには、更新前の互換性のあるバックアップが必要です。"
            ),
            "更新する",
            "今は更新しない",
        )
    } else {
        (
            "Update the database?",
            format!(
                "Updating to v{version} migrates the database from v{current_schema} to v{target_schema}.\n\nThis version of the app cannot open the updated database. To go back, you need a compatible backup from before the update."
            ),
            "Update",
            "Not Now",
        )
    };
    let (sender, receiver) = tokio::sync::oneshot::channel();
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            approve.into(),
            cancel.into(),
        ))
        .show(move |confirmed| {
            let _ = sender.send(confirmed);
        });
    receiver.await.unwrap_or(false)
}

#[cfg(test)]
mod tests;
