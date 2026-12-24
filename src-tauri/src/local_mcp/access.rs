use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::sync::{atomic::AtomicBool, Arc, Mutex};
use std::time::Duration;

use futures::stream::{FuturesUnordered, StreamExt};
use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::json;
use tokio::runtime::Handle;
use tokio::sync::{watch, RwLock, Semaphore};
use tokio::task::JoinHandle;
use tokio::time::{sleep_until, timeout_at, Instant};
use uuid::Uuid;

use super::metadata::safe_text;
use super::protocol::{self, Credential, Failure, Operation, Request, MAX_RESPONSE, TIMEOUT};
use super::{
    credential, folders,
    organization::{self, OrganizationWrites, Plan, Prepared},
    starred,
    transport::{Connection as PeerConnection, Listener, MAX_CONNECTIONS},
    write::{Control, Mode, Mutation},
    write_session::Writes,
};
use crate::commands::local_mcp::Status;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::{
    daily::{self, Channel},
    inbox,
};
use crate::infra::db::sqlite_mute_keyword::SqliteMuteKeywordRepository;
use crate::repository::mute_keyword::MuteKeywordRepository;

type ChangeNotifier = Arc<dyn Fn(&str) + Send + Sync>;

pub(crate) struct Access {
    active: Mutex<Option<Session>>,
    readers: Arc<Semaphore>,
    organization_gate: Arc<Mutex<()>>,
    pairing: credential::Store,
}

impl Default for Access {
    fn default() -> Self {
        Self {
            active: Mutex::default(),
            readers: Arc::new(Semaphore::new(1)),
            organization_gate: Arc::default(),
            pairing: credential::Store::default(),
        }
    }
}

struct Session {
    routes: watch::Sender<BTreeMap<String, WorkerState>>,
    worker: JoinHandle<()>,
    runtime: Handle,
}

impl Session {
    fn stop(mut self) {
        self.worker.abort();
        // Called off the async worker, after the command releases its DB guard.
        let _ = self.runtime.block_on(&mut self.worker);
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.worker.abort();
    }
}

#[derive(Clone, PartialEq, Eq)]
struct InboxScope {
    receiver: String,
    group: String,
    folder: String,
}

fn inbox_scope(conn: &Connection, account: &str) -> Result<(InboxScope, Channel), Failure> {
    let channel = daily::channel(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    let folder = channel.folder.clone().ok_or(Failure::AccessDenied)?;
    channel.check(conn).map_err(|_| Failure::AccessDenied)?;
    let receiver = inbox::receiver(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    Ok((
        InboxScope {
            group: channel.group.clone(),
            receiver,
            folder,
        },
        channel,
    ))
}

#[derive(Clone, PartialEq, Eq)]
struct RouteScope {
    account: String,
    standalone: Option<String>,
    organization: Option<String>,
    inbox: Option<InboxScope>,
}

impl RouteScope {
    fn enabled(&self) -> bool {
        self.standalone.is_some() || self.inbox.is_some() || self.organization.is_some()
    }
}

pub(crate) struct Readiness {
    pub read: Status,
    pub write: Status,
    pub read_granted: bool,
    pub organization: Status,
    pub organization_granted: bool,
}

fn account_exists(conn: &Connection, account: &str) -> Result<bool, Failure> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM accounts WHERE id=?1 AND kind IN ('Local','FreshRss'))",
        [account],
        |row| row.get(0),
    )
    .map_err(|_| Failure::Unavailable)
}

fn route_scope(conn: &Connection, account: &str) -> Result<(RouteScope, Option<Channel>), Failure> {
    let standalone = conn
        .query_row(
            "SELECT grant_id FROM local_mcp_read_grants WHERE account_id=?1",
            [account],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| Failure::Unavailable)?;
    let organization = conn
        .query_row(
            "SELECT grant_id FROM local_mcp_organization_grants WHERE account_id=?1",
            [account],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| Failure::Unavailable)?;
    let (inbox, channel) = match inbox_scope(conn, account) {
        Ok((scope, channel)) => (Some(scope), Some(channel)),
        Err(Failure::AccessDenied) => (None, None),
        Err(error) => return Err(error),
    };
    Ok((
        RouteScope {
            account: account.to_owned(),
            standalone,
            organization,
            inbox,
        },
        channel,
    ))
}

