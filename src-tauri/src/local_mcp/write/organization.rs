use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::domain::error::DomainError;
use crate::domain::feed_tag::{FeedTag, FeedTagChange};
use crate::domain::mute_keyword::{MuteKeyword, MuteKeywordScope};
use crate::domain::types::AccountId;
use crate::infra::db::sqlite_article::mark_muted_unread_as_read_with_conn;
use crate::infra::db::sqlite_feed_tag::{inbox, SqliteFeedTagRepository};
use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
use crate::repository::mute_keyword::MuteKeywordRepository;

use super::write_session::{request_digest, MAX_PREVIEWS, PREVIEW_TTL};
use super::{
    folders, label_delete, label_rename,
    metadata::safe_text,
    protocol::Failure,
    subscription_rename, unsubscribe,
    write::{Control, Mutation, MAX_ASSIGNMENTS},
};

#[derive(Default)]
pub(super) struct OrganizationWrites {
    previews: BTreeMap<(Uuid, Uuid), Preview>,
}

#[derive(Clone, PartialEq, Eq)]
pub(super) enum Plan {
    Create {
        id: String,
        name: String,
    },
    CreateMuteKeyword {
        keyword: String,
        scope: MuteKeywordScope,
    },
    UpdateMuteKeyword {
        id: String,
        keyword: String,
        previous_scope: MuteKeywordScope,
        scope: MuteKeywordScope,
    },
    DeleteMuteKeyword {
        id: String,
        keyword: String,
        scope: MuteKeywordScope,
    },
    CreateFolder(folders::CreateFolderPlan),
    DeleteFolder(folders::DeleteFolderPlan),
    RenameFolder(folders::RenameFolderPlan),
    DeleteLabel(label_delete::DeletePlan),
    RenameLabel(label_rename::RenamePlan),
    RenameSubscription(subscription_rename::RenamePlan),
    Unsubscribe(unsubscribe::UnsubscribePlan),
    Tags(Vec<LinkChange>),
    Move(folders::MovePlan),
    MoveBatch(folders::BatchMovePlan),
}

#[derive(Clone, PartialEq, Eq)]
pub(super) struct LinkChange {
    feed: String,
    subscription: String,
    tag: String,
    name: String,
    add: bool,
}

struct Preview {
    id: Uuid,
    mutation: Mutation,
    plan: Plan,
    created_at: Instant,
}

pub(super) enum Prepared {
    Replay(Value),
    Apply {
        plan: Plan,
        digest: String,
        pending: bool,
        settled: bool,
        preview_matches: bool,
    },
}

pub(super) use super::organization_pending::{clear_pending, record_pending};

impl OrganizationWrites {
    fn expire(&mut self) {
        self.previews
            .retain(|_, p| p.created_at.elapsed() <= PREVIEW_TTL);
    }

    pub(super) fn preview(
        &mut self,
        conn: &Connection,
        account: &str,
        client: Uuid,
        control: &Control,
        mutation: Mutation,
    ) -> Result<Value, Failure> {
        self.expire();
        let key = (client, control.request_id);
        if let Some(preview) = self.previews.get(&key) {
            if preview.mutation != mutation {
                return Err(Failure::RequestIdConflict);
            }
            return Ok(preview.result());
        }
        if self.previews.len() >= MAX_PREVIEWS {
            return Err(Failure::Busy);
        }
        let id = Uuid::new_v4();
        let plan = plan(conn, account, &mutation, id)?;
        let preview = Preview {
            id,
            mutation,
            plan,
            created_at: Instant::now(),
        };
        let result = preview.result();
        self.previews.insert(key, preview);
        Ok(result)
    }

