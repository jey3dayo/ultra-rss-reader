use std::time::Duration;

use reqwest::header::ACCEPT;
use reqwest::{redirect, Client, StatusCode};
use serde::Deserialize;

use super::policy::{is_prerelease_version, parse_semantic_version_parts};
use crate::commands::dto::{AppError, ReleaseNotesDto};

const RELEASE_TAGS_ENDPOINT: &str =
    "https://api.github.com/repos/jey3dayo/ultra-rss-reader/releases/tags";

#[derive(Deserialize)]
struct GitHubRelease {
    body: Option<String>,
}

pub(super) async fn fetch_release_notes(version: &str) -> Result<ReleaseNotesDto, AppError> {
    let core = version.split_once('+').map_or(version, |(core, _)| core);
    if version.len() > 128
        || parse_semantic_version_parts(version).is_none()
        || is_prerelease_version(core)
    {
        return Err(AppError::UserVisible {
            message: "Invalid release version".to_owned(),
        });
    }

    let client = Client::builder()
        .user_agent("Ultra RSS Reader")
        .https_only(true)
        .redirect(redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(release_request_error)?;
    let response = client
        .get(format!("{RELEASE_TAGS_ENDPOINT}/v{version}"))
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(release_request_error)?;

    match response.status() {
        StatusCode::NOT_FOUND => Ok(ReleaseNotesDto { body: None }),
        status if status.is_success() => {
            let release = response
                .json::<GitHubRelease>()
                .await
                .map_err(release_request_error)?;
            Ok(ReleaseNotesDto { body: release.body })
        }
        status => Err(AppError::UserVisible {
            message: format!("GitHub release request returned {status}"),
        }),
    }
}

fn release_request_error(error: reqwest::Error) -> AppError {
    if error.is_connect() || error.is_timeout() || error.is_body() {
        return AppError::Retryable {
            message: "Network error: could not reach GitHub for release notes".to_owned(),
        };
    }
    AppError::UserVisible {
        message: "Could not read release notes from GitHub".to_owned(),
    }
}