fn eligible_scopes(conn: &Connection) -> Result<BTreeMap<String, RouteScope>, Failure> {
    let mut accounts = conn
        .prepare("SELECT account_id FROM feed_tag_inbox UNION SELECT account_id FROM local_mcp_read_grants UNION SELECT account_id FROM local_mcp_organization_grants")
        .map_err(|_| Failure::Unavailable)?;
    let rows = accounts
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|_| Failure::Unavailable)?;
    let mut scopes = BTreeMap::new();
    for account in rows {
        let account = account.map_err(|_| Failure::Unavailable)?;
        let (scope, _) = route_scope(conn, &account)?;
        if scope.enabled() {
            scopes.insert(account, scope);
        }
    }
    Ok(scopes)
}

fn set_read_grant(conn: &Connection, account: &str, enabled: bool) -> Result<(), Failure> {
    if enabled {
        if !account_exists(conn, account)? {
            return Err(Failure::AccessDenied);
        }
        conn.execute(
            "INSERT INTO local_mcp_read_grants (account_id, grant_id) VALUES (?1, ?2)
             ON CONFLICT(account_id) DO NOTHING",
            params![account, Uuid::new_v4().to_string()],
        )
    } else {
        conn.execute(
            "DELETE FROM local_mcp_read_grants WHERE account_id=?1",
            [account],
        )
    }
    .map(|_| ())
    .map_err(|_| Failure::Unavailable)
}

impl Access {
    pub(crate) fn for_app_data(directory: &std::path::Path, dev_pairing: bool) -> Self {
        Self {
            pairing: credential::Store::for_app(directory, dev_pairing),
            ..Self::default()
        }
    }

    pub(crate) fn client_args(&self) -> Result<Option<[String; 2]>, Failure> {
        self.pairing.client_args()
    }

    pub(crate) fn set_read_grant(
        &self,
        db: &Mutex<DbManager>,
        account: &str,
        enabled: bool,
    ) -> Result<(), Failure> {
        let db = db.lock().map_err(|_| Failure::Unavailable)?;
        set_read_grant(db.writer(), account, enabled)
    }

    pub(crate) fn set_organization_grant(
        &self,
        db: &Mutex<DbManager>,
        account: &str,
        enabled: bool,
    ) -> Result<(), Failure> {
        let _operation = self
            .organization_gate
            .lock()
            .map_err(|_| Failure::Unavailable)?;
        let db = db.lock().map_err(|_| Failure::Unavailable)?;
        let conn = db.writer();
        if enabled {
            if !account_exists(conn, account)? {
                return Err(Failure::AccessDenied);
            }
            conn.execute(
                "INSERT INTO local_mcp_organization_grants (account_id, grant_id) VALUES (?1, ?2)
                 ON CONFLICT(account_id) DO NOTHING",
                params![account, Uuid::new_v4().to_string()],
            )
        } else {
            conn.execute(
                "DELETE FROM local_mcp_organization_grants WHERE account_id=?1",
                [account],
            )
        }
        .map(|_| ())
        .map_err(|_| Failure::Unavailable)
    }

    pub(crate) fn snapshot(
        &self,
        db: &Mutex<DbManager>,
        account: &str,
    ) -> Result<Readiness, Failure> {
        let active = self.active.lock().map_err(|_| Failure::Unavailable)?;
        let db = db.lock().map_err(|_| Failure::Unavailable)?;
        let conn = db.reader();
        let (current, _) = route_scope(conn, account)?;
        let route_status = if active.as_ref().is_some_and(|session| {
            !session.worker.is_finished()
                && session
                    .routes
                    .borrow()
                    .get(account)
                    .is_some_and(|route| route.scope == current)
        }) {
            Status::Enabled
        } else {
            Status::Unavailable
        };
        let eligible = account_exists(conn, account)?;
        let organization_granted = current.organization.is_some();
        let organization = if organization_granted {
            route_status
        } else if eligible {
            Status::Disabled
        } else {
            Status::Blocked
        };
        let read = if current.enabled() {
            route_status
        } else if eligible {
            Status::Disabled
        } else {
            Status::Blocked
        };
        let write = if current.inbox.is_some() {
            route_status
        } else if daily::channel(conn, account)
            .map_err(|_| Failure::Unavailable)?
            .is_some_and(|channel| channel.folder.is_some() && channel.check(conn).is_ok())
        {
            Status::Disabled
        } else {
            Status::Blocked
        };
        Ok(Readiness {
            read,
            write,
            read_granted: current.standalone.is_some(),
            organization,
            organization_granted,
        })
    }