    pub(super) fn prepare(
        &mut self,
        conn: &Connection,
        account: &str,
        grant: &str,
        client: Uuid,
        control: &Control,
        mutation: &Mutation,
    ) -> Result<Prepared, Failure> {
        self.expire();
        let preview_id = control.preview_id.ok_or(Failure::PreviewRequired)?;
        let digest = request_digest(preview_id, mutation)?;
        if let Some(result) = replay_receipt(conn, grant, control.request_id, &digest)? {
            return Ok(Prepared::Replay(result));
        }
        if let Some((recorded, recovery)) = load_pending_recovery(conn, grant, control.request_id)?
        {
            if recorded != digest {
                return Err(Failure::RequestIdConflict);
            }
            let plan = resume_pending_plan(conn, account, mutation, &recovery)?;
            return Ok(Prepared::Apply {
                plan,
                digest,
                pending: true,
                settled: false,
                preview_matches: true,
            });
        }
        let preview = self.find_preview(client, preview_id, control.request_id)?;
        if preview.mutation != *mutation {
            return Err(Failure::PreviewChanged);
        }
        let current = plan(conn, account, mutation, preview_id).map_err(|error| {
            if error == Failure::InvalidInput {
                Failure::PreviewChanged
            } else {
                error
            }
        })?;
        let (settled, preview_matches) = compare_preview(preview, &current)?;
        Ok(Prepared::Apply {
            plan: current,
            digest,
            pending: false,
            settled,
            preview_matches,
        })
    }

    fn find_preview(
        &self,
        client: Uuid,
        preview_id: Uuid,
        request_id: Uuid,
    ) -> Result<&Preview, Failure> {
        let (key, preview) = self
            .previews
            .iter()
            .find(|((owner, _), p)| *owner == client && p.id == preview_id)
            .ok_or(Failure::PreviewRequired)?;
        if key.1 == request_id {
            return Err(Failure::InvalidInput);
        }
        Ok(preview)
    }

    pub(super) fn complete(&mut self, control: &Control) {
        self.previews
            .retain(|_, p| Some(p.id) != control.preview_id);
    }
}

fn replay_receipt(
    conn: &Connection,
    grant: &str,
    request_id: Uuid,
    digest: &str,
) -> Result<Option<Value>, Failure> {
    let Some((recorded, result)) = conn
        .query_row(
            "SELECT request_digest, result FROM local_mcp_organization_receipts WHERE grant_id=?1 AND request_id=?2",
            params![grant, request_id.to_string()],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|_| Failure::Unavailable)?
    else {
        return Ok(None);
    };
    if recorded != digest {
        return Err(Failure::RequestIdConflict);
    }
    serde_json::from_str(&result)
        .map(Some)
        .map_err(|_| Failure::Unavailable)
}

fn load_pending_recovery(
    conn: &Connection,
    grant: &str,
    request_id: Uuid,
) -> Result<Option<(String, String)>, Failure> {
    conn.query_row(
        "SELECT request_digest, recovery FROM local_mcp_pending_folder_moves WHERE grant_id=?1 AND request_id=?2",
        params![grant, request_id.to_string()],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
    )
    .optional()
    .map_err(|_| Failure::Unavailable)
}

fn resume_pending_plan(
    conn: &Connection,
    account: &str,
    mutation: &Mutation,
    recovery: &str,
) -> Result<Plan, Failure> {
    match mutation {
        Mutation::MoveToFolder {
            subscription_id,
            folder_id,
        } => {
            let recovery = serde_json::from_str(recovery).map_err(|_| Failure::Unavailable)?;
            folders::resume(conn, account, subscription_id, folder_id, &recovery).map(Plan::Move)
        }
        Mutation::MoveSubscriptionsToFolder {
            subscription_ids,
            folder_id,
        } => {
            let recoveries: Vec<folders::MoveRecovery> =
                serde_json::from_str(recovery).map_err(|_| Failure::Unavailable)?;
            folders::resume_batch(conn, account, subscription_ids, folder_id, &recoveries)
                .map(Plan::MoveBatch)
        }
        Mutation::RenameFolder { folder_id, name } => {
            let recovery: folders::RenameRecovery =
                serde_json::from_str(recovery).map_err(|_| Failure::Unavailable)?;
            folders::resume_rename(conn, account, folder_id, name, &recovery)
                .map(Plan::RenameFolder)
        }
        _ => Err(Failure::RequestIdConflict),
    }
}

fn compare_preview(preview: &Preview, current: &Plan) -> Result<(bool, bool), Failure> {
    if current == &preview.plan {
        return Ok((false, true));
    }
    let settled = matches!(
        (&preview.plan, current),
        (Plan::RenameSubscription(expected), Plan::RenameSubscription(current))
            if expected.settles(current)
    );
    let allowed_recovery = matches!(
        (&preview.plan, current),
        (Plan::Unsubscribe(expected), Plan::Unsubscribe(current))
            if current.fresh_rss() && expected.same_target(current)
    );
    if !settled && !allowed_recovery {
        return Err(Failure::PreviewChanged);
    }
    Ok((settled, !allowed_recovery))
}

