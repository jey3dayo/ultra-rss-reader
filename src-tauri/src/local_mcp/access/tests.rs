use serde_json::Value;
use uuid::Uuid;

use super::*;
use crate::domain::types::AccountId;
use crate::infra::db::sqlite_feed_tag::SqliteFeedTagRepository;
use crate::infra::db::test_fixtures::{AccountFixture, FeedFixture};
use crate::local_mcp::protocol::Page;

fn manager() -> DbManager {
    let manager = DbManager::new_in_memory().unwrap();
    let conn = manager.writer();
    for account in ["a", "b", "local"] {
        AccountFixture::local(account).insert(conn);
    }
    conn.execute(
        "UPDATE accounts SET kind='FreshRss', server_url='https://example.test', username=id
         WHERE id IN ('a','b')",
        [],
    )
    .unwrap();
    FeedFixture::new(&AccountId("a".into()), "a-1")
        .remote_id("feed/7")
        .insert(conn);
    FeedFixture::new(&AccountId("a".into()), "a-2")
        .remote_id("feed/8")
        .insert(conn);
    FeedFixture::new(&AccountId("b".into()), "b-1")
        .remote_id("feed/7")
        .insert(conn);
    conn.execute(
        "UPDATE feeds SET title='Other account' WHERE account_id='b'",
        [],
    )
    .unwrap();
    let labels = SqliteFeedTagRepository::new(conn, "a").unwrap();
    labels.create("Comics").unwrap();
    labels
        .create("https:/\u{200B}/name:synthetic-secret@example.test/hidden")
        .unwrap();
    manager
}

fn join_inbox(conn: &Connection, account: &str) {
    let tx = conn.unchecked_transaction().unwrap();
    daily::join(&tx, account, "/mock").unwrap();
    let channel = daily::channel(&tx, account).unwrap().unwrap();
    inbox::configure(&tx, &channel, true).unwrap();
    tx.commit().unwrap();
}

fn enable(conn: &Connection, account: &str) -> Scope {
    join_inbox(conn, account);
    conn.execute(
        "UPDATE feed_tag_inbox SET mcp_read_enabled=1 WHERE account_id=?1",
        [account],
    )
    .unwrap();
    granted_scope(conn, account).unwrap().0
}

fn subscriptions(after: Option<String>, limit: u16) -> Request {
    Request {
        operation: Operation::ListSubscriptions,
        page: Page {
            after,
            limit: Some(limit),
        },
        client_id: Uuid::new_v4(),
    }
}

#[test]
fn read_scope_is_off_by_default_and_invalidates_on_inbox_replacement() {
    let db = Mutex::new(manager());
    let access = Access::default();
    assert!(matches!(
        access.snapshot(&db, "local").unwrap(),
        (Status::Blocked, false)
    ));
    assert!(matches!(
        access.snapshot(&db, "a").unwrap(),
        (Status::Blocked, false)
    ));
    let grant = enable(db.lock().unwrap().writer(), "a");
    assert!(matches!(
        access.snapshot(&db, "a").unwrap(),
        (Status::ReadUnavailable, false)
    ));
    assert!(matches!(
        access.snapshot(&db, "b").unwrap(),
        (Status::OtherAccount, false)
    ));

    let guard = db.lock().unwrap();
    let conn = guard.writer();
    let channel = daily::channel(conn, "a").unwrap().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, false).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, true).unwrap();
    tx.commit().unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn a_failed_grant_lookup_returns_an_error() {
    let db = Mutex::new(manager());
    db.lock()
        .unwrap()
        .writer()
        .execute("ALTER TABLE feed_tag_inbox RENAME TO unavailable_inbox", [])
        .unwrap();
    assert!(matches!(
        Access::default().snapshot(&db, "a"),
        Err(Failure::Unavailable)
    ));
}

#[test]
fn an_unavailable_saved_grant_stays_visible_and_revocable() {
    let db = Arc::new(Mutex::new(manager()));
    {
        let manager = db.lock().unwrap();
        enable(manager.writer(), "a");
        manager
            .writer()
            .execute(
                "UPDATE feed_tag_sync SET group_digest='stale' WHERE account_id='a'",
                [],
            )
            .unwrap();
    }
    let access = Access::default();
    assert_eq!(access.restore(db.clone()), Err(Failure::AccessDenied));
    assert!(matches!(
        access.snapshot(&db, "a").unwrap(),
        (Status::ReadUnavailable, false)
    ));
    assert!(matches!(
        access.snapshot(&db, "b").unwrap(),
        (Status::OtherAccount, false)
    ));
    access.set(db.clone(), "a", None, Arc::new(|_| {})).unwrap();
    assert_eq!(saved_account(&db).unwrap(), None);
}

