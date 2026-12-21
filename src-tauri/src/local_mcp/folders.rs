use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{Connection, Transaction};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

use super::{metadata::safe_text, protocol::Failure};
use crate::domain::account::Account;
use crate::domain::provider::{is_greader_managed_feed_remote_id, ProviderKind};
use crate::domain::types::{AccountId, FeedId, FolderId};
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_feed::SqliteFeedRepository;
use crate::infra::db::sqlite_feed_tag::inbox::local_subscription_ids;
use crate::repository::{account::AccountRepository, feed::FeedRepository};

mod create;
mod delete;
mod delete_remote;
mod remote;
mod rename;
mod rename_remote;
use create::was_created_by_mcp;
pub(super) use create::{apply_create, plan_create, CreateFolderPlan};
pub(super) use delete::{apply_delete, plan_delete, DeleteFolderPlan};
pub(super) use delete_remote::delete_remote;
#[cfg(test)]
pub(super) use delete_remote::delete_with_session;
pub(super) use remote::prepare_remote;
#[cfg(test)]
pub(super) use remote::prepare_with_session;
pub(super) use rename::{
    apply_rename, plan_rename, resume_rename, RenameFolderPlan, RenameRecovery,
};
pub(super) use rename_remote::prepare_rename_remote;
#[cfg(test)]
pub(super) use rename_remote::rename_with_session;

pub(super) fn fold(name: &str) -> String {
    name.nfd()
        .filter(|ch| !is_combining_mark(*ch))
        .flat_map(char::to_lowercase)
        .collect()
}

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