impl Preview {
    fn result(&self) -> Value {
        let mut result = self.plan.summary();
        result["status"] = json!("preview");
        result["preview_id"] = json!(self.id);
        result
    }
}

impl Plan {
    pub(super) fn requires_maintenance(&self) -> bool {
        match self {
            Self::CreateFolder(_)
            | Self::DeleteFolder(_)
            | Self::RenameFolder(_)
            | Self::RenameSubscription(_)
            | Self::Unsubscribe(_) => true,
            Self::Move(folder) => folder.changed() || folder.requires_remote(),
            Self::MoveBatch(batch) => batch.changed() || batch.requires_remote(),
            Self::Create { .. }
            | Self::CreateMuteKeyword { .. }
            | Self::UpdateMuteKeyword { .. }
            | Self::DeleteMuteKeyword { .. }
            | Self::DeleteLabel(_)
            | Self::RenameLabel(_)
            | Self::Tags(_) => false,
        }
    }

    pub(super) fn deleted_folder(&self) -> Option<&folders::DeleteFolderPlan> {
        match self {
            Self::DeleteFolder(folder) => Some(folder),
            _ => None,
        }
    }

    pub(super) fn renamed_folder(&self) -> Option<&folders::RenameFolderPlan> {
        match self {
            Self::RenameFolder(folder) => Some(folder),
            _ => None,
        }
    }

    pub(super) fn renamed_subscription(&self) -> Option<&subscription_rename::RenamePlan> {
        match self {
            Self::RenameSubscription(rename) => Some(rename),
            _ => None,
        }
    }

    pub(super) fn unsubscribed_subscription(&self) -> Option<&unsubscribe::UnsubscribePlan> {
        match self {
            Self::Unsubscribe(unsubscribe) => Some(unsubscribe),
            _ => None,
        }
    }

    pub(super) fn remote_moves(&self) -> Option<&[folders::MovePlan]> {
        match self {
            Self::Move(folder) if folder.requires_remote() => Some(std::slice::from_ref(folder)),
            Self::MoveBatch(batch) if batch.requires_remote() => Some(&batch.moves),
            _ => None,
        }
    }

    pub(super) fn has_folder_changes(&self) -> bool {
        match self {
            Self::Move(folder) => folder.changed(),
            Self::MoveBatch(batch) => batch.changed(),
            _ => false,
        }
    }

    fn summary(&self) -> Value {
        match self {
            Self::Create { id, name } => {
                json!({"label_id": id, "label_name": name, "labels_to_create": 1, "assignments_to_add": 0})
            }
            Self::CreateMuteKeyword { keyword, scope } => json!({
                "keyword": safe_text(keyword.clone()),
                "scope": scope.as_str(),
                "mute_keywords_to_create": 1,
            }),
            Self::UpdateMuteKeyword {
                id,
                keyword,
                previous_scope,
                scope,
            } => json!({
                "mute_keyword_id": id,
                "keyword": safe_text(keyword.clone()),
                "previous_scope": previous_scope.as_str(),
                "scope": scope.as_str(),
                "mute_keywords_to_update": 1,
            }),
            Self::DeleteMuteKeyword { id, keyword, scope } => json!({
                "mute_keyword_id": id,
                "keyword": safe_text(keyword.clone()),
                "scope": scope.as_str(),
                "mute_keywords_to_delete": 1,
            }),
            Self::CreateFolder(folder) => {
                json!({"folder_id": folder.id, "folder_name": folder.name, "folders_to_create": 1})
            }
            Self::DeleteFolder(folder) => folder.summary(),
            Self::RenameFolder(folder) => folder.summary(),
            Self::DeleteLabel(delete) => delete.summary(),
            Self::RenameLabel(rename) => rename.summary(),
            Self::RenameSubscription(rename) => rename.summary(),
            Self::Unsubscribe(unsubscribe) => unsubscribe.summary(),
            Self::Tags(changes) => json!({
                "labels_to_create": 0,
                "label_id": null,
                "assignments_to_add": changes.iter().filter(|change| change.add).count(),
                "assignments_to_remove": changes.iter().filter(|change| !change.add).count(),
                "changes": changes.iter().map(|change| json!({
                    "subscription_id": change.subscription,
                    "label_id": change.tag,
                    "label_name": safe_text(change.name.clone()),
                    "action": if change.add { "add" } else { "remove" },
                })).collect::<Vec<_>>(),
            }),
            Self::Move(plan) => {
                json!({"move": plan, "subscriptions_to_move": usize::from(plan.changed())})
            }
            Self::MoveBatch(batch) => json!({
                "destination_folder": batch.destination_folder,
                "moves": batch.moves,
                "subscriptions_to_move": batch.changed_count(),
            }),
        }
    }

