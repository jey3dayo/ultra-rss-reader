use super::dto::{AppError, AppErrorKind};
use super::share_commands::normalize_share_url;
use crate::domain::error::DomainResult;
use crate::infra::keyring_store::raindrop;
use reqwest::{Client, StatusCode};
use std::sync::{Arc, LazyLock, OnceLock};
use std::time::Duration;
use tokio::sync::{OwnedRwLockReadGuard, RwLock};
use zeroize::Zeroizing;

const RAINDROP_API_URL: &str = "https://api.raindrop.io/rest/v1/raindrop";

static TOKEN_ACCESS: LazyLock<Arc<RwLock<()>>> = LazyLock::new(|| Arc::new(RwLock::new(())));
static RAINDROP_CLIENT: OnceLock<Client> = OnceLock::new();

fn storage_error() -> AppError {
    AppError::UserVisibleWithKind {
        kind: AppErrorKind::Keychain,
        message: "Could not access the Raindrop token in the system keyring.".into(),
    }
}

fn save_error() -> AppError {
    AppError::UserVisible {
        message: "Could not save the link to Raindrop.".into(),
    }
}

// A canceled command must not release the lock while its blocking keyring call is still running.
async fn read_keyring_guarded<T: Send + 'static>(
    lock: &Arc<RwLock<()>>,
    operation: impl FnOnce() -> DomainResult<T> + Send + 'static,
) -> Result<(T, OwnedRwLockReadGuard<()>), AppError> {
    let guard = Arc::clone(lock).read_owned().await;
    tokio::task::spawn_blocking(move || operation().map(|value| (value, guard)))
        .await
        .map_err(|_| storage_error())?
        .map_err(|_| storage_error())
}

async fn write_keyring<T: Send + 'static>(
    lock: &Arc<RwLock<()>>,
    operation: impl FnOnce() -> DomainResult<T> + Send + 'static,
) -> Result<T, AppError> {
    let guard = Arc::clone(lock).write_owned().await;
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        operation()
    })
    .await
    .map_err(|_| storage_error())?
    .map_err(|_| storage_error())
}

#[tauri::command]
pub async fn has_raindrop_token() -> Result<bool, AppError> {
    read_keyring_guarded(&TOKEN_ACCESS, || {
        raindrop::read().map(|token| token.is_some())
    })
    .await
    .map(|(has_token, _)| has_token)
}

#[tauri::command]
pub async fn set_raindrop_token(token: String) -> Result<(), AppError> {
    let token = Zeroizing::new(token);
    if token.trim().is_empty() || !token.trim().bytes().all(|b| b.is_ascii_graphic()) {
        return Err(AppError::UserVisibleWithKind {
            kind: AppErrorKind::Validation,
            message: "Invalid Raindrop token.".into(),
        });
    }
    write_keyring(&TOKEN_ACCESS, move || raindrop::write(token.trim())).await
}

#[tauri::command]
pub async fn remove_raindrop_token() -> Result<(), AppError> {
    write_keyring(&TOKEN_ACCESS, raindrop::remove).await
}

#[derive(serde::Deserialize)]
struct SaveResponse {
    result: bool,
}

fn build_raindrop_client() -> Result<Client, AppError> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| save_error())
}

fn raindrop_client() -> Result<Client, AppError> {
    if let Some(client) = RAINDROP_CLIENT.get() {
        return Ok(client.clone());
    }
    let client = build_raindrop_client()?;
    Ok(RAINDROP_CLIENT.get_or_init(|| client).clone())
}

fn save_request(
    client: &Client,
    endpoint: &str,
    link: &str,
    token: &str,
) -> reqwest::RequestBuilder {
    client
        .post(endpoint)
        .bearer_auth(token)
        .json(&serde_json::json!({"link": link, "collection": {"$id": -1}}))
}

