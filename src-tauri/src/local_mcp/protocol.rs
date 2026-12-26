use std::io;
use std::time::Duration;

use hmac::{Hmac, KeyInit, Mac};
use rmcp::schemars;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::time::{timeout_at, Instant};
use uuid::Uuid;
use zeroize::Zeroizing;

use super::write::{
    Assign, Control, Create, CreateMuteKeyword, DeleteFolder, DeleteLabel, DeleteMuteKeyword, Mode,
    MoveSubscriptionsToFolder, MoveToFolder, Mutation, RenameFolder, RenameLabel,
    RenameSubscription, SetLabels, Unsubscribe, UpdateMuteKeyword,
};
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
    ListFolders,
    ListStarred,
    ListMuteKeywords,
    CreateMuteKeyword(CreateMuteKeyword),
    UpdateMuteKeyword(UpdateMuteKeyword),
    DeleteMuteKeyword(DeleteMuteKeyword),
    CreateLabel(Create),
    CreateFolder(Create),
    DeleteFolder(DeleteFolder),
    RenameFolder(RenameFolder),
    DeleteLabel(DeleteLabel),
    RenameLabel(RenameLabel),
    RenameSubscription(RenameSubscription),
    Unsubscribe(Unsubscribe),
    AddLabelAssignments(Assign),
    RemoveLabelAssignments(Assign),
    SetSubscriptionLabels(SetLabels),
    MoveSubscriptionToFolder(MoveToFolder),
    MoveSubscriptionsToFolder(MoveSubscriptionsToFolder),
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

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct SubscriptionFilter {
    pub folder_id: Option<String>,
    pub label_id: Option<String>,
    pub source_kind: Option<String>,
    pub site_domain: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Request {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    pub operation: Operation,
    pub page: Page,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subscription_filter: Option<SubscriptionFilter>,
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
                    Operation::ListSubscriptions
                    | Operation::ListFolders
                    | Operation::ListStarred => is_digest(id),
                    Operation::ListLabels | Operation::ListMuteKeywords => is_uuid(id),
                    _ => false,
                })
        {
            return Err(Failure::InvalidInput);
        }
        if self.page.limit.is_some() && self.operation.is_write() {
            return Err(Failure::InvalidInput);
        }
        if self.subscription_filter.as_ref().is_some_and(|filter| {
            !matches!(self.operation, Operation::ListSubscriptions)
                || filter.folder_id.as_deref().is_some_and(str::is_empty)
                || filter.label_id.as_deref().is_some_and(str::is_empty)
                || filter
                    .source_kind
                    .as_deref()
                    .is_some_and(|kind| !matches!(kind, "publisher" | "transform" | "unknown"))
                || filter.site_domain.as_deref().is_some_and(|domain| {
                    !crate::domain::site_domain::is_normalized_domain_literal(domain)
                })
        }) {
            return Err(Failure::InvalidInput);
        }
        self.operation.validated_write()?;
        Ok(usize::from(limit))
    }
}

impl Operation {
    pub(super) fn is_write(&self) -> bool {
        !matches!(
            self,
            Self::ResolveAccount
                | Self::ListSubscriptions
                | Self::ListLabels
                | Self::ListFolders
                | Self::ListStarred
                | Self::ListMuteKeywords
        )
    }

    pub(super) fn is_move_apply(&self) -> bool {
        matches!(
            self,
            Self::MoveSubscriptionToFolder(move_to) if move_to.change.mode == Mode::Apply
        ) || matches!(
            self,
            Self::MoveSubscriptionsToFolder(move_to) if move_to.change.mode == Mode::Apply
        ) || matches!(
            self,
            Self::DeleteFolder(delete) if delete.change.mode == Mode::Apply
        )
    }

    pub(super) fn is_rename_apply(&self) -> bool {
        matches!(
            self,
            Self::RenameFolder(rename) if rename.change.mode == Mode::Apply
        )
    }

    pub(super) fn is_subscription_rename_apply(&self) -> bool {
        matches!(
            self,
            Self::RenameSubscription(rename) if rename.change.mode == Mode::Apply
        )
    }

    pub(super) fn is_unsubscribe_apply(&self) -> bool {
        matches!(
            self,
            Self::Unsubscribe(unsubscribe) if unsubscribe.change.mode == Mode::Apply
        )
    }

