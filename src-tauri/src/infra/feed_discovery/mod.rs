#[cfg(not(test))]
use std::net::ToSocketAddrs;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use tokio::sync::Semaphore;

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed::preprocess_feed_url;
use crate::domain::url_policy::{
    is_blocked_ip, validate_public_http_url, HostPolicy, PRIVATE_URL_VALIDATION_MESSAGE,
    UNSUPPORTED_URL_VALIDATION_MESSAGE,
};
use crate::infra::provider::http_defaults;

mod html;
mod http;

#[cfg(test)]
const DOWNGRADE_REDIRECT_VALIDATION_MESSAGE: &str =
    http_defaults::DOWNGRADE_REDIRECT_VALIDATION_MESSAGE;

/// Deadline for off-runtime DNS resolution. The OS resolver has no timeout of
/// its own, so without this a blackholed resolver would park a spawn_blocking
/// worker until the OS completes (often tens of seconds, per attempt).
pub(crate) const DNS_RESOLVE_TIMEOUT: Duration = Duration::from_secs(10);
const DNS_RESOLVE_TIMEOUT_MESSAGE: &str = "DNS resolution timed out while resolving the host";

/// Cap on concurrent blocking-pool DNS jobs. A timed-out `spawn_blocking`
/// resolver cannot be aborted, so it keeps occupying a blocking-pool thread
/// until the OS resolver returns; this permit bounds how many stalled
/// resolvers can pile up before callers fail fast into the deadline.
const DNS_RESOLVE_CONCURRENCY: usize = 8;
static DNS_RESOLVE_PERMITS: Semaphore = Semaphore::const_new(DNS_RESOLVE_CONCURRENCY);

#[cfg(test)]
pub(super) use html::{extract_attribute, extract_feed_links, resolve_url};
#[cfg(test)]
pub(super) use http::{
    decode_discovery_response_body, discovery_http_client_builder, is_feed_body_fallback,
    is_feed_content_type, validate_discovery_response_content_type,
    validate_feed_body_for_content_type, DISCOVERY_USER_AGENT_POLICY,
};

/// A discovered feed from an HTML page.
#[derive(Debug, Clone)]
pub struct DiscoveredFeed {
    pub url: String,
    pub title: String,
}

/// Fetch the given URL and discover RSS/Atom feed links from the HTML.
///
/// Discovery is a user-initiated single URL probe, not a crawler. It uses the
/// shared provider User-Agent and does not prefetch robots.txt before the target
/// request.
///
/// If the URL itself points to a feed (Content-Type contains xml or json feed),
/// it is returned as-is. Otherwise, the HTML `<link rel="alternate">` tags are parsed.
pub async fn discover_feeds(url: &str) -> DomainResult<Vec<DiscoveredFeed>> {
    let initial_url = reqwest::Url::parse(url)
        .map_err(|_| DomainError::Validation(UNSUPPORTED_URL_VALIDATION_MESSAGE.to_string()))?;

    let client = http::discovery_http_client_builder_for_url(&initial_url)?;
    let client = http_defaults::build_http_client(client)?;

    let response = client
        .get(initial_url.clone())
        .send()
        .await
        .map_err(http::map_feed_discovery_request_error)?;
    let final_url = if response.url() == &initial_url {
        preprocess_feed_url(url).into_owned()
    } else {
        response.url().to_string()
    };

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();

    let body = http::response_text_with_limit(response).await?;

    // If the URL itself is a feed, return it directly after validating the body
    // shape. This avoids treating arbitrary XML or JSON documents as feeds.
    if http::is_feed_content_type(&content_type) {
        http::validate_feed_body_for_content_type(&body, &content_type)?;
        return Ok(vec![DiscoveredFeed {
            url: final_url,
            title: String::new(),
        }]);
    }
    http::validate_discovery_response_content_type(&content_type)?;

    // Try to detect if the body is a feed even without correct content-type.
    if http::is_feed_body_fallback(&body) {
        http::validate_feed_body_for_content_type(&body, "application/rss+xml")?;
        return Ok(vec![DiscoveredFeed {
            url: final_url,
            title: String::new(),
        }]);
    }

    let feeds = html::extract_feed_links(&body, &final_url);
    Ok(feeds)
}

