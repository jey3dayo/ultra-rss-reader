#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod access;
use crate::infra::keyring_store::local_mcp_pairing as credential;
mod metadata;
pub(crate) mod protocol;
mod stdio;
mod transport;
mod write;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
#[path = "local_mcp/write/session.rs"]
mod write_session;

#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod folders;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod label_delete;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod label_rename;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
#[path = "local_mcp/write/organization.rs"]
mod organization;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod organization_pending;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod starred;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod subscription_rename;
#[cfg(any(debug_assertions, feature = "local-mcp-direct", test))]
mod unsubscribe;
#[cfg(any(debug_assertions, feature = "local-mcp-direct"))]
pub(crate) use access::Access;
pub use stdio::stdio_main;

#[cfg(test)]
mod tests;
