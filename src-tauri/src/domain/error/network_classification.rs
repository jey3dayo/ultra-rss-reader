use super::redaction::redact_sensitive_network_error_message;
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

const LOOPBACK_CONNECT_PROBE_TIMEOUT: Duration = Duration::from_millis(200);
const DNS_RESOLUTION_ERROR_MARKERS: &[&str] = &[
    "dns error",
    "failed to lookup address information",
    "name or service not known",
    "could not resolve host",
    "no such host",
    "nodename nor servname provided",
    "temporary failure in name resolution",
];
const DNS_RESOLUTION_ERROR_MESSAGE: &str =
    "Could not resolve the server name. Check the server URL or your DNS/network settings.";
const TLS_CERTIFICATE_ERROR_MARKERS: &[&str] = &[
    "certificate has expired",
    "cert has expired",
    "certificate expired",
    "self signed certificate",
    "self-signed certificate",
    "unknown issuer",
    "certificate verify failed",
    "invalid certificate",
];
const TLS_CERTIFICATE_ERROR_MESSAGE: &str =
    "Could not verify the server certificate. Check the server certificate or account URL.";
const CONNECTION_RESET_ERROR_MARKERS: &[&str] = &[
    "connection reset",
    "connection aborted",
    "connection closed before message completed",
];
const CONNECTION_RESET_ERROR_MESSAGE: &str =
    "The server closed the connection unexpectedly. Check the server status and try again.";
const CONNECTIVITY_ERROR_MESSAGE: &str =
    "Could not connect to the server. Check the server URL and whether the server is reachable.";
const TIMEOUT_ERROR_MESSAGE: &str =
    "Request timed out. Check the server URL or your network connection.";
fn is_loopback_host(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost")
        || host.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}

pub(super) fn any_loopback_socket_accepts_connection(
    addrs: impl IntoIterator<Item = SocketAddr>,
) -> bool {
    addrs
        .into_iter()
        .filter(|addr| addr.ip().is_loopback())
        .any(|addr| TcpStream::connect_timeout(&addr, LOOPBACK_CONNECT_PROBE_TIMEOUT).is_ok())
}

fn is_loopback_connectivity_timeout(error: &reqwest::Error) -> bool {
    if !error.is_timeout() {
        return false;
    }

    let Some(url) = error.url() else {
        return false;
    };
    let Some(host) = url.host_str() else {
        return false;
    };
    let Some(port) = url.port_or_known_default() else {
        return false;
    };

    if !is_loopback_host(host) {
        return false;
    }

    let Ok(socket_addrs) = (host, port).to_socket_addrs() else {
        return false;
    };

    !any_loopback_socket_accepts_connection(socket_addrs)
}

fn contains_dns_error_marker(normalized_message: &str) -> bool {
    DNS_RESOLUTION_ERROR_MARKERS
        .iter()
        .any(|marker| normalized_message.contains(marker))
}

fn contains_tls_certificate_error_marker(normalized_message: &str) -> bool {
    TLS_CERTIFICATE_ERROR_MARKERS
        .iter()
        .any(|marker| normalized_message.contains(marker))
}

fn contains_connection_reset_error_marker(normalized_message: &str) -> bool {
    CONNECTION_RESET_ERROR_MARKERS
        .iter()
        .any(|marker| normalized_message.contains(marker))
}

#[derive(Debug, Default)]
pub(super) struct NetworkErrorClassificationInput<'a> {
    pub(super) message: &'a str,
    pub(super) has_resolution_failed: bool,
    pub(super) has_dns_error_marker: bool,
    pub(super) has_tls_certificate_error_marker: bool,
    pub(super) has_connection_reset_error_marker: bool,
    pub(super) is_loopback_connectivity_timeout: bool,
    pub(super) is_timeout: bool,
    pub(super) is_connect: bool,
}

pub(super) fn classify_network_error(input: NetworkErrorClassificationInput<'_>) -> String {
    if input.has_resolution_failed || input.has_dns_error_marker {
        return DNS_RESOLUTION_ERROR_MESSAGE.to_string();
    }

    if input.has_tls_certificate_error_marker {
        return TLS_CERTIFICATE_ERROR_MESSAGE.to_string();
    }

    if input.has_connection_reset_error_marker {
        return CONNECTION_RESET_ERROR_MESSAGE.to_string();
    }

    if input.is_loopback_connectivity_timeout {
        return CONNECTIVITY_ERROR_MESSAGE.to_string();
    }

    if input.is_timeout {
        return TIMEOUT_ERROR_MESSAGE.to_string();
    }

    if input.is_connect {
        return CONNECTIVITY_ERROR_MESSAGE.to_string();
    }

    redact_sensitive_network_error_message(input.message)
}

pub(super) fn classify_reqwest_network_error(error: &reqwest::Error) -> String {
    let message = error.to_string();
    let normalized = message.to_ascii_lowercase();

    classify_network_error(NetworkErrorClassificationInput {
        message: &message,
        has_resolution_failed: false,
        has_dns_error_marker: contains_dns_error_marker(&normalized),
        has_tls_certificate_error_marker: contains_tls_certificate_error_marker(&normalized),
        has_connection_reset_error_marker: contains_connection_reset_error_marker(&normalized),
        is_loopback_connectivity_timeout: is_loopback_connectivity_timeout(error),
        is_timeout: error.is_timeout(),
        is_connect: error.is_connect(),
    })
}