    pub(super) fn apply(
        &self,
        tx: &Transaction<'_>,
        account: &str,
        grant: &str,
        control: &Control,
        digest: &str,
    ) -> Result<(Value, bool), Failure> {
        let (result, changed) = match self {
            Self::Create { id, name } => apply_create_tag(tx, account, id, name)?,
            Self::CreateMuteKeyword { keyword, scope } => {
                apply_create_mute_keyword(tx, keyword, scope)?
            }
            Self::UpdateMuteKeyword {
                id,
                previous_scope,
                scope,
                ..
            } => apply_update_mute_keyword(tx, account, id, previous_scope, scope)?,
            Self::DeleteMuteKeyword { id, keyword, scope } => {
                apply_delete_mute_keyword(tx, id, keyword, scope)?
            }
            Self::CreateFolder(folder) => apply_create_folder(tx, folder, control)?,
            Self::DeleteFolder(folder) => {
                folders::apply_delete(tx, folder)?;
                (folder.result(), true)
            }
            Self::RenameFolder(folder) => {
                folders::apply_rename(tx, folder)?;
                (folder.result(), folder.changed())
            }
            Self::DeleteLabel(delete) => (delete.apply(tx, account)?, true),
            Self::RenameLabel(rename) => (rename.apply(tx, account)?, true),
            Self::RenameSubscription(rename) => (rename.apply(tx, account)?, rename.changed()),
            Self::Unsubscribe(unsubscribe) => (unsubscribe.apply(tx, account)?, true),
            Self::Tags(changes) => apply_tag_changes(tx, account, changes)?,
            Self::Move(plan) => apply_move(tx, plan)?,
            Self::MoveBatch(batch) => apply_move_batch(tx, batch)?,
        };
        Self::finish(tx, grant, control, digest, result, changed)
    }

    pub(super) fn apply_after_remote_unsubscribe(
        &self,
        tx: &Transaction<'_>,
        account: &str,
        grant: &str,
        control: &Control,
        digest: &str,
    ) -> Result<(Value, bool), Failure> {
        let Self::Unsubscribe(unsubscribe) = self else {
            return Err(Failure::InvalidInput);
        };
        let result = unsubscribe.apply_after_remote(tx, account)?;
        Self::finish(tx, grant, control, digest, result, true)
    }

    fn finish(
        tx: &Transaction<'_>,
        grant: &str,
        control: &Control,
        digest: &str,
        mut result: Value,
        changed: bool,
    ) -> Result<(Value, bool), Failure> {
        result["status"] = json!("applied_to_this_device");
        result["request_id"] = json!(control.request_id);
        tx.execute(
            "INSERT INTO local_mcp_organization_receipts (grant_id, request_id, request_digest, result) VALUES (?1,?2,?3,?4)",
            params![grant, control.request_id.to_string(), digest, result.to_string()],
        ).map_err(|_| Failure::Unavailable)?;
        Ok((result, changed))
    }
}

fn apply_create_tag(
    tx: &Transaction<'_>,
    account: &str,
    id: &str,
    name: &str,
) -> Result<(Value, bool), Failure> {
    SqliteFeedTagRepository::create_in_transaction(tx, account, id, name)
        .map_err(|_| Failure::Unavailable)?;
    Ok((
        json!({"label_id": id, "labels_created": 1, "assignments_added": 0}),
        true,
    ))
}

fn map_mute_keyword_error(error: DomainError) -> Failure {
    match error {
        DomainError::Validation(_) => Failure::PreviewChanged,
        _ => Failure::Unavailable,
    }
}