async fn verify_response(response: reqwest::Response) -> Result<(), AppError> {
    if matches!(
        response.status(),
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN
    ) {
        return Err(AppError::UserVisibleWithKind {
            kind: AppErrorKind::Auth,
            message: "Raindrop rejected this token.".into(),
        });
    }
    if response.status() == StatusCode::TOO_MANY_REQUESTS {
        return Err(AppError::UserVisibleWithKind {
            kind: AppErrorKind::RateLimited,
            message: "Raindrop rate limit reached.".into(),
        });
    }
    if response.status().is_success()
        && response
            .json::<SaveResponse>()
            .await
            .is_ok_and(|body| body.result)
    {
        Ok(())
    } else {
        Err(save_error())
    }
}

async fn save_to_raindrop_with<F>(
    lock: &Arc<RwLock<()>>,
    client: &Client,
    endpoint: &str,
    url: &str,
    read_token: F,
) -> Result<bool, AppError>
where
    F: FnOnce() -> DomainResult<Option<Zeroizing<String>>> + Send + 'static,
{
    let link = normalize_share_url(url).ok_or_else(|| AppError::UserVisibleWithKind {
        kind: AppErrorKind::Validation,
        message: "Invalid Raindrop link.".into(),
    })?;
    // Keep replacement and removal pending until the request using this token finishes.
    let (token, _guard) = read_keyring_guarded(lock, read_token).await?;
    let Some(token) = token else {
        return Ok(false);
    };
    let response = save_request(client, endpoint, &link, &token)
        .send()
        .await
        .map_err(|_| save_error())?;
    verify_response(response).await?;
    Ok(true)
}