    pub(crate) fn refresh(
        &self,
        db: Arc<Mutex<DbManager>>,
        syncing: Arc<AtomicBool>,
        on_label_change: ChangeNotifier,
        on_folder_change: ChangeNotifier,
        on_unsubscribe_change: ChangeNotifier,
        on_mute_keyword_change: ChangeNotifier,
    ) -> Result<(), Failure> {
        let mut active = self.active.lock().map_err(|_| Failure::Unavailable)?;
        let scopes = {
            let manager = db.lock().map_err(|_| Failure::Unavailable)?;
            eligible_scopes(manager.reader())?
        };
        let previous = active
            .as_ref()
            .map(|session| session.routes.borrow().clone())
            .unwrap_or_default();
        let routes = refresh_routes(
            db,
            syncing,
            self.organization_gate.clone(),
            on_label_change,
            on_folder_change,
            on_unsubscribe_change,
            on_mute_keyword_change,
            scopes,
            previous,
        )?;
        if let Some(session) = active
            .as_ref()
            .filter(|session| !session.worker.is_finished() && !routes.is_empty())
        {
            session.routes.send_replace(routes);
            return Ok(());
        }
        if let Some(previous) = active.take() {
            previous.stop();
            self.pairing.revoke();
        }
        if !routes.is_empty() {
            let key = Credential::new();
            let listener = Listener::bind(key.endpoint).map_err(|_| Failure::Unavailable)?;
            self.pairing.store(&key)?;
            let (routes, current) = watch::channel(routes);
            *active = Some(Session {
                worker: tokio::spawn(serve(listener, key, current, self.readers.clone())),
                routes,
                runtime: Handle::current(),
            });
        }
        Ok(())
    }
}

fn refresh_routes(
    db: Arc<Mutex<DbManager>>,
    syncing: Arc<AtomicBool>,
    organization_gate: Arc<Mutex<()>>,
    on_label_change: ChangeNotifier,
    on_folder_change: ChangeNotifier,
    on_unsubscribe_change: ChangeNotifier,
    on_mute_keyword_change: ChangeNotifier,
    scopes: BTreeMap<String, RouteScope>,
    mut previous: BTreeMap<String, WorkerState>,
) -> Result<BTreeMap<String, WorkerState>, Failure> {
    let mut routes = BTreeMap::new();
    for (account, scope) in scopes {
        let mut writes = Arc::default();
        let mut organization_writes = Arc::default();
        if let Some(state) = previous.remove(&account) {
            if state.scope == scope {
                routes.insert(account, state);
                continue;
            }
            if scope.organization.is_some() && state.scope.organization == scope.organization {
                organization_writes = state.organization_writes.clone();
            }
            if scope.inbox.is_some() && state.scope.inbox == scope.inbox {
                writes = state.writes.clone();
                state.disable_replies();
            } else {
                state.retire()?;
            }
        }
        routes.insert(
            account,
            WorkerState {
                db: db.clone(),
                scope,
                writes,
                organization_writes,
                #[cfg(test)]
                remote_move: None,
                #[cfg(test)]
                remote_delete: None,
                #[cfg(test)]
                remote_rename: None,
                #[cfg(test)]
                remote_subscription_rename: None,
                #[cfg(test)]
                remote_unsubscribe: None,
                syncing: syncing.clone(),
                organization_gate: organization_gate.clone(),
                on_folder_change: on_folder_change.clone(),
                on_unsubscribe_change: on_unsubscribe_change.clone(),
                on_mute_keyword_change: on_mute_keyword_change.clone(),
                replies_enabled: Arc::new(RwLock::new(true)),
                on_label_change: on_label_change.clone(),
            },
        );
    }
    for state in previous.into_values() {
        state.retire()?;
    }
    Ok(routes)
}

fn start_read<T: Send + 'static>(
    readers: &Arc<Semaphore>,
    query: impl FnOnce() -> T + Send + 'static,
) -> Result<JoinHandle<T>, Failure> {
    let permit = Arc::clone(readers)
        .try_acquire_owned()
        .map_err(|_| Failure::Busy)?;
    Ok(tokio::task::spawn_blocking(move || {
        let _permit = permit;
        query()
    }))
}

fn accept_retry_delay(kind: ErrorKind, failures: u32) -> Option<Duration> {
    let transient = matches!(
        kind,
        ErrorKind::PermissionDenied
            | ErrorKind::ConnectionAborted
            | ErrorKind::ConnectionReset
            | ErrorKind::BrokenPipe
            | ErrorKind::Interrupted
            | ErrorKind::WouldBlock
    );
    (transient && failures < 5).then(|| Duration::from_millis(25 << failures))
}

#[cfg(test)]
type TestRemoteMove = Arc<
    dyn Fn(
            &[folders::MovePlan],
            bool,
            &mut dyn FnMut() -> Result<(), Failure>,
        ) -> Result<(), Failure>
        + Send
        + Sync,
>;