fn apply_create_mute_keyword(
    tx: &Transaction<'_>,
    keyword: &str,
    scope: &MuteKeywordScope,
) -> Result<(Value, bool), Failure> {
    let created = SqliteMuteKeywordRepository::new(tx)
        .create(keyword, scope.clone())
        .map_err(map_mute_keyword_error)?;
    Ok((
        json!({
            "mute_keyword_id": created.id,
            "keyword": safe_text(created.keyword),
            "scope": created.scope.as_str(),
            "mute_keywords_created": 1,
        }),
        true,
    ))
}

fn apply_update_mute_keyword(
    tx: &Transaction<'_>,
    account: &str,
    id: &str,
    previous_scope: &MuteKeywordScope,
    scope: &MuteKeywordScope,
) -> Result<(Value, bool), Failure> {
    let updated = SqliteMuteKeywordRepository::new(tx)
        .update_scope(id, scope.clone())
        .map_err(map_mute_keyword_error)?;
    let changed = scope != previous_scope;
    if changed {
        maybe_mark_existing_muted_articles_as_read(tx, account)?;
    }
    Ok((
        json!({
            "mute_keyword_id": updated.id,
            "keyword": safe_text(updated.keyword),
            "scope": updated.scope.as_str(),
            "mute_keywords_updated": 1,
        }),
        changed,
    ))
}

fn apply_delete_mute_keyword(
    tx: &Transaction<'_>,
    id: &str,
    keyword: &str,
    scope: &MuteKeywordScope,
) -> Result<(Value, bool), Failure> {
    SqliteMuteKeywordRepository::new(tx)
        .delete(id)
        .map_err(|_| Failure::Unavailable)?;
    Ok((
        json!({
            "mute_keyword_id": id,
            "keyword": safe_text(keyword.to_owned()),
            "scope": scope.as_str(),
            "mute_keywords_deleted": 1,
        }),
        true,
    ))
}

fn apply_create_folder(
    tx: &Transaction<'_>,
    folder: &folders::CreateFolderPlan,
    control: &Control,
) -> Result<(Value, bool), Failure> {
    let key = control.preview_id.ok_or(Failure::PreviewRequired)?;
    folders::apply_create(tx, folder, key)?;
    Ok((
        json!({"folder_id": folder.id, "folder_key": folder.key(), "folder_name": folder.name, "folders_created": 1}),
        true,
    ))
}

fn apply_tag_changes(
    tx: &Transaction<'_>,
    account: &str,
    changes: &[LinkChange],
) -> Result<(Value, bool), Failure> {
    let mut added = 0;
    let mut removed = 0;
    for change in changes {
        let count = apply_tag_change(tx, account, change)?;
        if change.add {
            added += count;
        } else {
            removed += count;
        }
    }
    Ok((
        json!({"label_id": null, "labels_created": 0, "assignments_added": added, "assignments_removed": removed}),
        added + removed > 0,
    ))
}

fn apply_tag_change(
    tx: &Transaction<'_>,
    account: &str,
    change: &LinkChange,
) -> Result<usize, Failure> {
    let mode = if change.add {
        FeedTagChange::Add
    } else {
        FeedTagChange::Remove
    };
    let count = SqliteFeedTagRepository::change_links_in_transaction(
        tx,
        account,
        mode,
        std::slice::from_ref(&change.tag),
        std::slice::from_ref(&change.feed),
    )
    .map_err(|_| Failure::Unavailable)?;
    if count != 1 {
        return Err(Failure::PreviewChanged);
    }
    Ok(count)
}

fn apply_move(tx: &Transaction<'_>, plan: &folders::MovePlan) -> Result<(Value, bool), Failure> {
    folders::apply(tx, plan)?;
    Ok((
        json!({"move": plan, "subscriptions_moved": usize::from(plan.changed())}),
        plan.changed(),
    ))
}

fn apply_move_batch(
    tx: &Transaction<'_>,
    batch: &folders::BatchMovePlan,
) -> Result<(Value, bool), Failure> {
    folders::apply_batch(tx, batch)?;
    Ok((
        json!({
            "destination_folder": batch.destination_folder,
            "moves": batch.moves,
            "subscriptions_moved": batch.changed_count(),
        }),
        batch.changed(),
    ))
}

