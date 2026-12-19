use std::io;
use std::time::Duration;

use hmac::{Hmac, KeyInit, Mac};
use rmcp::schemars;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use uuid::Uuid;
use zeroize::Zeroizing;

use super::write::{Assign, Control, Create, Mutation};
use crate::domain::feed_tag::{is_uuid, transfer::is_digest};

pub(super) const TIMEOUT: Duration = Duration::from_secs(3);
const MAX_REQUEST: usize = 4096;
pub(super) const MAX_RESPONSE: usize = 1024 * 1024;
const MAX_PAGE: u16 = 50;
const MAGIC: &[u8] = b"urr-local-mcp-v2";
const PROOF_SIZE: usize = 32;
const HANDSHAKE_CONTINUE: u8 = 0;
const HANDSHAKE_DECLINE: u8 = 1;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Operation {
    ResolveAccount,
    ListSubscriptions,
    ListLabels,
    CreateLabel(Create),
    AddLabelAssignments(Assign),
}

#[derive(Default, Deserialize, Serialize, schemars::JsonSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct Page {
    /// The next cursor returned by the same reading tool. Omit for the first page.
    pub after: Option<String>,
    /// Number of records, from 1 to 50. Defaults to 50.
    #[schemars(range(min = 1, max = 50))]
    pub limit: Option<u16>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Request {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    pub operation: Operation,
    pub page: Page,
    pub client_id: Uuid,
}

impl Request {
    pub fn limit(&self) -> Result<usize, Failure> {
        let limit = self.page.limit.unwrap_or(MAX_PAGE);
        if self.client_id.is_nil()
            || !(1..=MAX_PAGE).contains(&limit)
            || self
                .page
                .after
                .as_deref()
                .is_some_and(|id| !match self.operation {
                    Operation::ListSubscriptions => is_digest(id),
                    Operation::ListLabels => is_uuid(id),
                    Operation::ResolveAccount
                    | Operation::CreateLabel(_)
                    | Operation::AddLabelAssignments(_) => false,
                })
        {
            return Err(Failure::InvalidInput);
        }
        if self.page.limit.is_some() && self.operation.is_write() {
            return Err(Failure::InvalidInput);
        }
        self.operation.validated_write()?;
        Ok(usize::from(limit))
    }
}

impl Operation {
    pub(super) fn is_write(&self) -> bool {
        matches!(self, Self::CreateLabel(_) | Self::AddLabelAssignments(_))
    }

    pub(super) fn validated_write(&self) -> Result<Option<(&Control, Mutation)>, Failure> {
        match self {
            Self::CreateLabel(data) => Ok(Some((&data.change, data.validated()?))),
            Self::AddLabelAssignments(data) => Ok(Some((&data.change, data.validated()?))),
            _ => Ok(None),
        }
    }
}

#[derive(Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Failure {
    AppNotRunning,
    AccessDenied,
    InvalidInput,
    PreviewRequired,
    PreviewChanged,
    RequestIdConflict,
    Busy,
    Unavailable,
}

impl Failure {
    pub fn code(&self) -> &'static str {
        match self {
            Self::AppNotRunning => "app_not_running",
            Self::AccessDenied => "access_denied",
            Self::InvalidInput => "invalid_input",
            Self::PreviewRequired => "preview_required",
            Self::PreviewChanged => "preview_changed",
            Self::RequestIdConflict => "request_id_conflict",
            Self::Busy => "busy",
            Self::Unavailable => "unavailable",
        }
    }
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Credential {
    pub endpoint: Uuid,
    secret: Zeroizing<String>,
}

impl Credential {
    pub fn new() -> Self {
        Self {
            endpoint: Uuid::new_v4(),
            secret: Zeroizing::new(format!(
                "{}{}",
                Uuid::new_v4().simple(),
                Uuid::new_v4().simple()
            )),
        }
    }

    pub fn is_valid(&self) -> bool {
        !self.endpoint.is_nil() && is_digest(&self.secret)
    }
}

type Reply = Result<serde_json::Value, Failure>;