#[derive(Clone)]
struct WorkerState {
    db: Arc<Mutex<DbManager>>,
    scope: RouteScope,
    writes: Arc<Mutex<Writes>>,
    replies_enabled: Arc<RwLock<bool>>,
    on_label_change: ChangeNotifier,
    on_folder_change: ChangeNotifier,
    on_unsubscribe_change: ChangeNotifier,
    on_mute_keyword_change: ChangeNotifier,
    syncing: Arc<AtomicBool>,
    organization_gate: Arc<Mutex<()>>,
    organization_writes: Arc<Mutex<OrganizationWrites>>,
    #[cfg(test)]
    remote_move: Option<TestRemoteMove>,
    #[cfg(test)]
    remote_delete: Option<folder_delete::TestRemoteDelete>,
    #[cfg(test)]
    remote_rename: Option<folder_rename::TestRemoteRename>,
    #[cfg(test)]
    remote_subscription_rename: Option<subscription_rename::TestRemoteSubscriptionRename>,
    #[cfg(test)]
    remote_unsubscribe: Option<unsubscribe::TestRemoteUnsubscribe>,
}

impl WorkerState {
    fn disable_replies(&self) {
        *self.replies_enabled.blocking_write() = false;
    }

    fn retire(&self) -> Result<(), Failure> {
        self.disable_replies();
        self.writes
            .lock()
            .map_err(|_| Failure::Unavailable)?
            .revoke();
        Ok(())
    }

    fn dispatch(&self, request: Request) -> Result<serde_json::Value, Failure> {
        let Some((control, mutation)) = request.operation.validated_write()? else {
            let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
            let snapshot = manager
                .reader()
                .unchecked_transaction()
                .map_err(|_| Failure::Unavailable)?;
            return read(&snapshot, &self.scope, request);
        };
        let legacy = matches!(mutation, Mutation::Create { .. } | Mutation::Assign { .. });
        let (legacy_receipt, organization_request) = if control.mode == Mode::Apply {
            let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
            let conn = manager.reader();
            request_scope(conn, &self.scope, request.account.as_deref())?;
            let legacy_receipt = inbox::find_request(
                conn,
                &self.scope.account,
                &format!("mcp:{}", control.request_id),
            )
            .map_err(|_| Failure::Unavailable)?
            .is_some();
            let organization_request = match &self.scope.organization {
                Some(grant) => organization::has_request(conn, grant, control.request_id)?,
                None => false,
            };
            (legacy_receipt, organization_request)
        } else {
            (false, false)
        };
        if legacy_receipt && (organization_request || !legacy || self.scope.inbox.is_none()) {
            return Err(Failure::RequestIdConflict);
        }
        if legacy && self.scope.inbox.is_some() && !organization_request {
            let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
            let mut writes = self.writes.lock().map_err(|_| Failure::Unavailable)?;
            let resume = writes.has_preview(request.client_id, control) || legacy_receipt;
            if self.scope.organization.is_none() || resume {
                let tx =
                    Transaction::new_unchecked(manager.writer(), transaction_behavior(control))
                        .map_err(|_| Failure::Unavailable)?;
                let (current, channel) =
                    request_scope(&tx, &self.scope, request.account.as_deref())?;
                let (Some(inbox), Some(channel)) = (current.inbox, channel) else {
                    return Err(Failure::AccessDenied);
                };
                let (result, changed) = writes.call(
                    &tx,
                    &channel,
                    &inbox.receiver,
                    request.client_id,
                    control,
                    mutation,
                )?;
                tx.commit().map_err(|_| Failure::Unavailable)?;
                drop(writes);
                drop(manager);
                if changed {
                    (self.on_label_change)(&self.scope.account);
                }
                return Ok(result);
            }
        }
        self.organize(
            request.account.as_deref(),
            request.client_id,
            control,
            mutation,
        )
    }