#[test]
fn reselecting_the_same_folder_revokes_reads_with_the_inbox_still_configured() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    let tx = conn.unchecked_transaction().unwrap();
    daily::change_folder(&tx, "a", "/mock").unwrap();
    tx.commit().unwrap();
    assert_eq!(scope(conn, "a").unwrap().0.receiver, grant.receiver);
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn authenticated_readers_get_bounded_metadata_without_urls_or_other_accounts() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    join_inbox(conn, "b");
    conn.execute(
        "UPDATE feeds SET title='https://name:synthetic-secret@example.test/' WHERE id='a-1'",
        [],
    )
    .unwrap();

    let query = subscriptions(None, 1);
    assert!(read(conn, &grant, query).is_ok());
    assert_eq!(
        read(conn, &grant, subscriptions(None, 51)),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        read(conn, &grant, subscriptions(Some("other-account".into()), 1)),
        Err(Failure::InvalidInput)
    );

    let first = read(conn, &grant, subscriptions(None, 1)).unwrap();
    let cursor = first["next_cursor"].as_str().unwrap().to_owned();
    let second = read(conn, &grant, subscriptions(Some(cursor.clone()), 1)).unwrap();
    assert_eq!(first["subscriptions"][0]["id"], cursor);
    assert_ne!(
        first["subscriptions"][0]["id"],
        second["subscriptions"][0]["id"]
    );
    assert_eq!(second["next_cursor"], Value::Null);

    let labels = read(
        conn,
        &grant,
        Request {
            operation: Operation::ListLabels,
            page: Page::default(),
            client_id: Uuid::new_v4(),
        },
    )
    .unwrap();
    assert_eq!(labels["labels"].as_array().unwrap().len(), 2);
    assert!(labels.to_string().contains("Comics"));

    for response in [first, second, labels] {
        let text = response.to_string();
        for absent in [
            "http",
            "example.test",
            "synthetic-secret",
            "Other account",
            "receiver_id",
            "account_id",
            "feed/",
        ] {
            assert!(!text.contains(absent));
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn revocation_waits_until_the_reply_task_has_stopped() {
    let db = manager();
    let scope = enable(db.writer(), "a");
    let (started, running) = tokio::sync::oneshot::channel();
    let worker = tokio::spawn(async move {
        started.send(()).unwrap();
        std::future::pending::<()>().await;
    });
    running.await.unwrap();
    let abort_handle = worker.abort_handle();
    let runtime = Handle::current();
    std::thread::spawn(move || {
        Session {
            scope,
            permission: Permission::Read,
            writes: Arc::new(Mutex::new(Writes::default())),
            worker,
            runtime,
        }
        .stop()
    })
    .join()
    .unwrap();
    assert!(abort_handle.is_finished());
}

#[tokio::test]
async fn unavailable_reader_is_not_replaced_until_its_blocking_query_exits() {
    let access = Access::default();
    let (started, running) = tokio::sync::oneshot::channel();
    let (end, wait) = std::sync::mpsc::channel();
    let mut slow = start_read(&access.readers, move || {
        started.send(()).unwrap();
        wait.recv().unwrap();
    })
    .unwrap();
    running.await.unwrap();
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(10), &mut slow)
            .await
            .is_err()
    );
    assert_eq!(
        start_read(&access.readers, || ()).err(),
        Some(Failure::Busy)
    );

    end.send(()).unwrap();
    slow.await.unwrap();
    assert_eq!(start_read(&access.readers, || 7).unwrap().await.unwrap(), 7);
}