fn auth(key: &Credential, role: &[u8], data: &[&[u8]]) -> io::Result<Hmac<Sha256>> {
    let mut mac =
        Hmac::<Sha256>::new_from_slice(key.secret.as_bytes()).map_err(io::Error::other)?;
    mac.update(MAGIC);
    mac.update(role);
    mac.update(key.endpoint.as_bytes());
    for item in data {
        mac.update(item);
    }
    Ok(mac)
}

fn refused() -> io::Error {
    io::Error::from(io::ErrorKind::PermissionDenied)
}

async fn read_frame<S: AsyncRead + Unpin>(stream: &mut S, max: usize) -> io::Result<Vec<u8>> {
    let length = stream.read_u32().await? as usize;
    if length == 0 || length > max {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = vec![0; length];
    stream.read_exact(&mut bytes).await?;
    Ok(bytes)
}

fn parse<T: DeserializeOwned>(bytes: &[u8]) -> io::Result<T> {
    serde_json::from_slice(bytes).map_err(|_| io::ErrorKind::InvalidData.into())
}

async fn write_frame<S: AsyncWrite + Unpin>(stream: &mut S, bytes: &[u8]) -> io::Result<()> {
    stream.write_u32(bytes.len() as u32).await?;
    stream.write_all(bytes).await
}

pub(super) async fn call<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    key: &Credential,
    request: Request,
) -> io::Result<Reply> {
    let client = Uuid::new_v4();
    stream.write_all(client.as_bytes()).await?;
    let mut server = [0; 16];
    let mut proof = [0; PROOF_SIZE];
    stream.read_exact(&mut server).await?;
    stream.read_exact(&mut proof).await?;
    if auth(key, b"server", &[client.as_bytes(), &server])?
        .verify_slice(&proof)
        .is_err()
    {
        let _ = stream.write_u8(HANDSHAKE_DECLINE).await;
        return Err(refused());
    }
    let bytes = serde_json::to_vec(&request).map_err(io::Error::other)?;
    if bytes.len() > MAX_REQUEST {
        return Err(io::ErrorKind::InvalidData.into());
    }
    stream.write_u8(HANDSHAKE_CONTINUE).await?;
    stream
        .write_all(
            &auth(key, b"client", &[client.as_bytes(), &server, &bytes])?
                .finalize()
                .into_bytes(),
        )
        .await?;
    write_frame(stream, &bytes).await?;
    let bytes = read_frame(stream, MAX_RESPONSE).await?;
    stream.read_exact(&mut proof).await?;
    auth(key, b"reply", &[client.as_bytes(), &server, &bytes])?
        .verify_slice(&proof)
        .map_err(|_| refused())?;
    let reply = parse(&bytes)?;
    stream.write_u8(0).await?;
    Ok(reply)
}

pub(super) async fn receive<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    key: &Credential,
) -> io::Result<(Request, [u8; 16], Uuid)> {
    let mut client = [0; 16];
    stream.read_exact(&mut client).await?;
    let server = Uuid::new_v4();
    stream.write_all(server.as_bytes()).await?;
    stream
        .write_all(
            &auth(key, b"server", &[&client, server.as_bytes()])?
                .finalize()
                .into_bytes(),
        )
        .await?;
    if stream.read_u8().await? != HANDSHAKE_CONTINUE {
        return Err(refused());
    }
    let mut proof = [0; PROOF_SIZE];
    stream.read_exact(&mut proof).await?;
    let bytes = read_frame(stream, MAX_REQUEST).await?;
    auth(key, b"client", &[&client, server.as_bytes(), &bytes])?
        .verify_slice(&proof)
        .map_err(|_| refused())?;
    Ok((parse(&bytes)?, client, server))
}

pub(super) async fn reply<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    key: &Credential,
    (client, server): ([u8; 16], Uuid),
    result: Reply,
) -> io::Result<()> {
    let bytes = serde_json::to_vec(&result).map_err(io::Error::other)?;
    if bytes.len() > MAX_RESPONSE {
        return Err(io::ErrorKind::InvalidData.into());
    }
    write_frame(stream, &bytes).await?;
    stream
        .write_all(
            &auth(key, b"reply", &[&client, server.as_bytes(), &bytes])?
                .finalize()
                .into_bytes(),
        )
        .await?;
    // On Windows, keep the pipe alive until the peer has read the reply.
    if stream.read_u8().await? != 0 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(())
}
