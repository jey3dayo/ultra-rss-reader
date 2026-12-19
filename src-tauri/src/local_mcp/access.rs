use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{Connection, Transaction, TransactionBehavior};
use serde_json::json;
use tokio::runtime::Handle;
use tokio::sync::{watch, RwLock, Semaphore};
use tokio::task::JoinHandle;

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
struct Scope {
    account: String,
    receiver: String,
    group: String,
    folder: String,
}

fn scope(conn: &Connection, account: &str) -> Result<(Scope, Channel), Failure> {
    let channel = daily::channel(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    let folder = channel.folder.clone().ok_or(Failure::AccessDenied)?;
    channel.check(conn).map_err(|_| Failure::AccessDenied)?;
    let receiver = inbox::receiver(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    Ok((
        Scope {
            account: account.to_string(),
            group: channel.group.clone(),
            receiver,
            folder,
        },
        channel,
    ))
}

fn eligible_scopes(conn: &Connection) -> Result<BTreeMap<String, Scope>, Failure> {
    let mut accounts = conn
        .prepare("SELECT account_id FROM feed_tag_inbox")
        .map_err(|_| Failure::Unavailable)?;
    let rows = accounts
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|_| Failure::Unavailable)?;
    let mut scopes = BTreeMap::new();
    for account in rows {
        let account = account.map_err(|_| Failure::Unavailable)?;
        match scope(conn, &account) {
            Ok((scope, _)) => {
                scopes.insert(account, scope);
            }
            Err(Failure::AccessDenied) => {}
            Err(error) => return Err(error),
        }
    }
    Ok(scopes)
}

impl Access {
    pub(crate) fn snapshot(&self, db: &Mutex<DbManager>, account: &str) -> Result<Status, Failure> {
        let active = self.active.lock().map_err(|_| Failure::Unavailable)?;
        let db = db.lock().map_err(|_| Failure::Unavailable)?;
        match scope(db.reader(), account) {
            Ok((current, _)) => Ok(
                if active.as_ref().is_some_and(|session| {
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
                },
            ),
            Err(Failure::AccessDenied) => Ok(
                if daily::channel(db.reader(), account)
                    .map_err(|_| Failure::Unavailable)?
                    .is_some_and(|channel| channel.folder.is_some())
                {
                    Status::Disabled
                } else {
                    Status::Blocked
                },
            ),
            Err(error) => Err(error),
        }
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
        let mut routes = BTreeMap::new();
        for (account, scope) in scopes {
            let route = previous
                .get(&account)
                .filter(|state| state.scope == scope)
                .cloned()
                .unwrap_or_else(|| WorkerState {
                    db: db.clone(),
                    scope,
                    writes: Arc::default(),
                    replies_enabled: Arc::new(RwLock::new(true)),
                    on_label_change: on_label_change.clone(),
                });
            routes.insert(account, route);
        }
        for (account, state) in previous {
            if routes
                .get(&account)
                .is_none_or(|new| new.scope != state.scope)
            {
                state
                    .writes
                    .lock()
                    .map_err(|_| Failure::Unavailable)?
                    .revoke();
                *state.replies_enabled.blocking_write() = false;
            }
        }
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
    scope: Scope,
    writes: Arc<Mutex<Writes>>,
    replies_enabled: Arc<RwLock<bool>>,
    on_label_change: LabelChangeNotifier,
}

impl WorkerState {
    fn dispatch(&self, request: Request) -> Result<serde_json::Value, Failure> {
        let write = request.operation.validated_write()?;
        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
        if let Some((control, mutation)) = write {
            let behavior = match control.mode {
                super::write::Mode::Preview => TransactionBehavior::Deferred,
                super::write::Mode::Apply => TransactionBehavior::Immediate,
            };
            let tx = Transaction::new_unchecked(manager.writer(), behavior)
                .map_err(|_| Failure::Unavailable)?;
            let (current, channel) = request_scope(&tx, &self.scope, request.account.as_deref())?;
            if current != self.scope {
                return Err(Failure::AccessDenied);
            }
            let mut writes = self.writes.lock().map_err(|_| Failure::Unavailable)?;
            let (result, changed) = writes.call(
                &tx,
                &channel,
                &current.receiver,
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
    grant: &Scope,
    account: Option<&str>,
) -> Result<(Scope, Channel), Failure> {
    if account.is_some_and(|account| account != grant.account)
        || (account.is_none() && eligible_scopes(conn)?.len() != 1)
    {
        return Err(Failure::AccessDenied);
    }
    scope(conn, &grant.account)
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

fn read(conn: &Connection, grant: &Scope, request: Request) -> Result<serde_json::Value, Failure> {
    let limit = request.limit()?;
    let (scope, channel) = request_scope(conn, grant, request.account.as_deref())?;
    if scope != *grant {
        return Err(Failure::AccessDenied);
    }
    if matches!(request.operation, Operation::ResolveAccount) {
        return Ok(json!(scope.account));
    }
    let catalog = inbox::catalog_snapshot(conn, &channel).map_err(|_| Failure::Unavailable)?;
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
