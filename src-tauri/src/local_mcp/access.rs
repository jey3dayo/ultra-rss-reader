use std::sync::{Arc, Mutex};

use rusqlite::Connection;
use serde_json::json;
use tokio::task::JoinHandle;
use uuid::Uuid;

use super::protocol::{self, Credential, Failure, Operation, Request, MAX_RESPONSE, TIMEOUT};
use super::{credential, transport::Listener};
use crate::commands::local_mcp::Status;
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_feed_tag::{
    daily::{self, Channel},
    inbox,
};

#[derive(Default)]
pub(crate) struct Access {
    active: Mutex<Option<Session>>,
}

struct Session {
    scope: Scope,
    worker: JoinHandle<()>,
}

impl Session {
    fn stop(mut self) {
        self.worker.abort();
        // Settings commands run this on a blocking thread. Do not confirm
        // revocation while the socket task can still start a reply.
        let _ = tokio::runtime::Handle::current().block_on(&mut self.worker);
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
}

fn scope(conn: &Connection, account: &str) -> Result<(Scope, Channel), Failure> {
    let channel = daily::channel(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .filter(|channel| channel.folder.is_some())
        .ok_or(Failure::AccessDenied)?;
    channel.check(conn).map_err(|_| Failure::AccessDenied)?;
    let receiver = inbox::receiver(conn, account)
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::AccessDenied)?;
    Ok((
        Scope {
            account: account.to_string(),
            group: channel.group.clone(),
            receiver,
        },
        channel,
    ))
}

fn account_scope(db: &Mutex<DbManager>, account: &str) -> Result<Scope, Failure> {
    let manager = db.lock().map_err(|_| Failure::Unavailable)?;
    Ok(scope(manager.reader(), account)?.0)
}

impl Access {
    pub(crate) fn status(&self, db: &Mutex<DbManager>, account: &str) -> Status {
        let Ok(mut active) = self.active.lock() else {
            return Status::Blocked;
        };
        Self::retire_stale(&mut active, db);
        match (active.as_ref(), account_scope(db, account)) {
            (Some(session), Ok(current))
                if session.scope == current && !session.worker.is_finished() =>
            {
                Status::Enabled
            }
            (Some(session), Ok(_))
                if session.scope.account != account && !session.worker.is_finished() =>
            {
                Status::OtherAccount
            }
            (_, Ok(_)) => Status::Disabled,
            _ => Status::Blocked,
        }
    }

    pub(crate) fn set(
        &self,
        db: Arc<Mutex<DbManager>>,
        account: &str,
        enabled: bool,
    ) -> Result<(), Failure> {
        let mut active = self.active.lock().map_err(|_| Failure::Unavailable)?;
        if !enabled {
            Self::end(&mut active, account);
            return Ok(());
        }
        Self::retire_stale(&mut active, &db);
        let scope = account_scope(&db, account)?;
        if let Some(session) = active
            .as_ref()
            .filter(|session| !session.worker.is_finished())
        {
            if session.scope == scope {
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
        let session_scope = scope.clone();
        *active = Some(Session {
            scope,
            worker: tokio::spawn(serve(listener, key, db, session_scope)),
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

async fn serve(mut listener: Listener, key: Credential, db: Arc<Mutex<DbManager>>, scope: Scope) {
    let mut client_id = None;
    loop {
        let mut connection = match listener.accept().await {
            Ok(connection) => connection,
            Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => continue,
            Err(_) => break,
        };
        let session = async {
            let (request, client, server) = protocol::receive(&mut connection, &key).await?;
            let db = Arc::clone(&db);
            let scope = scope.clone();
            let requested_id = request.client_id;
            let client_id = &mut client_id;
            let paired_id = *client_id;
            let result = tokio::task::spawn_blocking(move || {
                let manager = db.lock().map_err(|_| Failure::Unavailable)?;
                read(manager.reader(), &scope, request, paired_id)
            })
            .await
            .unwrap_or(Err(Failure::Unavailable));
            if result.is_ok() {
                client_id.get_or_insert(requested_id);
            }
            tracing::info!(
                code = result.as_ref().err().map_or("ok", Failure::code),
                "Local MCP read"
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

fn safe_text(text: String) -> String {
    use icu_properties::{props::GeneralCategory, CodePointMapData};
    use unicode_normalization::UnicodeNormalization;

    let categories = CodePointMapData::<GeneralCategory>::new();
    let text = text
        .chars()
        .filter(|ch| {
            !matches!(
                categories.get(*ch),
                GeneralCategory::Control | GeneralCategory::Format
            )
        })
        .take(512)
        .collect::<String>();
    let normalized = text.nfkc().collect::<String>();
    let lower = normalized.to_ascii_lowercase();
    if normalized.contains("://")
        || (normalized.contains("//") && normalized.contains('@'))
        || ["http:", "https:", "mailto:"]
            .iter()
            .any(|scheme| lower.contains(*scheme))
    {
        String::new()
    } else {
        text
    }
}

#[cfg(test)]
mod tests;
