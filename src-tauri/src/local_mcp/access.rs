use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension, Transaction, TransactionBehavior};
use serde_json::json;
use tokio::runtime::Handle;
use tokio::sync::{watch, RwLock, Semaphore};
use tokio::task::JoinHandle;
use uuid::Uuid;

use super::metadata::safe_text;
use super::protocol::{self, Credential, Failure, Operation, Request, MAX_RESPONSE, TIMEOUT};
use super::{credential, transport::Listener, write_session::Writes};
use crate::commands::local_mcp::Status;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::{
    daily::{self, Channel},
    inbox,
};

type LabelChangeNotifier = Arc<dyn Fn(&str) + Send + Sync>;

pub(crate) struct Access {
    active: Mutex<Option<Session>>,
    readers: Arc<Semaphore>,
}

impl Default for Access {
    fn default() -> Self {
        Self {
            active: Mutex::default(),
            readers: Arc::new(Semaphore::new(1)),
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
    inbox: Option<InboxScope>,
}

impl RouteScope {
    fn enabled(&self) -> bool {
        self.standalone.is_some() || self.inbox.is_some()
    }
}

pub(crate) struct Readiness {
    pub read: Status,
    pub write: Status,
    pub read_granted: bool,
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
    let (inbox, channel) = match inbox_scope(conn, account) {
        Ok((scope, channel)) => (Some(scope), Some(channel)),
        Err(Failure::AccessDenied) => (None, None),
        Err(error) => return Err(error),
    };
    Ok((
        RouteScope {
            account: account.to_owned(),
            standalone,
            inbox,
        },
        channel,
    ))
}

fn eligible_scopes(conn: &Connection) -> Result<BTreeMap<String, RouteScope>, Failure> {
    let mut accounts = conn
        .prepare("SELECT account_id FROM feed_tag_inbox UNION SELECT account_id FROM local_mcp_read_grants")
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
    pub(crate) fn set_read_grant(
        &self,
        db: &Mutex<DbManager>,
        account: &str,
        enabled: bool,
    ) -> Result<(), Failure> {
        let db = db.lock().map_err(|_| Failure::Unavailable)?;
        set_read_grant(db.writer(), account, enabled)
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
        let read = if current.enabled() {
            route_status
        } else if account_exists(conn, account)? {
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
        })
    }

    pub(crate) fn refresh(
        &self,
        db: Arc<Mutex<DbManager>>,
        on_label_change: LabelChangeNotifier,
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
        let routes = refresh_routes(db, on_label_change, scopes, previous)?;
        if let Some(session) = active
            .as_ref()
            .filter(|session| !session.worker.is_finished() && !routes.is_empty())
        {
            session.routes.send_replace(routes);
            return Ok(());
        }
        if let Some(previous) = active.take() {
            previous.stop();
            credential::revoke();
        }
        if !routes.is_empty() {
            let key = Credential::new();
            let listener = Listener::bind(key.endpoint).map_err(|_| Failure::Unavailable)?;
            credential::store(&key)?;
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
    on_label_change: LabelChangeNotifier,
    scopes: BTreeMap<String, RouteScope>,
    mut previous: BTreeMap<String, WorkerState>,
) -> Result<BTreeMap<String, WorkerState>, Failure> {
    let mut routes = BTreeMap::new();
    for (account, scope) in scopes {
        let mut writes = Arc::default();
        if let Some(state) = previous.remove(&account) {
            if state.scope == scope {
                routes.insert(account, state);
                continue;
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

#[derive(Clone)]
struct WorkerState {
    db: Arc<Mutex<DbManager>>,
    scope: RouteScope,
    writes: Arc<Mutex<Writes>>,
    replies_enabled: Arc<RwLock<bool>>,
    on_label_change: LabelChangeNotifier,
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
        let write = request.operation.validated_write()?;
        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
        if let Some((control, mutation)) = write {
            if self.scope.inbox.is_none() {
                return Err(Failure::AccessDenied);
            }
            let behavior = match control.mode {
                super::write::Mode::Preview => TransactionBehavior::Deferred,
                super::write::Mode::Apply => TransactionBehavior::Immediate,
            };
            let tx = Transaction::new_unchecked(manager.writer(), behavior)
                .map_err(|_| Failure::Unavailable)?;
            let (current, channel) = request_scope(&tx, &self.scope, request.account.as_deref())?;
            let (Some(inbox), Some(channel)) = (current.inbox, channel) else {
                return Err(Failure::AccessDenied);
            };
            let mut writes = self.writes.lock().map_err(|_| Failure::Unavailable)?;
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
            Ok(result)
        } else {
            let snapshot = manager
                .reader()
                .unchecked_transaction()
                .map_err(|_| Failure::Unavailable)?;
            read(&snapshot, &self.scope, request)
        }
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
    loop {
        let mut connection = match listener.accept().await {
            Ok(connection) => {
                failures = 0;
                connection
            }
            Err(error) => {
                let Some(delay) = accept_retry_delay(error.kind(), failures) else {
                    tracing::warn!(code = "listener_stopped", "Local MCP");
                    break;
                };
                failures += 1;
                tokio::time::sleep(delay).await;
                continue;
            }
        };
        let session = async {
            let (request, client, server) = protocol::receive(&mut connection, &key).await?;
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
                Some(work) => match start_read(&permit, move || work.dispatch(request)) {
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
            protocol::reply(&mut connection, &key, (client, server), result).await
        };
        let _ = tokio::time::timeout(TIMEOUT, session).await;
    }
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
    let catalog = match channel {
        Some(channel) => inbox::catalog_snapshot(conn, &channel),
        None => inbox::local_catalog_snapshot(conn, &scope.account),
    }
    .map_err(|_| Failure::Unavailable)?;
    let after = request.page.after.as_deref();
    let result = match request.operation {
        Operation::ListSubscriptions => {
            let (items, cursor) = page(catalog.subscriptions, |sub| &sub.id, after, limit);
            let subscriptions = items
                .into_iter()
                .map(|sub| {
                    json!({
                        "id": sub.id,
                        "name": safe_text(sub.name),
                        "folder": sub.folder.map(safe_text),
                        "label_ids": sub.tag_ids,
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

#[cfg(test)]
mod tests;