    fn organize(
        &self,
        requested_account: Option<&str>,
        client: Uuid,
        control: &Control,
        mutation: Mutation,
    ) -> Result<serde_json::Value, Failure> {
        let grant = self
            .scope
            .organization
            .as_deref()
            .ok_or(Failure::AccessDenied)?;
        let account = &self.scope.account;
        let _operation = self
            .organization_gate
            .lock()
            .map_err(|_| Failure::Unavailable)?;
        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
        let mut writes = self
            .organization_writes
            .lock()
            .map_err(|_| Failure::Unavailable)?;
        let tx = Transaction::new_unchecked(manager.writer(), transaction_behavior(control))
            .map_err(|_| Failure::Unavailable)?;
        request_scope(&tx, &self.scope, requested_account)?;
        if control.mode == Mode::Preview {
            return writes.preview(&tx, account, client, control, mutation);
        }
        let (plan, digest, pending, settled, preview_matches) =
            match writes.prepare(&tx, account, grant, client, control, &mutation)? {
                Prepared::Replay(value) => return Ok(value),
                Prepared::Apply {
                    plan,
                    digest,
                    pending,
                    settled,
                    preview_matches,
                } => (plan, digest, pending, settled, preview_matches),
            };
        let _maintenance = if plan.requires_maintenance() {
            Some(
                crate::commands::start_database_maintenance(&self.syncing)
                    .map_err(|_| Failure::Busy)?,
            )
        } else {
            None
        };
        let (result, changed) = match plan.remote_moves() {
            None if plan.deleted_folder().is_some() => {
                drop(tx);
                drop(manager);
                let delete = plan.deleted_folder().ok_or(Failure::InvalidInput)?;
                (
                    self.apply_folder_delete(&plan, delete, grant, control, &digest)?,
                    true,
                )
            }
            None if plan.renamed_folder().is_some() => {
                drop(tx);
                drop(manager);
                let rename = plan.renamed_folder().ok_or(Failure::InvalidInput)?;
                let changed = rename.changed();
                if changed {
                    self.execute_remote_rename(rename, &mut || {
                        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                        let tx = Transaction::new_unchecked(
                            manager.writer(),
                            TransactionBehavior::Immediate,
                        )
                        .map_err(|_| Failure::Unavailable)?;
                        if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                            return Err(Failure::AccessDenied);
                        }
                        let Prepared::Apply {
                            plan: current,
                            pending: still_pending,
                            ..
                        } = writes.prepare(&tx, account, grant, client, control, &mutation)?
                        else {
                            return Err(Failure::RequestIdConflict);
                        };
                        if current != plan || pending != still_pending {
                            return Err(Failure::PreviewChanged);
                        }
                        if !pending {
                            organization::record_pending(&tx, grant, control, &digest, &plan)?;
                        }
                        tx.commit().map_err(|_| Failure::Unavailable)?;
                        Ok(())
                    })?;
                }
                let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                let tx =
                    Transaction::new_unchecked(manager.writer(), TransactionBehavior::Immediate)
                        .map_err(|_| Failure::Unavailable)?;
                if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                    return Err(Failure::AccessDenied);
                }
                let (result, _) = plan.apply(&tx, account, grant, control, &digest)?;
                organization::clear_pending(&tx, grant, control.request_id)?;
                tx.commit().map_err(|_| Failure::Unavailable)?;
                (result, changed)
            }
            None if plan.renamed_subscription().is_some() => {
                drop(tx);
                drop(manager);
                let rename = plan.renamed_subscription().ok_or(Failure::InvalidInput)?;
                let changed = rename.changed();
                if changed && rename.fresh_rss() {
                    self.execute_remote_subscription_rename(rename, &mut || {
                        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                        let tx = Transaction::new_unchecked(
                            manager.writer(),
                            TransactionBehavior::Immediate,
                        )
                        .map_err(|_| Failure::Unavailable)?;
                        if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                            return Err(Failure::AccessDenied);
                        }
                        let Prepared::Apply {
                            plan: current,
                            pending: still_pending,
                            ..
                        } = writes.prepare(&tx, account, grant, client, control, &mutation)?
                        else {
                            return Err(Failure::RequestIdConflict);
                        };
                        if current != plan || pending != still_pending {
                            return Err(Failure::PreviewChanged);
                        }
                        tx.commit().map_err(|_| Failure::Unavailable)?;
                        Ok(())
                    })?;
                }
                let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                let tx =
                    Transaction::new_unchecked(manager.writer(), TransactionBehavior::Immediate)
                        .map_err(|_| Failure::Unavailable)?;
                if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                    return Err(Failure::AccessDenied);
                }
                let (result, _) = plan.apply(&tx, account, grant, control, &digest)?;
                tx.commit().map_err(|_| Failure::Unavailable)?;
                (result, changed || settled)
            }
            None if plan.unsubscribed_subscription().is_some() => {
                drop(tx);
                drop(manager);
                let unsubscribe = plan
                    .unsubscribed_subscription()
                    .ok_or(Failure::InvalidInput)?;
                if unsubscribe.fresh_rss() {
                    self.execute_remote_unsubscribe(unsubscribe, preview_matches, &mut || {
                        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                        let tx = Transaction::new_unchecked(
                            manager.writer(),
                            TransactionBehavior::Immediate,
                        )
                        .map_err(|_| Failure::Unavailable)?;
                        if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                            return Err(Failure::AccessDenied);
                        }
                        let Prepared::Apply {
                            plan: current,
                            pending: still_pending,
                            ..
                        } = writes.prepare(&tx, account, grant, client, control, &mutation)?
                        else {
                            return Err(Failure::RequestIdConflict);
                        };
                        if current != plan || pending != still_pending {
                            return Err(Failure::PreviewChanged);
                        }
                        tx.commit().map_err(|_| Failure::Unavailable)?;
                        Ok(())
                    })?;
                }
                let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                let tx =
                    Transaction::new_unchecked(manager.writer(), TransactionBehavior::Immediate)
                        .map_err(|_| Failure::Unavailable)?;
                if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                    return Err(Failure::AccessDenied);
                }
                let (result, _) = if unsubscribe.fresh_rss() {
                    plan.apply_after_remote_unsubscribe(&tx, account, grant, control, &digest)?
                } else {
                    plan.apply(&tx, account, grant, control, &digest)?
                };
                tx.commit().map_err(|_| Failure::Unavailable)?;
                (result, true)
            }
            Some(remote_moves) => {
                drop(tx);
                drop(manager);
                self.execute_remote_move(remote_moves, pending, &mut || {
                    let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                    let tx = Transaction::new_unchecked(
                        manager.writer(),
                        TransactionBehavior::Immediate,
                    )
                    .map_err(|_| Failure::Unavailable)?;
                    if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                        return Err(Failure::AccessDenied);
                    }
                    let Prepared::Apply {
                        plan: current,
                        pending: still_pending,
                        ..
                    } = writes.prepare(&tx, account, grant, client, control, &mutation)?
                    else {
                        return Err(Failure::RequestIdConflict);
                    };
                    if current != plan || pending != still_pending {
                        return Err(Failure::PreviewChanged);
                    }
                    if !pending && plan.has_folder_changes() {
                        organization::record_pending(&tx, grant, control, &digest, &plan)?;
                    }
                    tx.commit().map_err(|_| Failure::Unavailable)?;
                    Ok(())
                })?;
                let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
                let tx =
                    Transaction::new_unchecked(manager.writer(), TransactionBehavior::Immediate)
                        .map_err(|_| Failure::Unavailable)?;
                if route_scope(&tx, account)?.0.organization.as_deref() != Some(grant) {
                    return Err(Failure::AccessDenied);
                }
                let result = plan.apply(&tx, account, grant, control, &digest)?;
                organization::clear_pending(&tx, grant, control.request_id)?;
                tx.commit().map_err(|_| Failure::Unavailable)?;
                result
            }
            None => {
                let result = plan.apply(&tx, account, grant, control, &digest)?;
                tx.commit().map_err(|_| Failure::Unavailable)?;
                drop(manager);
                result
            }
        };
        writes.complete(control);
        if changed {
            match plan {
                Plan::Unsubscribe(_) => (self.on_unsubscribe_change)(account),
                Plan::CreateMuteKeyword { .. }
                | Plan::UpdateMuteKeyword { .. }
                | Plan::DeleteMuteKeyword { .. } => (self.on_mute_keyword_change)(account),
                Plan::CreateFolder(_)
                | Plan::DeleteFolder(_)
                | Plan::RenameFolder(_)
                | Plan::RenameSubscription(_)
                | Plan::Move(_)
                | Plan::MoveBatch(_) => (self.on_folder_change)(account),
                _ => (self.on_label_change)(account),
            }
        }
        Ok(result)
    }
    fn execute_remote_move(
        &self,
        plans: &[folders::MovePlan],
        pending: bool,
        persist: &mut dyn FnMut() -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        #[cfg(test)]
        if let Some(remote) = &self.remote_move {
            return remote(plans, pending, persist);
        }
        let runtime = Handle::current();
        let action = runtime.block_on(folders::prepare_remote(plans, pending))?;
        persist()?;
        runtime.block_on(action.send())
    }
}