// Marks unread articles of the account that authorized the update, not the
// UI-selected account, when `mute_auto_mark_read` is enabled. The underlying
// helper re-checks the preference, so a disabled preference is a no-op.
fn maybe_mark_existing_muted_articles_as_read(
    tx: &Transaction<'_>,
    account: &str,
) -> Result<(), Failure> {
    mark_muted_unread_as_read_with_conn(tx, &AccountId(account.to_owned()), None)
        .map(|_| ())
        .map_err(|_| Failure::Unavailable)
}

fn plan(conn: &Connection, account: &str, mutation: &Mutation, id: Uuid) -> Result<Plan, Failure> {
    match mutation {
        Mutation::CreateFolder { name } => {
            folders::plan_create(conn, account, name, id).map(Plan::CreateFolder)
        }
        Mutation::MoveToFolder {
            subscription_id,
            folder_id,
        } => folders::plan(conn, account, subscription_id, folder_id).map(Plan::Move),
        Mutation::MoveSubscriptionsToFolder {
            subscription_ids,
            folder_id,
        } => folders::plan_batch(conn, account, subscription_ids, folder_id).map(Plan::MoveBatch),
        Mutation::DeleteFolder { folder_id } => {
            folders::plan_delete(conn, account, folder_id).map(Plan::DeleteFolder)
        }
        Mutation::RenameFolder { folder_id, name } => {
            folders::plan_rename(conn, account, folder_id, name).map(Plan::RenameFolder)
        }
        Mutation::DeleteLabel { label_id } => {
            label_delete::plan(conn, account, label_id).map(Plan::DeleteLabel)
        }
        Mutation::RenameLabel { label_id, name } => {
            label_rename::plan(conn, account, label_id, name).map(Plan::RenameLabel)
        }
        Mutation::RenameSubscription {
            subscription_id,
            name,
        } => subscription_rename::plan(conn, account, subscription_id, name)
            .map(Plan::RenameSubscription),
        Mutation::Unsubscribe { subscription_id } => {
            unsubscribe::plan(conn, account, subscription_id).map(Plan::Unsubscribe)
        }
        Mutation::CreateMuteKeyword { keyword, scope } => {
            plan_create_mute_keyword(conn, keyword, scope.into_domain())
        }
        Mutation::UpdateMuteKeyword {
            mute_keyword_id,
            scope,
        } => plan_update_mute_keyword(conn, mute_keyword_id, scope.into_domain()),
        Mutation::DeleteMuteKeyword { mute_keyword_id } => {
            plan_delete_mute_keyword(conn, mute_keyword_id)
        }
        Mutation::Create { .. }
        | Mutation::Assign { .. }
        | Mutation::Remove { .. }
        | Mutation::SetLabels { .. } => plan_tag_change(conn, account, mutation, id),
    }
}

fn load_mute_keywords(conn: &Connection) -> Result<Vec<MuteKeyword>, Failure> {
    SqliteMuteKeywordRepository::new(conn)
        .find_all()
        .map_err(|_| Failure::Unavailable)
}

fn same_mute_target(rule: &MuteKeyword, keyword: &str, scope: &MuteKeywordScope) -> bool {
    rule.keyword.trim().eq_ignore_ascii_case(keyword.trim()) && &rule.scope == scope
}

fn plan_create_mute_keyword(
    conn: &Connection,
    keyword: &str,
    scope: MuteKeywordScope,
) -> Result<Plan, Failure> {
    let existing = load_mute_keywords(conn)?;
    if existing
        .iter()
        .any(|rule| same_mute_target(rule, keyword, &scope))
    {
        return Err(Failure::InvalidInput);
    }
    Ok(Plan::CreateMuteKeyword {
        keyword: keyword.to_owned(),
        scope,
    })
}

fn plan_update_mute_keyword(
    conn: &Connection,
    mute_keyword_id: &str,
    scope: MuteKeywordScope,
) -> Result<Plan, Failure> {
    let existing = load_mute_keywords(conn)?;
    let current = existing
        .iter()
        .find(|rule| rule.id == mute_keyword_id)
        .ok_or(Failure::InvalidInput)?;
    if existing
        .iter()
        .any(|rule| rule.id != current.id && same_mute_target(rule, &current.keyword, &scope))
    {
        return Err(Failure::InvalidInput);
    }
    Ok(Plan::UpdateMuteKeyword {
        id: current.id.clone(),
        keyword: current.keyword.clone(),
        previous_scope: current.scope.clone(),
        scope,
    })
}