#[cfg(test)]
fn validate_discovery_redirect(
    previous_urls: &[reqwest::Url],
    next_url: &reqwest::Url,
) -> DomainResult<()> {
    http_defaults::validate_provider_redirect(
        previous_urls,
        next_url,
        validate_discovery_request_url,
    )
}

pub(crate) fn validate_discovery_url(url: &reqwest::Url) -> DomainResult<()> {
    validate_public_http_url(url)
}

pub(crate) fn validate_discovery_request_url(url: &reqwest::Url) -> DomainResult<()> {
    validate_and_resolve_discovery_request_url(url).map(|_| ())
}

/// Validate the URL, resolve its host, and return the resolved public socket
/// addresses so callers can pin the connection to the validated addresses.
///
/// Returns an empty vector when the host is a literal IP (nothing to pin); a
/// non-empty vector of public addresses for a resolvable hostname; and an error
/// when validation fails or any resolved address is private.
pub(crate) fn resolve_validated_public_addrs(url: &reqwest::Url) -> DomainResult<Vec<SocketAddr>> {
    validate_and_resolve_discovery_request_url(url)
}

/// Like [`resolve_validated_public_addrs`] for the initial user-provided server
/// host: resolved addresses may fall in shared address space (100.64.0.0/10).
pub(crate) fn resolve_user_server_public_addrs(
    url: &reqwest::Url,
) -> DomainResult<Vec<SocketAddr>> {
    validate_discovery_url(url)?;
    validate_resolved_host(url, HostPolicy::UserNavigation)
}

pub(crate) fn validated_public_dns_resolver() -> http_defaults::ValidatedPublicDnsResolver {
    http_defaults::ValidatedPublicDnsResolver::new(|host| resolve_host_addresses(host, 0))
}

fn validate_and_resolve_discovery_request_url(url: &reqwest::Url) -> DomainResult<Vec<SocketAddr>> {
    validate_discovery_url(url)?;
    validate_resolved_host_is_public(url)
}

/// Run the sync resolve+validate seam on a blocking thread so the OS resolver
/// call never happens on async executor threads (see `resolve_host_addresses`).
///
/// The blocking job holds one of the [`DNS_RESOLVE_PERMITS`] until the closure
/// completes, so a resolver parked past the deadline keeps consuming a slot
/// (spawn_blocking work cannot be aborted) and further resolves queue instead
/// of stacking unbounded stalled jobs on the blocking pool.
async fn resolve_with_deadline(
    resolve: fn(&reqwest::Url) -> DomainResult<Vec<SocketAddr>>,
    url: &reqwest::Url,
    deadline: Duration,
) -> DomainResult<Vec<SocketAddr>> {
    resolve_with_deadline_in_pool(resolve, url, deadline, &DNS_RESOLVE_PERMITS).await
}

async fn resolve_with_deadline_in_pool(
    resolve: fn(&reqwest::Url) -> DomainResult<Vec<SocketAddr>>,
    url: &reqwest::Url,
    deadline: Duration,
    permits: &'static Semaphore,
) -> DomainResult<Vec<SocketAddr>> {
    let url = url.clone();
    let wait_started = std::time::Instant::now();
    let permit = match tokio::time::timeout(deadline, permits.acquire()).await {
        Ok(Ok(permit)) => permit,
        Ok(Err(_)) => {
            return Err(DomainError::Network(
                "DNS permit pool is closed".to_string(),
            ))
        }
        Err(_) => {
            return Err(DomainError::Network(
                DNS_RESOLVE_TIMEOUT_MESSAGE.to_string(),
            ));
        }
    };
    let joined = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        resolve(&url)
    });
    let shared_deadline = deadline.saturating_sub(wait_started.elapsed());
    match tokio::time::timeout(shared_deadline, joined).await {
        Ok(Ok(resolved)) => resolved,
        Ok(Err(join_error)) => Err(DomainError::Network(join_error.to_string())),
        Err(_) => Err(DomainError::Network(
            DNS_RESOLVE_TIMEOUT_MESSAGE.to_string(),
        )),
    }
}

