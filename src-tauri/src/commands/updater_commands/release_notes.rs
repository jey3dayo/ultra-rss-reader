use std::time::Duration;

use reqwest::header::ACCEPT;
use reqwest::{redirect, Client, StatusCode};
use serde::Deserialize;

use super::policy::{is_prerelease_version, parse_semantic_version_parts};
use crate::commands::dto::{AppError, ReleaseNotesDto};
use crate::domain::error::DomainError;
use crate::infra::provider::http_defaults::response_bytes_with_decoded_cap;

const RELEASE_TAGS_ENDPOINT: &str =
    "https://api.github.com/repos/jey3dayo/ultra-rss-reader/releases/tags";
const RELEASE_RESPONSE_MAX_BYTES: u64 = 512 * 1024;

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

    read_release_response(response).await
}

async fn read_release_response(response: reqwest::Response) -> Result<ReleaseNotesDto, AppError> {
    match response.status() {
        StatusCode::NOT_FOUND => Ok(ReleaseNotesDto { body: None }),
        status if status.is_success() => {
            let body = response_bytes_with_decoded_cap(
                response,
                RELEASE_RESPONSE_MAX_BYTES,
                || DomainError::Validation("GitHub release response is too large".to_owned()),
                |_| DomainError::Network("could not read GitHub release notes".to_owned()),
            )
            .await?;
            let release: GitHubRelease =
                serde_json::from_slice(&body).map_err(|_| AppError::UserVisible {
                    message: "Could not read release notes from GitHub".to_owned(),
                })?;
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

#[cfg(test)]
mod tests {
    use super::*;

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
            matches!(result, Err(AppError::UserVisible { message }) if message.contains("too large")),
            "an oversized GitHub response should fail with a size error before JSON parsing"
        );
    }
}