fn opaque_id(account: &str, key: &str) -> String {
    hex::encode(Sha256::digest(format!(
        "urr:mcp:folder:v1:{account}\0{key}"
    )))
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
                id: opaque_id(account, &key),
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

pub(super) fn subscription_folder_ids(
    conn: &Connection,
    account: &str,
) -> Result<BTreeMap<String, String>, Failure> {
    let folders = list(conn, account)?
        .into_iter()
        .map(|folder| (folder.key.0, folder.id))
        .collect::<BTreeMap<_, _>>();
    if folders.is_empty() {
        return Ok(BTreeMap::new());
    }
    let subscriptions = local_subscription_ids(conn, account).map_err(|_| Failure::Unavailable)?;
    let mut stmt = conn
        .prepare("SELECT id, folder_id FROM feeds WHERE account_id=?1 AND folder_id IS NOT NULL")
        .map_err(|_| Failure::Unavailable)?;
    let rows = stmt
        .query_map([account], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|_| Failure::Unavailable)?;
    let mut mapped = BTreeMap::new();
    for row in rows {
        let (feed_key, folder_key) = row.map_err(|_| Failure::Unavailable)?;
        if let (Some(sub_id), Some(folder_id)) =
            (subscriptions.get(&feed_key), folders.get(&folder_key))
        {
            mapped.insert(sub_id.clone(), folder_id.clone());
        }
    }
    Ok(mapped)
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
    #[serde(skip)]
    destination_created_locally: bool,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
pub(super) struct BatchMovePlan {
    pub(super) destination_folder: Folder,
    pub(super) moves: Vec<MovePlan>,
}

impl MovePlan {
    pub(super) fn changed(&self) -> bool {
        self.current_folder.as_deref() != Some(self.destination_folder.as_ref())
    }

    pub(super) fn requires_remote(&self) -> bool {
        self.target.account.kind == ProviderKind::FreshRss
    }
}

impl BatchMovePlan {
    pub(super) fn changed_count(&self) -> usize {
        self.moves.iter().filter(|item| item.changed()).count()
    }

    pub(super) fn changed(&self) -> bool {
        self.moves.iter().any(MovePlan::changed)
    }

    pub(super) fn requires_remote(&self) -> bool {
        self.moves.first().is_some_and(MovePlan::requires_remote)
    }

    pub(super) fn recovery(&self) -> Vec<MoveRecovery> {
        self.moves.iter().map(MovePlan::recovery).collect()
    }
}

fn plan_many(
    conn: &Connection,
    account: &str,
    subscription_ids: &[String],
    folder_id: &str,
) -> Result<(Folder, Vec<MovePlan>), Failure> {
    if subscription_ids.is_empty() {
        return Err(Failure::InvalidInput);
    }
    let feeds_by_opaque = local_subscription_ids(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .into_iter()
        .map(|(key, opaque)| (opaque, FeedId(key)))
        .collect::<BTreeMap<_, _>>();
    let account = SqliteAccountRepository::new(conn)
        .find_by_id(&AccountId(account.to_owned()))
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    let folders = list(conn, &account.id.0)?;
    let destination_folder = folders
        .iter()
        .find(|f| f.id == folder_id)
        .ok_or(Failure::InvalidInput)?;
    let destination_created_locally = account.kind == ProviderKind::FreshRss
        && was_created_by_mcp(conn, &account.id.0, &destination_folder.id)?;
    let feed_repo = SqliteFeedRepository::new(conn);
    let mut moves = Vec::with_capacity(subscription_ids.len());
    for subscription_id in subscription_ids {
        let feed_id = feeds_by_opaque
            .get(subscription_id)
            .cloned()
            .ok_or(Failure::InvalidInput)?;
        let feed = feed_repo
            .find_by_id(&feed_id)
            .map_err(|_| Failure::Unavailable)?
            .filter(|feed| feed.account_id == account.id)
            .ok_or(Failure::InvalidInput)?;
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
        moves.push(MovePlan {
            subscription_id: subscription_id.clone(),
            title: safe_text(feed.title),
            current_folder: current_folder.map(Box::new),
            destination_folder: Box::new(destination_folder.clone()),
            cache_reconciled: false,
            destination_created_locally,
            target: Box::new(Target {
                account: account.clone(),
                feed: feed_id,
                url: feed.url,
                remote_id: feed.remote_id,
            }),
        });
    }
    Ok((destination_folder.clone(), moves))
}

pub(super) fn plan(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
    folder_id: &str,
) -> Result<MovePlan, Failure> {
    let (_, mut moves) = plan_many(conn, account, &[subscription_id.to_owned()], folder_id)?;
    moves.pop().ok_or(Failure::InvalidInput)
}

pub(super) fn plan_batch(
    conn: &Connection,
    account: &str,
    subscription_ids: &BTreeSet<String>,
    folder_id: &str,
) -> Result<BatchMovePlan, Failure> {
    let ids = subscription_ids.iter().cloned().collect::<Vec<_>>();
    let (destination_folder, moves) = plan_many(conn, account, &ids, folder_id)?;
    Ok(BatchMovePlan {
        destination_folder,
        moves,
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

fn resume_item(
    mut pending: MovePlan,
    folder_id: &str,
    recovery: &MoveRecovery,
    folders: &[Folder],
    allow_already_settled: bool,
) -> Result<MovePlan, Failure> {
    if !pending.requires_remote() {
        return Err(Failure::PreviewChanged);
    }
    if allow_already_settled && recovery.source_id.as_deref() == Some(folder_id) {
        if pending.changed() || pending.recovery() != *recovery {
            return Err(Failure::PreviewChanged);
        }
        return Ok(pending);
    }
    // Normal sync may already have refreshed the cache after an uncertain POST.
    if !pending.changed() {
        pending.cache_reconciled = true;
        pending.current_folder = recovery
            .source_id
            .as_ref()
            .map(|id| {
                folders
                    .iter()
                    .find(|f| f.id == *id)
                    .cloned()
                    .map(Box::new)
                    .ok_or(Failure::PreviewChanged)
            })
            .transpose()?;
    }
    if !pending.changed() || pending.recovery() != *recovery {
        return Err(Failure::PreviewChanged);
    }
    Ok(pending)
}

pub(super) fn resume(
    conn: &Connection,
    account: &str,
    subscription_id: &str,
    folder_id: &str,
    recovery: &MoveRecovery,
) -> Result<MovePlan, Failure> {
    let pending = plan(conn, account, subscription_id, folder_id)?;
    let folders = list(conn, account)?;
    resume_item(pending, folder_id, recovery, &folders, false)
}

pub(super) fn resume_batch(
    conn: &Connection,
    account: &str,
    subscription_ids: &BTreeSet<String>,
    folder_id: &str,
    recoveries: &[MoveRecovery],
) -> Result<BatchMovePlan, Failure> {
    let batch = plan_batch(conn, account, subscription_ids, folder_id)?;
    if batch.moves.len() != recoveries.len() {
        return Err(Failure::PreviewChanged);
    }
    let folders = list(conn, account)?;
    let moves = batch
        .moves
        .into_iter()
        .zip(recoveries)
        .map(|(item, recovery)| resume_item(item, folder_id, recovery, &folders, true))
        .collect::<Result<Vec<_>, _>>()?;
    let resumed = BatchMovePlan {
        destination_folder: batch.destination_folder,
        moves,
    };
    if !resumed.changed() {
        return Err(Failure::PreviewChanged);
    }
    Ok(resumed)
}

fn apply_item(
    tx: &Transaction<'_>,
    expected: &MovePlan,
    allow_settled: bool,
) -> Result<(), Failure> {
    if expected.cache_reconciled {
        let folders = list(tx, &expected.target.account.id.0)?;
        let raw = plan(
            tx,
            &expected.target.account.id.0,
            &expected.subscription_id,
            &expected.destination_folder.id,
        )?;
        let current = resume_item(
            raw,
            &expected.destination_folder.id,
            &expected.recovery(),
            &folders,
            allow_settled,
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

pub(super) fn apply(tx: &Transaction<'_>, expected: &MovePlan) -> Result<(), Failure> {
    apply_item(tx, expected, false)
}

pub(super) fn apply_batch(tx: &Transaction<'_>, expected: &BatchMovePlan) -> Result<(), Failure> {
    for item in &expected.moves {
        apply_item(tx, item, true)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
