use crate::infra::provider::traits::FeedProvider;
use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::{metadata::safe_text, protocol::Failure};
use crate::domain::account::Account;
use crate::domain::provider::{is_greader_managed_feed_remote_id, ProviderKind};
use crate::domain::types::{AccountId, FeedId, FolderId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_feed_tag::inbox::local_subscription_ids;
use crate::repository::{account::AccountRepository, feed::FeedRepository};
use crate::service::sync::freshrss::GReaderSession;

#[derive(Clone, PartialEq, Eq, Serialize)]
pub(super) struct Folder {
    pub id: String,
    pub name: String,
    #[serde(skip)]
    key: FolderId,
    #[serde(skip)]
    raw_name: String,
    #[serde(skip)]
    remote_id: Option<String>,
}

pub(super) fn list(conn: &Connection, account: &str) -> Result<Vec<Folder>, Failure> {
    // FolderRepository::find_by_account also repairs indexes. Listing must be read-only.
    let mut stmt = conn
        .prepare(
            "SELECT f.id,f.name,f.remote_id FROM folders f JOIN accounts a ON f.account_id=a.id
              WHERE a.id=?1 AND (a.kind='Local' OR (a.kind='FreshRss' AND length(f.remote_id)>0))",
        )
        .map_err(|_| Failure::Unavailable)?;
    let mut folders = stmt
        .query_map([account], |row| {
            let key: String = row.get(0)?;
            let raw_name: String = row.get(1)?;
            Ok(Folder {
                id: hex::encode(Sha256::digest(format!(
                    "urr:mcp:folder:v1:{account}\0{key}"
                ))),
                name: safe_text(raw_name.clone()),
                key: FolderId(key),
                raw_name,
                remote_id: row.get(2)?,
            })
        })
        .map_err(|_| Failure::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| Failure::Unavailable)?;
    folders.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    Ok(folders)
}

#[derive(Clone)]
struct Target {
    account: Account,
    feed: FeedId,
    url: String,
    remote_id: Option<String>,
}

impl PartialEq for Target {
    fn eq(&self, other: &Self) -> bool {
        self.account.id == other.account.id
            && self.account.kind == other.account.kind
            && self.account.server_url == other.account.server_url
            && self.account.username == other.account.username
            && self.feed == other.feed
            && self.url == other.url
            && self.remote_id == other.remote_id
    }
}
impl Eq for Target {}

#[derive(Clone, PartialEq, Eq, Serialize)]
pub(super) struct MovePlan {
    subscription_id: String,
    title: String,
    current_folder: Option<Box<Folder>>,
    destination_folder: Box<Folder>,
    #[serde(skip)]
    target: Box<Target>,
    #[serde(skip)]
    cache_reconciled: bool,
}

impl MovePlan {
    pub(super) fn changed(&self) -> bool {
        self.current_folder.as_deref() != Some(self.destination_folder.as_ref())
    }

    pub(super) fn requires_remote(&self) -> bool {
        self.target.account.kind == ProviderKind::FreshRss
    }
}

pub(super) fn plan(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
    folder_id: &str,
) -> Result<MovePlan, Failure> {
    let feed_id = local_subscription_ids(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .into_iter()
        .find_map(|(key, opaque)| (opaque == subscription_id).then_some(FeedId(key)))
        .ok_or(Failure::InvalidInput)?;
    let feed = SqliteFeedRepository::new(conn)
        .find_by_id(&feed_id)
        .map_err(|_| Failure::Unavailable)?
        .filter(|feed| feed.account_id.0 == account)
        .ok_or(Failure::InvalidInput)?;
    let account = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    let folders = list(conn, &account.id.0)?;
    let current_folder = feed
        .folder_id
        .map(|id| {
            folders
                .iter()
                .find(|f| f.key == id)
                .cloned()
                .ok_or(Failure::InvalidInput)
        })
        .transpose()?;
    let destination_folder = folders
        .iter()
        .find(|f| f.id == folder_id)
        .ok_or(Failure::InvalidInput)?;
    match account.kind {
        ProviderKind::FreshRss => {
            if !is_greader_managed_feed_remote_id(feed.remote_id.as_deref()) {
                return Err(Failure::InvalidInput);
            }
            for picked in current_folder
                .iter()
                .chain(std::iter::once(destination_folder))
            {
                if folders
                    .iter()
                    .any(|other| other.key != picked.key && other.raw_name == picked.raw_name)
                {
                    return Err(Failure::InvalidInput);
                }
            }
        }
        ProviderKind::Local => (),
        ProviderKind::Quarantined => return Err(Failure::AccessDenied),
    }
    Ok(MovePlan {
        subscription_id: subscription_id.to_owned(),
        title: safe_text(feed.title),
        current_folder: current_folder.map(Box::new),
        destination_folder: Box::new(destination_folder.clone()),
        cache_reconciled: false,
        target: Box::new(Target {
            account,
            feed: feed_id,
            url: feed.url,
            remote_id: feed.remote_id,
        }),
    })
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq)]
pub(super) struct MoveRecovery {
    source_id: Option<String>,
    fingerprint: String,
}

impl MovePlan {
    pub(super) fn recovery(&self) -> MoveRecovery {
        let target = &self.target;
        fn folder(f: &Folder) -> (&FolderId, &Option<String>, &str) {
            (&f.key, &f.remote_id, &f.raw_name)
        }
        let binding = serde_json::json!([
            target.account.id,
            target.account.server_url,
            target.account.username,
            target.feed,
            target.url,
            target.remote_id,
            self.current_folder.as_deref().map(folder),
            folder(&self.destination_folder)
        ]);
        MoveRecovery {
            source_id: self.current_folder.as_ref().map(|f| f.id.clone()),
            fingerprint: hex::encode(Sha256::digest(binding.to_string())),
        }
    }
}

pub(super) fn resume(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
    folder_id: &str,
    recovery: &MoveRecovery,
) -> Result<MovePlan, Failure> {
    let mut pending = plan(conn, account, subscription_id, folder_id)?;
    // Normal sync may already have refreshed the cache after an uncertain POST.
    if !pending.changed() {
        pending.cache_reconciled = true;
        pending.current_folder = recovery
            .source_id
            .as_ref()
            .map(|id| {
                list(conn, account)?
                    .into_iter()
                    .find(|f| f.id == *id)
                    .map(Box::new)
                    .ok_or(Failure::PreviewChanged)
            })
            .transpose()?;
    }
    if !pending.requires_remote() || !pending.changed() || pending.recovery() != *recovery {
        return Err(Failure::PreviewChanged);
    }
    Ok(pending)
}

pub(super) struct RemoteMove {
    edit: Option<(GReaderSession, MovePlan)>,
}

impl RemoteMove {
    pub(super) async fn send(self) -> Result<(), Failure> {
        let Some((session, plan)) = self.edit else {
            return Ok(());
        };
        session
            .move_subscription(
                plan.target
                    .remote_id
                    .as_deref()
                    .ok_or(Failure::InvalidInput)?,
                Some(&plan.destination_folder.raw_name),
                plan.current_folder.as_ref().map(|f| f.raw_name.as_str()),
            )
            .await
            .map_err(|_| Failure::Unavailable)
    }
}

pub(super) async fn prepare_remote(
    plan: &MovePlan,
    retry_pending: bool,
) -> Result<RemoteMove, Failure> {
    let session = GReaderSession::establish(&plan.target.account)
        .await
        .map_err(|_| Failure::Unavailable)?;
    prepare_with_session(plan, retry_pending, session).await
}

pub(super) async fn prepare_with_session(
    plan: &MovePlan,
    retry_pending: bool,
    session: GReaderSession,
) -> Result<RemoteMove, Failure> {
    let provider = session.provider();
    let memberships = provider
        .subscription_folder_membership(
            plan.target
                .remote_id
                .as_deref()
                .ok_or(Failure::InvalidInput)?,
            &plan.target.url,
        )
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::PreviewChanged)?;
    let current = match memberships.as_slice() {
        [] => None,
        [only] => Some(only.as_str()),
        _ => return Err(Failure::PreviewChanged),
    };
    let folders = provider
        .get_folders()
        .await
        .map_err(|_| Failure::Unavailable)?;
    let exists = |folder: &Folder| {
        folders
            .iter()
            .filter(|remote| {
                Some(&remote.remote_id) == folder.remote_id.as_ref()
                    && remote.name == folder.raw_name
            })
            .count()
            == 1
    };
    if !exists(&plan.destination_folder) {
        return Err(Failure::PreviewChanged);
    }
    if (retry_pending || !plan.changed()) && current == plan.destination_folder.remote_id.as_deref()
    {
        return Ok(RemoteMove { edit: None });
    }
    if plan.cache_reconciled
        || current
            != plan
                .current_folder
                .as_ref()
                .and_then(|f| f.remote_id.as_deref())
        || plan
            .current_folder
            .as_deref()
            .is_some_and(|folder| !exists(folder))
    {
        return Err(Failure::PreviewChanged);
    }
    Ok(RemoteMove {
        edit: Some((session, plan.clone())),
    })
}

pub(super) fn apply(tx: &Transaction<'_>, expected: &MovePlan) -> Result<(), Failure> {
    if expected.cache_reconciled {
        let current = resume(
            tx,
            &expected.target.account.id.0,
            &expected.subscription_id,
            &expected.destination_folder.id,
            &expected.recovery(),
        )?;
        return if current == *expected {
            Ok(())
        } else {
            Err(Failure::PreviewChanged)
        };
    }
    let current = plan(
        tx,
        &expected.target.account.id.0,
        &expected.subscription_id,
        &expected.destination_folder.id,
    )?;
    if current != *expected {
        return Err(Failure::PreviewChanged);
    }
    if expected.changed() {
        SqliteFeedRepository::new(tx)
            .update_folder(
                &expected.target.feed,
                Some(&expected.destination_folder.key),
            )
            .map_err(|_| Failure::Unavailable)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
