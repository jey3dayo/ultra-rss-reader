use std::io::ErrorKind;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use rusqlite::{Connection, Transaction, TransactionBehavior};
use serde_json::json;
use tokio::runtime::Handle;
use tokio::sync::Semaphore;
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
    paired: Arc<AtomicBool>,
    scope: Scope,
    permission: Permission,
    writes: Arc<Mutex<Writes>>,
    worker: JoinHandle<()>,
    runtime: Handle,
}

impl Session {
    fn stop(mut self) {
        if let Ok(mut writes) = self.writes.lock() {
            writes.revoke();
        }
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

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Permission {
    Read,
    Write,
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

fn account_scope(db: &Mutex<DbManager>, account: &str) -> Result<Scope, Failure> {
    let manager = db.lock().map_err(|_| Failure::Unavailable)?;
    Ok(scope(manager.reader(), account)?.0)
}

impl Access {
    pub(crate) fn snapshot(&self, db: &Mutex<DbManager>, account: &str) -> (Status, bool) {
        let Ok(mut active) = self.active.lock() else {
            return (Status::Blocked, false);
        };
        Self::retire_stale(&mut active, db);
        match (active.as_ref(), account_scope(db, account)) {
            (Some(session), Ok(current))
                if session.scope == current && !session.worker.is_finished() =>
            {
                let status = match session.permission {
                    Permission::Read => Status::Enabled,
                    Permission::Write => Status::WriteEnabled,
                };
                (status, session.paired.load(Ordering::Relaxed))
            }
            (Some(session), Ok(_))
                if session.scope.account != account && !session.worker.is_finished() =>
            {
                (Status::OtherAccount, false)
            }
            (_, Ok(_)) => (Status::Disabled, false),
            _ => (Status::Blocked, false),
        }
    }

    pub(crate) fn set(
        &self,
        db: Arc<Mutex<DbManager>>,
        account: &str,
        permission: Option<Permission>,
        on_label_change: LabelChangeNotifier,
    ) -> Result<(), Failure> {
        let mut active = self.active.lock().map_err(|_| Failure::Unavailable)?;
        let Some(permission) = permission else {
            Self::end(&mut active, account);
            return Ok(());
        };
        Self::retire_stale(&mut active, &db);
        let scope = account_scope(&db, account)?;
        if let Some(session) = active
            .as_ref()
            .filter(|session| !session.worker.is_finished())
        {
            if session.scope == scope && session.permission == permission {
                return Ok(());
            }
            if session.scope.account != account {
                return Err(Failure::AccessDenied);
            }
        }
        let key = Credential::new();
        let listener = Listener::bind(key.endpoint).map_err(|_| Failure::Unavailable)?;
        credential::store(&key)?;
        if let Some(previous) = active.take() {
            previous.stop();
        }
        let worker_state = WorkerState {
            db,
            scope: scope.clone(),
            permission,
            writes: Arc::new(Mutex::new(Writes::default())),
            permit: Arc::clone(&self.readers),
            on_label_change,
        };
        let paired = Arc::new(AtomicBool::new(false));
        *active = Some(Session {
            paired: Arc::clone(&paired),
            scope,
            permission,
            writes: Arc::clone(&worker_state.writes),
            worker: tokio::spawn(serve(listener, key, worker_state, paired)),
            runtime: Handle::current(),
        });
        Ok(())
    }

    pub(crate) fn revoke_account(&self, account: &str) {
        if let Ok(mut active) = self.active.lock() {
            Self::end(&mut active, account);
        }
    }

    fn retire_stale(active: &mut Option<Session>, db: &Mutex<DbManager>) {
        let revoke = active.as_ref().is_some_and(|session| {
            session.worker.is_finished()
                || match account_scope(db, &session.scope.account) {
                    Ok(current) => current != session.scope,
                    Err(Failure::AccessDenied) => true,
                    Err(_) => false,
                }
        });
        if revoke {
            Self::stop(active);
        }
    }

    fn end(active: &mut Option<Session>, account: &str) {
        if active
            .as_ref()
            .is_some_and(|session| session.scope.account == account)
        {
            Self::stop(active);
        }
    }

    fn stop(active: &mut Option<Session>) {
        if let Some(session) = active.take() {
            session.stop();
            credential::revoke();
        }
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
    permission: Permission,
    writes: Arc<Mutex<Writes>>,
    permit: Arc<Semaphore>,
    on_label_change: LabelChangeNotifier,
}

impl WorkerState {
    fn dispatch(
        &self,
        request: Request,
        client_id: Option<Uuid>,
    ) -> Result<serde_json::Value, Failure> {
        if client_id.is_some_and(|id| id != request.client_id) {
            return Err(Failure::AccessDenied);
        }
        let write = request.operation.validated_write()?;
        if write.is_some() && self.permission != Permission::Write {
            return Err(Failure::WriteNotAllowed);
        }
        let manager = self.db.lock().map_err(|_| Failure::Unavailable)?;
        if let Some((control, mutation)) = write {
            let behavior = match control.mode {
                super::write::Mode::Preview => TransactionBehavior::Deferred,
                super::write::Mode::Apply => TransactionBehavior::Immediate,
            };
            let tx = Transaction::new_unchecked(manager.writer(), behavior)
                .map_err(|_| Failure::Unavailable)?;
            let (current, channel) = scope(&tx, &self.scope.account)?;
            if current != self.scope {
                return Err(Failure::AccessDenied);
            }
            let mut writes = self.writes.lock().map_err(|_| Failure::Unavailable)?;
            let (result, changed) =
                writes.call(&tx, &channel, &current.receiver, control, mutation)?;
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
            read(&snapshot, &self.scope, request, client_id)
        }
    }
}

async fn serve(
    mut listener: Listener,
    key: Credential,
    state: WorkerState,
    paired: Arc<AtomicBool>,
) {
    let mut client_id = None;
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
            let requested_id = request.client_id;
            let paired_id = client_id;
            let work = state.clone();
            let result = match start_read(&state.permit, move || work.dispatch(request, paired_id))
            {
                Ok(task) => task.await.unwrap_or(Err(Failure::Unavailable)),
                Err(error) => Err(error),
            };
            if result.is_ok() {
                client_id.get_or_insert(requested_id);
                paired.store(true, Ordering::Relaxed);
            }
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
    grant: &Scope,
    request: Request,
    client_id: Option<Uuid>,
) -> Result<serde_json::Value, Failure> {
    if client_id.is_some_and(|id| id != request.client_id) {
        return Err(Failure::AccessDenied);
    }
    let limit = request.limit()?;
    let (scope, channel) = scope(conn, &grant.account)?;
    if scope != *grant {
        return Err(Failure::AccessDenied);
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