/// Async counterpart of [`resolve_validated_public_addrs`]; contract identical.
pub(crate) async fn resolve_validated_public_addrs_async(
    url: &reqwest::Url,
) -> DomainResult<Vec<SocketAddr>> {
    resolve_with_deadline(resolve_validated_public_addrs, url, DNS_RESOLVE_TIMEOUT).await
}

/// Async counterpart of [`resolve_user_server_public_addrs`]; contract identical.
pub(crate) async fn resolve_user_server_public_addrs_async(
    url: &reqwest::Url,
) -> DomainResult<Vec<SocketAddr>> {
    resolve_with_deadline(resolve_user_server_public_addrs, url, DNS_RESOLVE_TIMEOUT).await
}

fn validate_resolved_host_is_public(url: &reqwest::Url) -> DomainResult<Vec<SocketAddr>> {
    validate_resolved_host(url, HostPolicy::AutomaticRequest)
}

fn validate_resolved_host(url: &reqwest::Url, policy: HostPolicy) -> DomainResult<Vec<SocketAddr>> {
    let Some(host) = url.host_str() else {
        return Ok(Vec::new());
    };
    if host.parse::<IpAddr>().is_ok() {
        return Ok(Vec::new());
    }
    let addresses = resolve_host_addresses(host, 0)?
        .into_iter()
        .map(|address| SocketAddr::new(address.ip(), 0))
        .collect::<Vec<_>>();

    for address in &addresses {
        if is_blocked_ip(address.ip(), policy) {
            return Err(DomainError::Validation(
                PRIVATE_URL_VALIDATION_MESSAGE.to_string(),
            ));
        }
    }

    Ok(addresses)
}

#[cfg(not(test))]
fn resolve_host_addresses(host: &str, port: u16) -> DomainResult<Vec<SocketAddr>> {
    (host, port)
        .to_socket_addrs()
        .map(|addresses| addresses.collect())
        .map_err(|error| DomainError::Network(error.to_string()))
}

#[cfg(test)]
fn resolve_host_addresses(host: &str, port: u16) -> DomainResult<Vec<SocketAddr>> {
    // The 150ms delay exists only so the 10ms deadline can beat the resolver:
    // timeouts for real DNS are decided by the OS resolver, which the seam
    // deadline is the only guard against.
    const SLOW_TEST_RESOLVE_DELAY: Duration = Duration::from_millis(150);
    match host {
        "localhost" | "localhost." => Ok(vec![SocketAddr::from(([127, 0, 0, 1], port))]),
        "nas.local" | "freshrss" => Ok(vec![SocketAddr::from(([127, 0, 0, 1], port))]),
        "blog.rust-lang.org" | "example.com" | "example.org" | "xn--r8jz45g.xn--zckzah" => {
            Ok(vec![SocketAddr::from(([93, 184, 216, 34], port))])
        }
        "private.test.invalid" => Ok(vec![SocketAddr::from(([127, 0, 0, 1], port))]),
        "shared.test.invalid" => Ok(vec![SocketAddr::from(([100, 64, 0, 1], port))]),
        "public.test.invalid" => Ok(vec![SocketAddr::from(([93, 184, 216, 34], port))]),
        "timeout.test.invalid" => {
            std::thread::sleep(SLOW_TEST_RESOLVE_DELAY);
            Err(DomainError::Network(format!(
                "failed to resolve test host: {host}"
            )))
        }
        "stalled.test.invalid" => {
            // Must outlast the permit tests' deadline yet still release
            // well inside their post-timeout observation window.
            const STALLED_TEST_RESOLVE_DELAY: Duration = Duration::from_millis(200);
            std::thread::sleep(STALLED_TEST_RESOLVE_DELAY);
            Ok(vec![SocketAddr::from(([93, 184, 216, 34], port))])
        }
        _ => Err(DomainError::Network(format!(
            "failed to resolve test host: {host}"
        ))),
    }
}

#[cfg(test)]
mod tests;