fn transaction_behavior(control: &Control) -> TransactionBehavior {
    match control.mode {
        Mode::Preview => TransactionBehavior::Deferred,
        Mode::Apply => TransactionBehavior::Immediate,
    }
}

fn request_scope(
    conn: &Connection,
    grant: &RouteScope,
    account: Option<&str>,
) -> Result<(RouteScope, Option<Channel>), Failure> {
    if account.is_some_and(|account| account != grant.account)
        || (account.is_none() && eligible_scopes(conn)?.len() != 1)
    {
        return Err(Failure::AccessDenied);
    }
    let (current, channel) = route_scope(conn, &grant.account)?;
    if current.enabled() && current == *grant {
        Ok((current, channel))
    } else {
        Err(Failure::AccessDenied)
    }
}

async fn serve(
    mut listener: Listener,
    key: Credential,
    routes: watch::Receiver<BTreeMap<String, WorkerState>>,
    permit: Arc<Semaphore>,
) {
    let mut failures = 0;
    let mut accept_at = Instant::now();
    // Stopping this worker must close all peer connections before revocation returns.
    let mut sessions = FuturesUnordered::new();
    loop {
        tokio::select! {
            Some(connection) = sessions.next() => listener.recycle(connection),
            incoming = async {
                if accept_at > Instant::now() {
                    sleep_until(accept_at).await;
                }
                listener.accept().await
            }, if sessions.len() < MAX_CONNECTIONS => match incoming {
                Ok(connection) => {
                    failures = 0;
                    sessions.push(serve_connection(connection, &key, &routes, &permit));
                }
                Err(error) => {
                    let Some(delay) = accept_retry_delay(error.kind(), failures) else {
                        tracing::warn!(code = "listener_stopped", "Local MCP");
                        break;
                    };
                    failures += 1;
                    accept_at = Instant::now() + delay;
                }
            }
        }
    }
}

