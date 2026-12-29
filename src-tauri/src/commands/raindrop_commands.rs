use super::dto::{AppError, AppErrorKind};
use super::share_commands::normalize_reading_list_url;
use crate::domain::error::DomainResult;
use crate::infra::keyring_store::raindrop;
use reqwest::{Client, StatusCode};
use std::time::Duration;
use tokio::sync::{Mutex, MutexGuard};
use zeroize::Zeroizing;

static TOKEN_ACCESS: Mutex<()> = Mutex::const_new(());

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
async fn locked_keyring<T: Send + 'static>(
    operation: impl FnOnce() -> DomainResult<T> + Send + 'static,
) -> Result<(T, MutexGuard<'static, ()>), AppError> {
    let guard = TOKEN_ACCESS.lock().await;
    tokio::task::spawn_blocking(move || operation().map(|value| (value, guard)))
        .await
        .map_err(|_| storage_error())?
        .map_err(|_| storage_error())
}

async fn with_keyring<T: Send + 'static>(
    operation: impl FnOnce() -> DomainResult<T> + Send + 'static,
) -> Result<T, AppError> {
    locked_keyring(operation).await.map(|(value, _)| value)
}

#[tauri::command]
pub async fn has_raindrop_token() -> Result<bool, AppError> {
    with_keyring(|| raindrop::read().map(|token| token.is_some())).await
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
    with_keyring(move || raindrop::write(token.trim())).await
}

#[tauri::command]
pub async fn remove_raindrop_token() -> Result<(), AppError> {
    with_keyring(raindrop::remove).await
}

#[derive(serde::Deserialize)]
struct SaveResponse {
    result: bool,
}

fn save_request(client: &Client, link: &str, token: &str) -> reqwest::RequestBuilder {
    client
        .post("https://api.raindrop.io/rest/v1/raindrop")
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

/// False means no token was configured and no request was made.
#[tauri::command]
pub async fn save_to_raindrop(url: String) -> Result<bool, AppError> {
    let link = normalize_reading_list_url(&url).ok_or_else(|| AppError::UserVisibleWithKind {
        kind: AppErrorKind::Validation,
        message: "Invalid Raindrop link.".into(),
    })?;
    // Keep replacement and removal pending until the request using this token finishes.
    let (token, _guard) = locked_keyring(raindrop::read).await?;
    let Some(token) = token else {
        return Ok(false);
    };
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| save_error())?;
    let response = save_request(&client, link, &token)
        .send()
        .await
        .map_err(|_| save_error())?;
    verify_response(response).await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::error::DomainError;

    #[tokio::test]
    async fn cancellation_keeps_blocking_keyring_access_serialized() {
        let (started, ready) = tokio::sync::oneshot::channel();
        let (release, wait) = tokio::sync::oneshot::channel();
        let operation = tokio::spawn(with_keyring(move || {
            started
                .send(())
                .map_err(|_| DomainError::Keychain("cancelled".into()))?;
            wait.blocking_recv()
                .map_err(|_| DomainError::Keychain("cancelled".into()))
        }));
        assert!(ready.await.is_ok());
        operation.abort();
        assert!(operation.await.is_err());
        assert!(TOKEN_ACCESS.try_lock().is_err());
        assert!(release.send(()).is_ok());
        assert!(with_keyring(|| Ok(())).await.is_ok());
    }

    #[test]
    fn request_only_shares_the_link_with_unsorted() -> Result<(), Box<dyn std::error::Error>> {
        let link = "https://example.org/story?x=1";
        let request = save_request(&Client::new(), link, "dummy").build()?;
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
