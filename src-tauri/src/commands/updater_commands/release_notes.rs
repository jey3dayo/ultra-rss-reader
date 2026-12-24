use std::time::Duration;

use reqwest::header::{ACCEPT, LINK};
use reqwest::{redirect, Client, Response, StatusCode};
use serde::{de::DeserializeOwned, Deserialize};

use super::policy::{is_prerelease_version, parse_semantic_version_parts};
use crate::commands::dto::{AppError, ReleaseHistoryDto, ReleaseHistoryEntryDto, ReleaseNotesDto};
use crate::domain::error::DomainError;
use crate::infra::provider::http_defaults::response_bytes_with_decoded_cap;

const RELEASES_ENDPOINT: &str = "https://api.github.com/repos/jey3dayo/ultra-rss-reader/releases";
const RELEASE_RESPONSE_MAX_BYTES: u64 = 512 * 1024;
const LAST_PAGE: u32 = 100;

#[derive(Deserialize)]
struct GitHubRelease {
    body: Option<String>,
}

#[derive(Deserialize)]
struct GitHubHistoryEntry {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    body: Option<String>,
}

fn stable_version(version: &str) -> bool {
    let core = version.split_once('+').map_or(version, |(core, _)| core);
    version.len() <= 128
        && parse_semantic_version_parts(version).is_some()
        && !is_prerelease_version(core)
}

async fn request_release(url: String) -> Result<Response, AppError> {
    Client::builder()
        .user_agent("Ultra RSS Reader")
        .https_only(true)
        .redirect(redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(release_request_error)?
        .get(url)
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(release_request_error)
}

async fn read_json<T: DeserializeOwned>(response: Response) -> Result<T, AppError> {
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::UserVisible {
            message: format!("GitHub release request returned {status}"),
        });
    }
    let body = response_bytes_with_decoded_cap(
        response,
        RELEASE_RESPONSE_MAX_BYTES,
        || DomainError::Validation("GitHub release response is too large".to_owned()),
        |_| DomainError::Network("could not read GitHub release notes".to_owned()),
    )
    .await?;
    serde_json::from_slice(&body).map_err(|_| AppError::UserVisible {
        message: "Could not read release notes from GitHub".to_owned(),
    })
}

pub(super) async fn fetch_release_notes(version: &str) -> Result<ReleaseNotesDto, AppError> {
    if !stable_version(version) {
        return Err(AppError::UserVisible {
            message: "Invalid release version".to_owned(),
        });
    }
    let response = request_release(format!("{RELEASES_ENDPOINT}/tags/v{version}")).await?;
    read_release_response(response).await
}

async fn read_release_response(response: Response) -> Result<ReleaseNotesDto, AppError> {
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(ReleaseNotesDto { body: None });
    }
    let release: GitHubRelease = read_json(response).await?;
    Ok(ReleaseNotesDto { body: release.body })
}

pub(super) async fn fetch_release_history(page: u32) -> Result<ReleaseHistoryDto, AppError> {
    if !(1..=LAST_PAGE).contains(&page) {
        return Err(AppError::UserVisible {
            message: "Invalid release history page".to_owned(),
        });
    }
    let response = request_release(format!("{RELEASES_ENDPOINT}?per_page=5&page={page}")).await?;
    read_history_response(response, page).await
}

async fn read_history_response(
    response: Response,
    page: u32,
) -> Result<ReleaseHistoryDto, AppError> {
    let has_more = page < LAST_PAGE
        && response
            .headers()
            .get(LINK)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|link| link.contains("rel=\"next\""));
    let entries: Vec<GitHubHistoryEntry> = read_json(response).await?;
    let releases = entries
        .into_iter()
        .filter(|entry| !entry.draft && !entry.prerelease)
        .filter_map(|entry| {
            let version = entry.tag_name.strip_prefix('v')?;
            stable_version(version).then(|| ReleaseHistoryEntryDto {
                version: version.to_owned(),
                body: entry.body,
            })
        })
        .collect();
    Ok(ReleaseHistoryDto { releases, has_more })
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

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lists_only_stable_releases_and_uses_link_as_a_flag() {
        let mut server = mockito::Server::new_async().await;
        let _mock = server
            .mock("GET", "/")
            .with_header("link", r#"<https://example.com/>; rel="next""#)
            .with_body(
                r#"[
                    {"tag_name":"v1.2.3","draft":false,"prerelease":false,"body":"notes"},
                    {"tag_name":"v2.0.0","draft":true,"prerelease":false},
                    {"tag_name":"v3.0.0","draft":false,"prerelease":true},
                    {"tag_name":"v4.0.0-beta","draft":false,"prerelease":false},
                    {"tag_name":"v../other","draft":false,"prerelease":false}
                ]"#,
            )
            .create_async()
            .await;
        let response = Client::builder()
            .no_proxy()
            .build()
            .expect("loopback client")
            .get(server.url())
            .send()
            .await
            .expect("history fixture");
        let history = read_history_response(response, 1).await.expect("history");
        assert!(history.has_more);
        assert_eq!(history.releases.len(), 1);
        assert_eq!(history.releases[0].version, "1.2.3");
        assert_eq!(history.releases[0].body.as_deref(), Some("notes"));
    }

    #[tokio::test]
    async fn rejects_a_release_body_that_exceeds_the_limit_without_a_content_length() {
        let mut server = mockito::Server::new_async().await;
        let _mock = server
            .mock("GET", "/")
            .with_chunked_body(|writer| {
                writer.write_all(b"{\"body\":\"")?;
                let chunk = [b'a'; 16 * 1024];
                for _ in 0..32 {
                    writer.write_all(&chunk)?;
                }
                writer.write_all(b"\"}")
            })
            .create_async()
            .await;
        let response = Client::builder()
            .no_proxy()
            .build()
            .expect("loopback test client")
            .get(server.url())
            .send()
            .await
            .expect("chunked fixture response");
        assert!(response.content_length().is_none());

        let result = read_release_response(response).await;
        assert!(
            matches!(
                result,
                Err(AppError::UserVisible { message } | AppError::UserVisibleWithKind { message, .. })
                    if message.contains("too large")
            ),
            "an oversized GitHub response should fail with a size error before JSON parsing"
        );
    }
}