    pub(super) fn response_deadline(&self, deadline: Instant) -> Instant {
        if self.is_move_apply()
            || self.is_rename_apply()
            || self.is_subscription_rename_apply()
            || self.is_unsubscribe_apply()
        {
            Instant::now() + Duration::from_secs(90)
        } else {
            deadline
        }
    }

    pub(super) fn requires_organization(&self) -> bool {
        matches!(
            self,
            Self::ListFolders
                | Self::CreateLabel(_)
                | Self::AddLabelAssignments(_)
                | Self::CreateMuteKeyword(_)
                | Self::UpdateMuteKeyword(_)
                | Self::DeleteMuteKeyword(_)
                | Self::CreateFolder(_)
                | Self::DeleteFolder(_)
                | Self::RenameFolder(_)
                | Self::DeleteLabel(_)
                | Self::RenameLabel(_)
                | Self::RenameSubscription(_)
                | Self::Unsubscribe(_)
                | Self::RemoveLabelAssignments(_)
                | Self::SetSubscriptionLabels(_)
                | Self::MoveSubscriptionToFolder(_)
                | Self::MoveSubscriptionsToFolder(_)
        )
    }

    pub(super) fn validated_write(&self) -> Result<Option<(&Control, Mutation)>, Failure> {
        match self {
            Self::CreateMuteKeyword(data) => Ok(Some((&data.change, data.validated()?))),
            Self::UpdateMuteKeyword(data) => Ok(Some((&data.change, data.validated()?))),
            Self::DeleteMuteKeyword(data) => Ok(Some((&data.change, data.validated()?))),
            Self::CreateLabel(data) => Ok(Some((&data.change, data.validated()?))),
            Self::CreateFolder(data) => Ok(Some((&data.change, data.validated_folder()?))),
            Self::DeleteFolder(data) => Ok(Some((&data.change, data.validated()?))),
            Self::RenameFolder(data) => Ok(Some((&data.change, data.validated()?))),
            Self::DeleteLabel(data) => Ok(Some((&data.change, data.validated()?))),
            Self::RenameLabel(data) => Ok(Some((&data.change, data.validated()?))),
            Self::RenameSubscription(data) => Ok(Some((&data.change, data.validated()?))),
            Self::Unsubscribe(data) => Ok(Some((&data.change, data.validated()?))),
            Self::AddLabelAssignments(data) => Ok(Some((&data.change, data.validated(false)?))),
            Self::RemoveLabelAssignments(data) => Ok(Some((&data.change, data.validated(true)?))),
            Self::SetSubscriptionLabels(data) => Ok(Some((&data.change, data.validated()?))),
            Self::MoveSubscriptionToFolder(data) => Ok(Some((&data.change, data.validated()?))),
            Self::MoveSubscriptionsToFolder(data) => Ok(Some((&data.change, data.validated()?))),
            _ => Ok(None),
        }
    }
}

#[derive(Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Failure {
    AppNotRunning,
    PairingUnavailable,
    ConnectionDenied,
    AccessDenied,
    InvalidInput,
    TooManyAssignmentChanges,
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
            Self::PairingUnavailable => "pairing_unavailable",
            Self::ConnectionDenied => "connection_denied",
            Self::AccessDenied => "access_denied",
            Self::InvalidInput => "invalid_input",
            Self::TooManyAssignmentChanges => "too_many_assignment_changes",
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

#[cfg(test)]
pub(super) async fn call<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    key: &Credential,
    request: Request,
) -> io::Result<Reply> {
    call_until(stream, key, request, Instant::now() + TIMEOUT).await
}

pub(super) async fn call_until<S: AsyncRead + AsyncWrite + Unpin>(
    stream: &mut S,
    key: &Credential,
    request: Request,
    deadline: Instant,
) -> io::Result<Reply> {
    let (client, server) = timeout_at(deadline, async {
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
        Ok::<_, io::Error>((client, server))
    })
    .await
    .map_err(io::Error::from)??;
    timeout_at(request.operation.response_deadline(deadline), async {
        let mut proof = [0; PROOF_SIZE];
        let bytes = read_frame(stream, MAX_RESPONSE).await?;
        stream.read_exact(&mut proof).await?;
        auth(key, b"reply", &[client.as_bytes(), &server, &bytes])?
            .verify_slice(&proof)
            .map_err(|_| refused())?;
        let reply = parse(&bytes)?;
        stream.write_u8(0).await?;
        Ok(reply)
    })
    .await
    .map_err(io::Error::from)?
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