fn plan_delete_mute_keyword(conn: &Connection, mute_keyword_id: &str) -> Result<Plan, Failure> {
    let existing = load_mute_keywords(conn)?;
    let current = existing
        .iter()
        .find(|rule| rule.id == mute_keyword_id)
        .ok_or(Failure::InvalidInput)?;
    Ok(Plan::DeleteMuteKeyword {
        id: current.id.clone(),
        keyword: current.keyword.clone(),
        scope: current.scope.clone(),
    })
}

fn plan_tag_change(
    conn: &Connection,
    account: &str,
    mutation: &Mutation,
    id: Uuid,
) -> Result<Plan, Failure> {
    let repo = SqliteFeedTagRepository::new(conn, account).map_err(|_| Failure::Unavailable)?;
    let tags = repo.list().map_err(|_| Failure::Unavailable)?;
    if let Mutation::Create { name } = mutation {
        return plan_create_tag(&tags, name, id);
    }
    let feeds = inbox::local_subscription_ids(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .into_iter()
        .map(|(feed, id)| (id, feed))
        .collect::<BTreeMap<_, _>>();
    let changes = match mutation {
        Mutation::Assign {
            label_id,
            subscription_ids,
        }
        | Mutation::Remove {
            label_id,
            subscription_ids,
        } => plan_assign_or_remove(
            &tags,
            &feeds,
            label_id,
            subscription_ids,
            matches!(mutation, Mutation::Assign { .. }),
        )?,
        Mutation::SetLabels {
            subscription_id,
            label_ids,
        } => plan_set_labels(&tags, &feeds, subscription_id, label_ids)?,
        _ => return Err(Failure::InvalidInput),
    };
    if changes.len() > MAX_ASSIGNMENTS {
        return Err(Failure::TooManyAssignmentChanges);
    }
    Ok(Plan::Tags(changes))
}

fn plan_create_tag(tags: &[FeedTag], name: &str, id: Uuid) -> Result<Plan, Failure> {
    if tags.iter().any(|tag| tag.name.eq_ignore_ascii_case(name)) {
        return Err(Failure::InvalidInput);
    }
    Ok(Plan::Create {
        id: id.to_string(),
        name: name.to_owned(),
    })
}

fn find_tag<'a>(tags: &'a [FeedTag], id: &str) -> Result<&'a FeedTag, Failure> {
    tags.iter()
        .find(|tag| tag.id == id)
        .ok_or(Failure::InvalidInput)
}

fn link_change(tag: &FeedTag, subscription: &str, feed: &str, add: bool) -> LinkChange {
    LinkChange {
        feed: feed.to_owned(),
        subscription: subscription.to_owned(),
        tag: tag.id.clone(),
        name: tag.name.clone(),
        add,
    }
}

fn plan_assign_or_remove(
    tags: &[FeedTag],
    feeds: &BTreeMap<String, String>,
    label_id: &str,
    subscription_ids: &BTreeSet<String>,
    adding: bool,
) -> Result<Vec<LinkChange>, Failure> {
    let tag = find_tag(tags, label_id)?;
    let mut changes = Vec::new();
    for id in subscription_ids {
        let feed = feeds.get(id).ok_or(Failure::InvalidInput)?;
        if tag.feed_ids.contains(feed) != adding {
            changes.push(link_change(tag, id, feed, adding));
        }
    }
    Ok(changes)
}

fn plan_set_labels(
    tags: &[FeedTag],
    feeds: &BTreeMap<String, String>,
    subscription_id: &str,
    label_ids: &BTreeSet<String>,
) -> Result<Vec<LinkChange>, Failure> {
    let feed = feeds.get(subscription_id).ok_or(Failure::InvalidInput)?;
    let current = tags
        .iter()
        .filter(|tag| tag.feed_ids.contains(feed))
        .map(|tag| &tag.id)
        .collect::<BTreeSet<_>>();
    let mut changes = Vec::new();
    for id in label_ids {
        let tag = find_tag(tags, id)?;
        if !current.contains(id) {
            changes.push(link_change(tag, subscription_id, feed, true));
        }
    }
    for id in current {
        if !label_ids.contains(id) {
            changes.push(link_change(
                find_tag(tags, id)?,
                subscription_id,
                feed,
                false,
            ));
        }
    }
    Ok(changes)
}