#[test]
fn changed_account_identity_or_deletion_revokes_scope_but_display_name_does_not() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    conn.execute("UPDATE accounts SET name='Renamed' WHERE id='a'", [])
        .unwrap();
    assert!(read(conn, &grant, subscriptions(None, 1)).is_ok());
    conn.execute(
        "UPDATE accounts SET server_url='https://other.example.test' WHERE id='a'",
        [],
    )
    .unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
    conn.execute(
        "UPDATE accounts SET server_url='https://example.test' WHERE id='a'",
        [],
    )
    .unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
    conn.execute("DELETE FROM accounts WHERE id='a'", [])
        .unwrap();
    assert_eq!(
        read(conn, &grant, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn accept_retries_only_transient_errors_and_stops_after_five_backoffs() {
    assert_eq!(
        accept_retry_delay(ErrorKind::ConnectionAborted, 0),
        Some(Duration::from_millis(25))
    );
    assert_eq!(
        accept_retry_delay(ErrorKind::ConnectionAborted, 4),
        Some(Duration::from_millis(400))
    );
    assert_eq!(accept_retry_delay(ErrorKind::ConnectionAborted, 5), None);
    assert_eq!(accept_retry_delay(ErrorKind::InvalidInput, 0), None);
}

fn write_worker(permission: Permission) -> WorkerState {
    let manager = manager();
    let scope = enable(manager.writer(), "a");
    WorkerState {
        db: Arc::new(Mutex::new(manager)),
        scope,
        permission,
        writes: Arc::new(Mutex::new(Writes::default())),
        permit: Arc::new(Semaphore::new(1)),
        on_label_change: Arc::new(|_| {}),
    }
}

fn mcp_control(request_id: Uuid, preview_id: Option<Uuid>) -> crate::local_mcp::write::Control {
    use crate::local_mcp::write::{Control, Mode};

    Control {
        request_id,
        preview_id,
        mode: if preview_id.is_some() {
            Mode::Apply
        } else {
            Mode::Preview
        },
    }
}

fn preview_token(preview: &Value) -> Uuid {
    preview["preview_id"].as_str().unwrap().parse().unwrap()
}

fn create_label(
    name: &str,
    request_id: Uuid,
    preview_id: Option<Uuid>,
    client_id: Uuid,
) -> Request {
    use crate::local_mcp::write::Create;

    Request {
        operation: Operation::CreateLabel(Create {
            name: name.to_owned(),
            change: mcp_control(request_id, preview_id),
        }),
        page: Page::default(),
        client_id,
    }
}

fn assign_label(
    label_id: &str,
    subscriptions: Vec<String>,
    request_id: Uuid,
    preview_id: Option<Uuid>,
    client_id: Uuid,
) -> Request {
    use crate::local_mcp::write::Assign;

    Request {
        operation: Operation::AddLabelAssignments(Assign {
            label_id: label_id.to_owned(),
            subscription_ids: subscriptions,
            change: mcp_control(request_id, preview_id),
        }),
        page: Page::default(),
        client_id,
    }
}

#[test]
fn write_requires_explicit_permission_and_the_already_paired_client() {
    let reader = write_worker(Permission::Read);
    let client = Uuid::new_v4();
    assert_eq!(
        reader.dispatch(create_label("New", Uuid::new_v4(), None, client)),
        Err(Failure::WriteNotAllowed)
    );
    let writer = write_worker(Permission::Write);
    assert!(writer.dispatch(subscriptions(None, 1)).is_ok());
    let request_id = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("New", request_id, None, client))
        .expect("the paired client is eligible to preview a label");
    assert_eq!(preview["status"], "preview");
    assert_eq!(
        writer.dispatch(create_label("New", Uuid::new_v4(), None, Uuid::new_v4())),
        Err(Failure::AccessDenied)
    );
    writer.writes.lock().unwrap().revoke();
    assert_eq!(
        writer.dispatch(create_label(
            "New",
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            client
        )),
        Err(Failure::AccessDenied)
    );
    assert!(
        !SqliteFeedTagRepository::new(writer.db.lock().unwrap().reader(), "a")
            .unwrap()
            .list()
            .unwrap()
            .iter()
            .any(|label| label.name == "New")
    );
}

#[test]
fn creation_is_atomic_and_namespaced_and_replays_even_after_a_session_is_replaced() {
    let mut writer = write_worker(Permission::Write);
    let client = Uuid::new_v4();
    let preview_id = Uuid::new_v4();
    let apply_id = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("New", preview_id, None, client))
        .expect("the plan should create a label");
    let proposed_id = preview["label_id"].as_str().unwrap().to_owned();
    let preview_id = preview_token(&preview);
    assert_eq!(preview["labels_to_create"], 1);
    {
        let db = writer.db.lock().unwrap();
        let conn = db.writer();
        let tx = conn.unchecked_transaction().unwrap();
        let scope = daily::channel(&tx, "a").unwrap().unwrap();
        let request = json!({
            "version": 1,
            "receiver_id": writer.scope.receiver,
            "request_id": apply_id,
            "mode": "preview",
            "tags": [{"id": Uuid::new_v4(), "name": "JSON preview"}],
            "assignments": [],
        });
        let recorded = inbox::process(
            &tx,
            &scope,
            &writer.scope.receiver,
            &apply_id.to_string(),
            request.to_string().as_bytes(),
        )
        .expect("a JSON UUID must not conflict with the MCP key")
        .unwrap();
        assert!(!recorded.changed);
        tx.commit().unwrap();

        let rows = SqliteFeedTagRepository::new(conn, "a")
            .unwrap()
            .list()
            .unwrap();
        assert!(!rows.iter().any(|tag| tag.id == proposed_id));
    }
    let result = writer
        .dispatch(create_label("New", apply_id, Some(preview_id), client))
        .expect("matching preview should apply");
    assert_eq!(result["label_id"], proposed_id);
    assert_eq!(result["labels_created"], 1);

    writer.writes = Arc::new(Mutex::new(Writes::default()));
    let new_client = Uuid::new_v4();
    assert_eq!(
        writer.dispatch(create_label("New", apply_id, Some(preview_id), new_client)),
        Ok(result)
    );
    assert_eq!(
        writer.dispatch(create_label(
            "Different",
            apply_id,
            Some(preview_id),
            new_client
        )),
        Err(Failure::RequestIdConflict)
    );
    let duplicate = writer
        .dispatch(create_label("new", Uuid::new_v4(), None, new_client))
        .expect("same name must be reported without creating another label");
    assert_eq!(duplicate["status"], "blocked");
    assert_eq!(duplicate["label_name_conflict"], true);
    {
        let db = writer.db.lock().unwrap();
        let labels = SqliteFeedTagRepository::new(db.reader(), "a")
            .unwrap()
            .list()
            .unwrap();
        assert_eq!(labels.iter().filter(|tag| tag.name == "New").count(), 1);
        let key = format!("mcp:{apply_id}");
        assert!(inbox::find_request(db.reader(), "a", &key)
            .unwrap()
            .is_some());
        assert!(inbox::find_request(db.reader(), "a", &apply_id.to_string())
            .unwrap()
            .is_some());
        let tx = db.writer().unchecked_transaction().unwrap();
        let channel = daily::channel(&tx, "a").unwrap().unwrap();
        inbox::configure(&tx, &channel, false).unwrap();
        tx.commit().unwrap();
        let retired = inbox::find_request(db.reader(), "a", &key)
            .unwrap()
            .unwrap();
        assert_eq!(retired.receiver, None);
        assert_eq!(retired.digest, None);
        assert_eq!(retired.receipt, None);
    }
    assert_eq!(
        writer.dispatch(create_label("New", apply_id, Some(preview_id), new_client)),
        Err(Failure::AccessDenied)
    );
}