async fn serve_connection(
    mut connection: PeerConnection,
    key: &Credential,
    routes: &watch::Receiver<BTreeMap<String, WorkerState>>,
    permit: &Arc<Semaphore>,
) -> PeerConnection {
    let deadline = Instant::now() + TIMEOUT;
    let Ok(Ok((request, client, server))) =
        timeout_at(deadline, protocol::receive(&mut connection, key)).await
    else {
        return connection;
    };
    let deadline = request.operation.response_deadline(deadline);
    let session = async {
        let route = {
            let routes = routes.borrow();
            match request.account.as_ref() {
                Some(account) => routes.get(account),
                None if matches!(request.operation, Operation::ResolveAccount)
                    && routes.len() == 1 =>
                {
                    routes.values().next()
                }
                None => None,
            }
            .cloned()
        };
        let replies = route.as_ref().map(|state| state.replies_enabled.clone());
        let result = match route {
            Some(work) => match start_read(permit, move || work.dispatch(request)) {
                Ok(task) => task.await.unwrap_or(Err(Failure::Unavailable)),
                Err(error) => Err(error),
            },
            None => Err(Failure::AccessDenied),
        };
        let allow_reply = match &replies {
            Some(enabled) => Some(enabled.read().await),
            None => None,
        };
        let result = if allow_reply.as_deref() == Some(&false) {
            Err(Failure::AccessDenied)
        } else {
            result
        };
        tracing::info!(
            code = result.as_ref().err().map_or("ok", Failure::code),
            "Local MCP request"
        );
        protocol::reply(&mut connection, key, (client, server), result).await
    };
    let _ = timeout_at(deadline, session).await;
    connection
}