/// False means no token was configured and no request was made.
#[tauri::command]
pub async fn save_to_raindrop(url: String) -> Result<bool, AppError> {
    let client = raindrop_client()?;
    save_to_raindrop_with(
        &TOKEN_ACCESS,
        &client,
        RAINDROP_API_URL,
        &url,
        raindrop::read,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::share_commands::SHARE_URL_MAX_BYTES;
    use crate::domain::error::DomainError;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[tokio::test]
    async fn save_normalizes_share_urls_with_external_browser_policy() {
        let mut server = mockito::Server::new_async().await;
        let mock = server
            .mock("POST", "/rest/v1/raindrop")
            .match_header("Authorization", "Bearer dummy")
            .match_body(mockito::Matcher::Json(serde_json::json!({
                "link": "https://example.com/my%20article?q=a%20b",
                "collection": {"$id": -1}
            })))
            .with_status(200)
            .with_header("content-type", "application/json")
            .with_body(r#"{"result":true}"#)
            .create_async()
            .await;
        let lock = Arc::new(RwLock::new(()));
        let client = build_raindrop_client().expect("test HTTP client should build");

        let result = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/rest/v1/raindrop"),
            "https://example.com/my article?q=a b",
            stored_token(),
        )
        .await;

        assert!(matches!(result, Ok(true)));
        mock.assert_async().await;
    }

    #[tokio::test]
    async fn rejects_share_url_policy_violations_before_keyring_access() {
        let mut server = mockito::Server::new_async().await;
        let mock = server
            .mock("POST", "/rest/v1/raindrop")
            .expect(0)
            .create_async()
            .await;
        let lock = Arc::new(RwLock::new(()));
        let client = build_raindrop_client().expect("test HTTP client should build");
        let endpoint = mock_endpoint(&server, "/rest/v1/raindrop");
        let over_limit = format!(
            "https://example.com/{}x",
            " ".repeat(SHARE_URL_MAX_BYTES - "https://example.com/x".len())
        );

        for url in [
            "https://user:pass@example.com/a".to_string(),
            "http://127.0.0.1/a".to_string(),
            "https://example.com/a\tb".to_string(),
            "mailto:reader@example.com".to_string(),
            over_limit,
        ] {
            let result = save_to_raindrop_with(&lock, &client, &endpoint, &url, || {
                Err(DomainError::Keychain("keyring should not be read".into()))
            })
            .await;

            assert!(
                matches!(
                    result,
                    Err(AppError::UserVisibleWithKind {
                        kind: AppErrorKind::Validation,
                        ..
                    })
                ),
                "{url:?} should be rejected before keyring access"
            );
        }
        mock.assert_async().await;
    }

    fn stored_token() -> impl FnOnce() -> DomainResult<Option<Zeroizing<String>>> + Send + 'static {
        || Ok(Some(Zeroizing::new("dummy".to_string())))
    }

    fn mock_endpoint(server: &mockito::ServerGuard, path: &str) -> String {
        format!("{}{path}", server.url())
    }

    #[tokio::test]
    async fn cancellation_keeps_blocking_keyring_access_serialized() {
        let lock = Arc::new(RwLock::new(()));

        let (started, ready) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let write_operation = tokio::spawn({
            let lock = Arc::clone(&lock);
            async move {
                write_keyring(&lock, move || {
                    started
                        .send(())
                        .map_err(|_| DomainError::Keychain("cancelled".into()))?;
                    wait.blocking_recv()
                        .map_err(|_| DomainError::Keychain("cancelled".into()))
                })
                .await
            }
        });
        assert!(ready.await.is_ok());
        write_operation.abort();
        assert!(write_operation.await.is_err());
        assert!(lock.try_write().is_err());
        assert!(lock.try_read().is_err());
        assert!(release.send(()).is_ok());
        assert!(write_keyring(&lock, || Ok(())).await.is_ok());

        let (started, ready) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let read_operation = tokio::spawn({
            let lock = Arc::clone(&lock);
            async move {
                read_keyring_guarded(&lock, move || {
                    started
                        .send(())
                        .map_err(|_| DomainError::Keychain("cancelled".into()))?;
                    wait.blocking_recv()
                        .map_err(|_| DomainError::Keychain("cancelled".into()))
                })
                .await
            }
        });
        assert!(ready.await.is_ok());
        read_operation.abort();
        assert!(read_operation.await.is_err());
        assert!(lock.try_write().is_err());
        assert!(release.send(()).is_ok());
        assert!(write_keyring(&lock, || Ok(())).await.is_ok());
    }

    #[test]
    fn request_only_shares_the_link_with_unsorted() -> Result<(), Box<dyn std::error::Error>> {
        let link = "https://example.org/story?x=1";
        let request = save_request(&Client::new(), RAINDROP_API_URL, link, "dummy").build()?;
        assert_eq!(request.method(), reqwest::Method::POST);
        assert_eq!(
            request.url().as_str(),
            "https://api.raindrop.io/rest/v1/raindrop"
        );
        assert_eq!(request.headers()["authorization"], "Bearer dummy");
        let body = request
            .body()
            .and_then(reqwest::Body::as_bytes)
            .ok_or("missing body")?;
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(body)?,
            serde_json::json!({"link":link,"collection":{"$id":-1}})
        );
        Ok(())
    }

    #[tokio::test]
    async fn save_without_token_returns_false_without_making_http_request() {
        let mut server = mockito::Server::new_async().await;
        let mock = server
            .mock("POST", "/rest/v1/raindrop")
            .expect(0)
            .create_async()
            .await;
        let lock = Arc::new(RwLock::new(()));
        let client = build_raindrop_client().expect("test HTTP client should build");

        let result = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/rest/v1/raindrop"),
            "https://example.org/story",
            || Ok(None),
        )
        .await;

        assert!(matches!(result, Ok(false)));
        mock.assert_async().await;
    }

    #[tokio::test]
    async fn save_maps_keyring_read_failure_to_keychain_error() {
        let mut server = mockito::Server::new_async().await;
        let mock = server
            .mock("POST", "/rest/v1/raindrop")
            .expect(0)
            .create_async()
            .await;
        let lock = Arc::new(RwLock::new(()));
        let client = build_raindrop_client().expect("test HTTP client should build");

        let result = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/rest/v1/raindrop"),
            "https://example.org/story",
            || Err(DomainError::Keychain("denied".into())),
        )
        .await;

        assert!(matches!(
            result,
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::Keychain,
                ..
            })
        ));
        mock.assert_async().await;
    }

    #[tokio::test]
    async fn save_handles_mock_server_success_auth_rate_limit_result_false_and_network_error() {
        let mut server = mockito::Server::new_async().await;
        let lock = Arc::new(RwLock::new(()));
        let client = build_raindrop_client().expect("test HTTP client should build");
        let link = "https://example.org/story?x=1";
        let success = server
            .mock("POST", "/ok")
            .match_header("Authorization", "Bearer dummy")
            .match_body(mockito::Matcher::Json(serde_json::json!({
                "link": link,
                "collection": {"$id": -1}
            })))
            .with_status(200)
            .with_header("content-type", "application/json")
            .with_body(r#"{"result":true}"#)
            .create_async()
            .await;
        let result_false = server
            .mock("POST", "/result-false")
            .with_status(200)
            .with_header("content-type", "application/json")
            .with_body(r#"{"result":false}"#)
            .create_async()
            .await;
        let unauthorized = server
            .mock("POST", "/unauthorized")
            .with_status(401)
            .create_async()
            .await;
        let rate_limited = server
            .mock("POST", "/rate-limited")
            .with_status(429)
            .create_async()
            .await;
        let closed_port =
            std::net::TcpListener::bind("127.0.0.1:0").expect("test socket should bind");
        let closed_endpoint = format!(
            "http://{}/rest/v1/raindrop",
            closed_port
                .local_addr()
                .expect("test socket should expose an address")
        );
        drop(closed_port);

        let success_result = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/ok"),
            link,
            stored_token(),
        )
        .await;
        assert!(matches!(success_result, Ok(true)));
        success.assert_async().await;

        let result_false_outcome = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/result-false"),
            link,
            stored_token(),
        )
        .await;
        assert!(matches!(
            result_false_outcome,
            Err(AppError::UserVisible { .. })
        ));
        result_false.assert_async().await;

        let unauthorized_outcome = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/unauthorized"),
            link,
            stored_token(),
        )
        .await;
        assert!(matches!(
            unauthorized_outcome,
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::Auth,
                ..
            })
        ));
        unauthorized.assert_async().await;

        let rate_limited_outcome = save_to_raindrop_with(
            &lock,
            &client,
            &mock_endpoint(&server, "/rate-limited"),
            link,
            stored_token(),
        )
        .await;
        assert!(matches!(
            rate_limited_outcome,
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::RateLimited,
                ..
            })
        ));
        rate_limited.assert_async().await;

        let network_outcome =
            save_to_raindrop_with(&lock, &client, &closed_endpoint, link, stored_token()).await;
        assert!(matches!(network_outcome, Err(AppError::UserVisible { .. })));
    }

    #[tokio::test]
    async fn in_flight_save_does_not_block_has_token_or_concurrent_save_while_blocking_removal() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("test server should bind");
        let address = listener
            .local_addr()
            .expect("test server should expose an address");
        let (arrived_tx, mut arrived_rx) = tokio::sync::mpsc::unbounded_channel();
        let (release_tx, release_rx) = tokio::sync::watch::channel(false);
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let arrived_tx = arrived_tx.clone();
                let mut release_rx = release_rx.clone();
                tokio::spawn(async move {
                    let mut request = Vec::new();
                    let mut chunk = [0_u8; 1024];
                    while !request.windows(4).any(|window| window == b"\r\n\r\n") {
                        let Ok(read) = socket.read(&mut chunk).await else {
                            return;
                        };
                        if read == 0 {
                            return;
                        }
                        request.extend_from_slice(&chunk[..read]);
                    }
                    let _ = arrived_tx.send(());
                    if release_rx.wait_for(|released| *released).await.is_err() {
                        return;
                    }
                    let _ = socket
                        .write_all(
                            b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 15\r\n\r\n{\"result\":true}",
                        )
                        .await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        let lock = Arc::new(RwLock::new(()));
        let client = build_raindrop_client().expect("test HTTP client should build");
        let endpoint = format!("http://{address}/rest/v1/raindrop");
        let spawn_save = |path: &str| {
            let lock = Arc::clone(&lock);
            let client = client.clone();
            let endpoint = format!("{endpoint}/{path}");
            tokio::spawn(async move {
                save_to_raindrop_with(
                    &lock,
                    &client,
                    &endpoint,
                    "https://example.org/story",
                    stored_token(),
                )
                .await
            })
        };

        let first = spawn_save("first");
        arrived_rx
            .recv()
            .await
            .expect("first save should reach the test server");
        let has_token = tokio::time::timeout(
            Duration::from_secs(2),
            read_keyring_guarded(&lock, || Ok(true)),
        )
        .await
        .expect("token check should not wait for the in-flight save")
        .expect("token check should succeed");
        assert!(has_token.0);
        drop(has_token);

        let second = spawn_save("second");
        arrived_rx
            .recv()
            .await
            .expect("concurrent save should reach the test server");

        let (removal_started_tx, removal_started_rx) = tokio::sync::oneshot::channel();
        let removal = tokio::spawn({
            let lock = Arc::clone(&lock);
            async move {
                let _ = removal_started_tx.send(());
                write_keyring(&lock, || Ok(())).await
            }
        });
        assert!(removal_started_rx.await.is_ok());
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(
            !removal.is_finished(),
            "token removal must wait for in-flight saves"
        );

        assert!(release_tx.send(true).is_ok());
        let first_result = tokio::time::timeout(Duration::from_secs(2), first)
            .await
            .expect("first save should finish after the server responds")
            .expect("first save task should not panic");
        assert!(matches!(first_result, Ok(true)));
        let second_result = tokio::time::timeout(Duration::from_secs(2), second)
            .await
            .expect("second save should finish after the server responds")
            .expect("second save task should not panic");
        assert!(matches!(second_result, Ok(true)));
        let removal_result = tokio::time::timeout(Duration::from_secs(2), removal)
            .await
            .expect("token removal should finish after in-flight saves complete")
            .expect("token removal task should not panic");
        assert!(removal_result.is_ok());
    }

    #[tokio::test]
    async fn verifies_status_and_result_without_exposing_response_details(
    ) -> Result<(), Box<dyn std::error::Error>> {
        for (status, body, expected) in [
            (200, r#"{"result":true}"#, None),
            (200, r#"{"result":false,"error":"private"}"#, Some(None)),
            (200, "private", Some(None)),
            (302, r#"{"result":true}"#, Some(None)),
            (401, "private", Some(Some(AppErrorKind::Auth))),
            (429, "private", Some(Some(AppErrorKind::RateLimited))),
        ] {
            let response = tauri::http::Response::builder().status(status).body(body)?;
            let actual = verify_response(response.into()).await.map_err(|error| {
                assert!(!error.to_string().contains("private"));
                match error {
                    AppError::UserVisibleWithKind { kind, .. } => Some(kind),
                    _ => None,
                }
            });
            assert_eq!(actual.err(), expected);
        }
        Ok(())
    }

    #[tokio::test]
    async fn rejects_credentials_and_malformed_tokens_before_keyring_access() {
        assert!(matches!(
            save_to_raindrop("https://user:pass@example.com".into()).await,
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::Validation,
                ..
            })
        ));
        assert!(matches!(
            set_raindrop_token("dummy\r\ninjection".into()).await,
            Err(AppError::UserVisibleWithKind {
                kind: AppErrorKind::Validation,
                ..
            })
        ));
    }
}