#[test]
fn assignment_preview_blocks_unknown_targets_and_is_rechecked_after_json_intake() {
    let writer = write_worker(Permission::Write);
    let client = Uuid::new_v4();
    let listing = writer.dispatch(subscriptions(None, 50)).unwrap();
    let ids = listing["subscriptions"].as_array().unwrap();
    let subscription_id = ids[0]["id"].as_str().unwrap().to_owned();
    let second_id = ids[1]["id"].as_str().unwrap().to_owned();
    let proc = |operation| writer.dispatch(operation);
    let create_id = Uuid::new_v4();
    let proposed = proc(create_label("New", create_id, None, client)).unwrap();
    let label_id = proposed["label_id"].as_str().unwrap();
    proc(create_label(
        "New",
        Uuid::new_v4(),
        Some(preview_token(&proposed)),
        client,
    ))
    .unwrap();
    let unknown = "f".repeat(64);
    let blocked = proc(assign_label(
        label_id,
        vec![subscription_id.clone(), unknown.clone()],
        Uuid::new_v4(),
        None,
        client,
    ))
    .unwrap();
    assert_eq!(blocked["status"], "blocked");
    assert_eq!(blocked["unknown_subscription_ids"], json!([unknown]));

    let preview_id = Uuid::new_v4();
    let proposed_batch = proc(assign_label(
        label_id,
        vec![subscription_id.clone(), second_id.clone()],
        preview_id,
        None,
        client,
    ))
    .unwrap();
    assert_eq!(proposed_batch["assignments_to_add"], 2);
    let preview_id = preview_token(&proposed_batch);
    {
        let db = writer.db.lock().unwrap();
        let tx = db.writer().unchecked_transaction().unwrap();
        let channel = daily::channel(&tx, "a").unwrap().unwrap();
        let json_id = Uuid::new_v4();
        let request = json!({
            "version": 1,
            "receiver_id": writer.scope.receiver,
            "request_id": json_id,
            "mode": "apply",
            "tags": [],
            "assignments": [{"tag_id": label_id, "subscription_id": subscription_id}],
        });
        let result = inbox::process(
            &tx,
            &channel,
            &writer.scope.receiver,
            &json_id.to_string(),
            request.to_string().as_bytes(),
        )
        .unwrap()
        .unwrap();
        assert!(result.changed);
        tx.commit().unwrap();
    }
    assert_eq!(
        proc(assign_label(
            label_id,
            vec![subscription_id.clone(), second_id.clone()],
            Uuid::new_v4(),
            Some(preview_id),
            client
        )),
        Err(Failure::PreviewChanged)
    );
    let preview_id = Uuid::new_v4();
    let current = proc(assign_label(
        label_id,
        vec![subscription_id.clone(), second_id.clone()],
        preview_id,
        None,
        client,
    ))
    .unwrap();
    assert_eq!(current["assignments_to_add"], 1);
    let preview_id = preview_token(&current);
    let result = proc(assign_label(
        label_id,
        vec![second_id, subscription_id],
        Uuid::new_v4(),
        Some(preview_id),
        client,
    ))
    .unwrap();
    assert_eq!(result["assignments_added"], 1);
}

