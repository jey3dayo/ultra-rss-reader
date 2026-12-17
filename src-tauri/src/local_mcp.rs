#[cfg(any(debug_assertions, test))]
mod access;
use crate::infra::keyring_store::local_mcp_pairing as credential;
pub(crate) mod protocol;
mod stdio;
mod transport;

#[cfg(debug_assertions)]
pub(crate) use access::Access;
pub use stdio::stdio_main;

#[cfg(test)]
mod tests;