fn read(
    conn: &Connection,
    grant: &RouteScope,
    request: Request,
) -> Result<serde_json::Value, Failure> {
    let limit = request.limit()?;
    let (scope, channel) = request_scope(conn, grant, request.account.as_deref())?;
    if matches!(request.operation, Operation::ResolveAccount) {
        return Ok(json!(scope.account));
    }
    if matches!(request.operation, Operation::ListFolders) {
        if scope.organization.is_none() {
            return Err(Failure::AccessDenied);
        }
        let folders = folders::list(conn, &scope.account)?;
        let (folders, cursor) = page(
            folders,
            |folder| &folder.id,
            request.page.after.as_deref(),
            limit,
        );
        return bounded(json!({"folders": folders, "next_cursor": cursor}));
    }
    if matches!(request.operation, Operation::ListStarred) {
        if scope.standalone.is_none() {
            return Err(Failure::AccessDenied);
        }
        let (articles, cursor) =
            starred::list(conn, &scope.account, request.page.after.as_deref(), limit)?;
        return bounded(json!({"articles": articles, "next_cursor": cursor}));
    }
    if matches!(request.operation, Operation::ListMuteKeywords) {
        if scope.standalone.is_none() {
            return Err(Failure::AccessDenied);
        }
        let keywords = SqliteMuteKeywordRepository::new(conn)
            .find_all()
            .map_err(|_| Failure::Unavailable)?;
        let (items, cursor) = page(
            keywords,
            |keyword| &keyword.id,
            request.page.after.as_deref(),
            limit,
        );
        let mute_keywords = items
            .into_iter()
            .map(|keyword| {
                json!({
                    "id": keyword.id,
                    "keyword": safe_text(keyword.keyword),
                    "scope": keyword.scope.as_str(),
                })
            })
            .collect::<Vec<_>>();
        return bounded(json!({"mute_keywords": mute_keywords, "next_cursor": cursor}));
    }
    let catalog = match channel {
        Some(channel) if scope.organization.is_none() => inbox::catalog_snapshot(conn, &channel),
        _ => inbox::local_catalog_snapshot(conn, &scope.account),
    }
    .map_err(|_| Failure::Unavailable)?;
    let after = request.page.after.as_deref();
    let subscription_filter = request.subscription_filter;
    let result = match request.operation {
        Operation::ListSubscriptions => {
            let folder_ids = folders::subscription_folder_ids(conn, &scope.account)?;
            let unread_counts = unread_counts(conn, &scope.account)?;
            let feed_ids = inbox::local_subscription_ids(conn, &scope.account)
                .map_err(|_| Failure::Unavailable)?
                .into_iter()
                .map(|(feed_id, subscription_id)| (subscription_id, feed_id))
                .collect::<BTreeMap<_, _>>();
            let mut subscriptions = catalog.subscriptions;
            if let Some(filter) = &subscription_filter {
                subscriptions.retain(|sub| {
                    filter
                        .folder_id
                        .as_ref()
                        .is_none_or(|folder_id| folder_ids.get(&sub.id) == Some(folder_id))
                        && filter
                            .label_id
                            .as_ref()
                            .is_none_or(|label_id| sub.tag_ids.contains(label_id))
                });
            }
            let (items, cursor) = page(subscriptions, |sub| &sub.id, after, limit);
            let subscriptions = items
                .into_iter()
                .map(|sub| {
                    let folder_id = folder_ids.get(&sub.id).cloned();
                    json!({
                        "id": sub.id,
                        "feed_id": feed_ids.get(&sub.id).cloned(),
                        "name": safe_text(sub.name),
                        "folder": sub.folder.map(safe_text),
                        "folder_id": folder_id,
                        "label_ids": sub.tag_ids,
                        "unread_count": unread_counts.get(&sub.id).copied().unwrap_or(0),
                        "site_domain": sub.site_domain,
                    })
                })
                .collect::<Vec<_>>();
            json!({"subscriptions": subscriptions, "next_cursor": cursor})
        }
        Operation::ListLabels => {
            let (items, cursor) = page(catalog.tags, |tag| &tag.id, after, limit);
            let labels = items
                .into_iter()
                .map(|tag| json!({"id": tag.id, "name": safe_text(tag.name)}))
                .collect::<Vec<_>>();
            json!({"labels": labels, "next_cursor": cursor})
        }
        _ => return Err(Failure::InvalidInput),
    };
    bounded(result)
}

fn unread_counts(conn: &Connection, account: &str) -> Result<BTreeMap<String, usize>, Failure> {
    let subscriptions =
        inbox::local_subscription_ids(conn, account).map_err(|_| Failure::Unavailable)?;
    let mute_filter = if SqliteMuteKeywordRepository::new(conn)
        .has_any()
        .map_err(|_| Failure::Unavailable)?
    {
        " AND NOT EXISTS (SELECT 1 FROM article_mute_matches WHERE article_id = articles.id)"
    } else {
        ""
    };
    let mut stmt = conn
        .prepare(&format!(
            "SELECT feed_id, COUNT(*) FROM articles WHERE account_id=?1 AND is_read=0{mute_filter} GROUP BY feed_id"
        ))
        .map_err(|_| Failure::Unavailable)?;
    let rows = stmt
        .query_map([account], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })
        .map_err(|_| Failure::Unavailable)?;
    let mut counts = BTreeMap::new();
    for row in rows {
        let (feed_id, count) = row.map_err(|_| Failure::Unavailable)?;
        if let Some(subscription_id) = subscriptions.get(&feed_id) {
            counts.insert(
                subscription_id.clone(),
                usize::try_from(count).map_err(|_| Failure::Unavailable)?,
            );
        }
    }
    Ok(counts)
}

fn bounded(result: serde_json::Value) -> Result<serde_json::Value, Failure> {
    let length = serde_json::to_vec(&result)
        .map_err(|_| Failure::Unavailable)?
        .len();
    if length > MAX_RESPONSE - 32 {
        return Err(Failure::Unavailable);
    }
    Ok(result)
}

fn page<T>(
    mut items: Vec<T>,
    id: impl Fn(&T) -> &str,
    after: Option<&str>,
    limit: usize,
) -> (Vec<T>, Option<String>) {
    items.sort_unstable_by(|a, b| id(a).cmp(id(b)));
    let mut items = items
        .into_iter()
        .skip_while(|item| after.is_some_and(|after| id(item) <= after))
        .take(limit + 1)
        .collect::<Vec<_>>();
    let cursor = if items.len() > limit {
        items.pop();
        items.last().map(|item| id(item).to_string())
    } else {
        None
    };
    (items, cursor)
}

mod folder_delete;
mod folder_rename;
mod subscription_rename;
#[cfg(test)]
mod tests;
mod unsubscribe;