#[test]
fn changed_sync_folder_rejects_reads_and_apply_before_the_grant_is_revoked() {
    let writer = write_worker(Permission::Write);
    let client = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("Wrong folder", Uuid::new_v4(), None, client))
        .unwrap();
    assert_eq!(preview["labels_to_create"], 1);
    {
        let db = writer.db.lock().unwrap();
        let tx = db.writer().unchecked_transaction().unwrap();
        daily::change_folder(&tx, "a", "/different-fixture-folder").unwrap();
        tx.commit().unwrap();
        let changed = daily::channel(db.reader(), "a").unwrap().unwrap();
        assert_eq!(changed.group, writer.scope.group);
        assert_ne!(
            changed.folder.as_deref(),
            Some(writer.scope.folder.as_str())
        );
        assert_eq!(inbox::receiver(db.reader(), "a").unwrap(), None);
    }
    let read = || {
        writer.dispatch(Request {
            client_id: client,
            ..subscriptions(None, 50)
        })
    };
    assert_eq!(read(), Err(Failure::AccessDenied));
    let request = Uuid::new_v4();
    assert_eq!(
        writer.dispatch(create_label(
            "Wrong folder",
            request,
            Some(preview_token(&preview)),
            client
        )),
        Err(Failure::AccessDenied)
    );
    assert_no_label_write(&writer, &preview, request, "Wrong folder");
    {
        let db = writer.db.lock().unwrap();
        let tx = db.writer().unchecked_transaction().unwrap();
        let channel = daily::channel(&tx, "a").unwrap().unwrap();
        inbox::configure(&tx, &channel, true).unwrap();
        tx.commit().unwrap();
        let replacement = scope(db.reader(), "a").unwrap().0;
        assert_ne!(replacement.receiver, writer.scope.receiver);
    }
    assert_eq!(read(), Err(Failure::AccessDenied));
}

#[test]
fn receipt_failure_rolls_back_the_mcp_mutation_and_sync_event() {
    let writer = write_worker(Permission::Write);
    let client = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("Not saved", Uuid::new_v4(), None, client))
        .unwrap();
    {
        let db = writer.db.lock().unwrap();
        db.writer()
            .execute_batch(
                "CREATE TRIGGER reject_mcp_receipt BEFORE INSERT ON feed_tag_inbox_requests
             WHEN NEW.request_id LIKE 'mcp:%' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
            )
            .unwrap();
    }
    let request = Uuid::new_v4();
    assert_eq!(
        writer.dispatch(create_label(
            "Not saved",
            request,
            Some(preview_token(&preview)),
            client
        )),
        Err(Failure::Unavailable)
    );
    assert_no_label_write(&writer, &preview, request, "Not saved");
}

fn assert_no_label_write(writer: &WorkerState, preview: &Value, request: Uuid, name: &str) {
    let db = writer.db.lock().unwrap();
    let labels = SqliteFeedTagRepository::new(db.reader(), "a")
        .unwrap()
        .list()
        .unwrap();
    assert!(!labels.iter().any(|tag| tag.name == name));
    assert!(
        inbox::find_request(db.reader(), "a", &format!("mcp:{request}"))
            .unwrap()
            .is_none()
    );
    let label_id = preview["label_id"].as_str().unwrap();
    let events: i64 = db
        .reader()
        .query_row(
            "SELECT count(*) FROM feed_tag_sync_events WHERE instr(payload, ?1)>0",
            [label_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(events, 0);
}
