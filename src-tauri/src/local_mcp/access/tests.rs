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

fn enable(conn: &Connection, account: &str) -> RouteScope {
    join_inbox(conn, account);
    route_scope(conn, account).unwrap().0
}

fn subscriptions(after: Option<String>, limit: u16) -> Request {
    Request {
        account: Some("a".to_string()),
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
        access.snapshot(&db, "local").unwrap().read,
        Status::Disabled
    ));
    assert!(matches!(
        access.snapshot(&db, "a").unwrap().read,
        Status::Disabled
    ));
    let grant = enable(db.lock().unwrap().writer(), "a");
    assert!(matches!(
        access.snapshot(&db, "a").unwrap().read,
        Status::Unavailable
    ));
    assert!(matches!(
        access.snapshot(&db, "b").unwrap().read,
        Status::Disabled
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

#[tokio::test]
async fn standalone_grant_reads_local_account_without_inbox_and_never_authorizes_write() {
    let db = manager();
    let conn = db.writer();
    FeedFixture::new(&AccountId("local".into()), "local-feed").insert(conn);
    let repo = SqliteFeedTagRepository::new(conn, "local").unwrap();
    let label = repo.create("Local label").unwrap();
    conn.execute(
        "INSERT INTO feed_tag_links (account_id, feed_id, tag_id) VALUES ('local', 'local-feed', ?1)",
        [&label.id],
    ).unwrap();

    set_read_grant(conn, "local", true).unwrap();
    let (scope, _) = route_scope(conn, "local").unwrap();
    assert!(scope.inbox.is_none());
    let state = WorkerState {
        db: Arc::new(Mutex::new(db)),
        scope,
        writes: Arc::default(),
        replies_enabled: Arc::new(RwLock::new(true)),
        on_label_change: Arc::new(|_| {}),
    };
    let server_key = Credential::new();
    let client_key = serde_json::from_value(serde_json::to_value(&server_key).unwrap()).unwrap();
    let endpoint = server_key.endpoint;
    let listener = Listener::bind(endpoint).unwrap();
    let (_routes, current) = watch::channel(BTreeMap::from([("local".to_string(), state.clone())]));
    let worker = tokio::spawn(serve(
        listener,
        server_key,
        current,
        Arc::new(Semaphore::new(1)),
    ));
    let call = |request| async {
        let mut stream = super::super::transport::connect(endpoint).await.unwrap();
        tokio::time::timeout(TIMEOUT, protocol::call(&mut stream, &client_key, request))
            .await
            .unwrap()
            .unwrap()
    };
    let local_request = |operation| Request {
        account: Some("local".into()),
        operation,
        page: Page::default(),
        client_id: Uuid::new_v4(),
    };
    let subscriptions = call(local_request(Operation::ListSubscriptions))
        .await
        .unwrap();
    assert_eq!(subscriptions["subscriptions"].as_array().unwrap().len(), 1);
    assert_eq!(
        subscriptions["subscriptions"][0]["label_ids"],
        json!([label.id])
    );
    assert_ne!(subscriptions["subscriptions"][0]["id"], "local-feed");
    let labels = call(local_request(Operation::ListLabels)).await.unwrap();
    assert_eq!(
        labels["labels"],
        json!([{"id": label.id, "name": "Local label"}])
    );

    let create = create_label("Denied", Uuid::new_v4(), None, Uuid::new_v4());
    assert_eq!(
        call(local_request(create.operation)).await,
        Err(Failure::AccessDenied),
    );

    {
        let db = state.db.lock().unwrap();
        set_read_grant(db.writer(), "local", false).unwrap();
        set_read_grant(db.writer(), "local", true).unwrap();
    }
    assert_eq!(
        call(local_request(Operation::ListLabels)).await,
        Err(Failure::AccessDenied)
    );
    worker.abort();
}

#[test]
fn standalone_grant_survives_sync_change_and_is_revoked_by_account_identity_change() {
    let db = manager();
    let conn = db.writer();
    set_read_grant(conn, "a", true).unwrap();
    join_inbox(conn, "a");
    let (before, _) = route_scope(conn, "a").unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    daily::change_folder(&tx, "a", "/new-folder").unwrap();
    tx.commit().unwrap();

    let (after, _) = route_scope(conn, "a").unwrap();
    assert_eq!(before.standalone, after.standalone);
    assert!(after.inbox.is_none());
    assert!(read(conn, &after, subscriptions(None, 1)).is_ok());

    conn.execute("UPDATE accounts SET username='other' WHERE id='a'", [])
        .unwrap();
    conn.execute("UPDATE accounts SET username='a' WHERE id='a'", [])
        .unwrap();
    assert!(route_scope(conn, "a").unwrap().0.standalone.is_none());
    assert_eq!(
        read(conn, &after, subscriptions(None, 1)),
        Err(Failure::AccessDenied)
    );

    set_read_grant(conn, "a", true).unwrap();
    conn.execute("DELETE FROM accounts WHERE id='a'", [])
        .unwrap();
    assert!(!eligible_scopes(conn).unwrap().contains_key("a"));
    assert_eq!(set_read_grant(conn, "a", true), Err(Failure::AccessDenied));
}

#[test]
fn a_failed_grant_lookup_returns_an_error() {
    let db = Mutex::new(manager());
    join_inbox(db.lock().unwrap().writer(), "a");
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
fn default_route_requires_one_enabled_intake_and_explicit_routes_never_fall_back() {
    let db = manager();
    let conn = db.writer();
    let grant = enable(conn, "a");
    assert!(request_scope(conn, &grant, None).is_ok());
    enable(conn, "b");
    assert!(matches!(
        request_scope(conn, &grant, None),
        Err(Failure::AccessDenied)
    ));
    assert!(request_scope(conn, &grant, Some("a")).is_ok());
    assert!(matches!(
        request_scope(conn, &grant, Some("b")),
        Err(Failure::AccessDenied)
    ));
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
            account: Some("a".to_string()),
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
            routes: watch::channel(BTreeMap::new()).0,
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

fn write_worker() -> WorkerState {
    let manager = manager();
    let scope = enable(manager.writer(), "a");
    WorkerState {
        db: Arc::new(Mutex::new(manager)),
        scope,
        writes: Arc::new(Mutex::new(Writes::default())),
        replies_enabled: Arc::new(RwLock::new(true)),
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
        account: Some("a".to_string()),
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
        account: Some("a".to_string()),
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
fn clients_can_write_independently_and_cannot_apply_another_clients_preview() {
    let client = Uuid::new_v4();
    let writer = write_worker();
    assert!(writer.dispatch(subscriptions(None, 1)).is_ok());
    let request_id = Uuid::new_v4();
    let preview = writer
        .dispatch(create_label("New", request_id, None, client))
        .expect("the paired client is eligible to preview a label");
    assert_eq!(preview["status"], "preview");
    let other = Uuid::new_v4();
    assert!(writer
        .dispatch(create_label("Different", request_id, None, other))
        .is_ok());
    assert_eq!(
        writer.dispatch(create_label(
            "New",
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            other
        )),
        Err(Failure::PreviewRequired)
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
fn toggling_standalone_read_preserves_the_existing_inbox_write_preview() {
    let original = write_worker();
    let client = Uuid::new_v4();
    let name = "Survives standalone toggle";
    let preview = original
        .dispatch(create_label(name, Uuid::new_v4(), None, client))
        .unwrap();
    let mut old_routes = BTreeMap::from([("a".into(), original.clone())]);

    for enabled in [true, false] {
        let scopes = {
            let db = original.db.lock().unwrap();
            set_read_grant(db.writer(), "a", enabled).unwrap();
            eligible_scopes(db.reader()).unwrap()
        };
        old_routes = refresh_routes(
            original.db.clone(),
            original.on_label_change.clone(),
            scopes,
            old_routes,
        )
        .unwrap();
    }
    let current = old_routes.get("a").unwrap();
    let applied = current
        .dispatch(create_label(
            name,
            Uuid::new_v4(),
            Some(preview_token(&preview)),
            client,
        ))
        .unwrap();
    assert_eq!(applied["labels_created"], 1);
}

#[test]
fn fresh_rss_subscription_ids_survive_enabling_and_disabling_inbox() {
    let db = manager();
    let conn = db.writer();
    set_read_grant(conn, "a", true).unwrap();
    let list = || {
        let (scope, _) = route_scope(conn, "a").unwrap();
        let response = read(conn, &scope, subscriptions(None, 50)).unwrap();
        response["subscriptions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|subscription| subscription["id"].clone())
            .collect::<Vec<_>>()
    };
    let standalone_ids = list();
    assert_eq!(standalone_ids.len(), 2);
    join_inbox(conn, "a");
    assert_eq!(list(), standalone_ids);

    let channel = daily::channel(conn, "a").unwrap().unwrap();
    let tx = conn.unchecked_transaction().unwrap();
    inbox::configure(&tx, &channel, false).unwrap();
    tx.commit().unwrap();
    assert_eq!(list(), standalone_ids);
}

#[test]
fn creation_is_atomic_and_namespaced_and_replays_even_after_a_session_is_replaced() {
    let mut writer = write_worker();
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
            "receiver_id": writer.scope.inbox.as_ref().unwrap().receiver,
            "request_id": apply_id,
            "mode": "preview",
            "tags": [{"id": Uuid::new_v4(), "name": "JSON preview"}],
            "assignments": [],
        });
        let recorded = inbox::process(
            &tx,
            &scope,
            &writer.scope.inbox.as_ref().unwrap().receiver,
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
    let writer = write_worker();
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
            "receiver_id": writer.scope.inbox.as_ref().unwrap().receiver,
            "request_id": json_id,
            "mode": "apply",
            "tags": [],
            "assignments": [{"tag_id": label_id, "subscription_id": subscription_id}],
        });
        let result = inbox::process(
            &tx,
            &channel,
            &writer.scope.inbox.as_ref().unwrap().receiver,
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
    let writer = write_worker();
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
        assert_eq!(changed.group, writer.scope.inbox.as_ref().unwrap().group);
        assert_ne!(
            changed.folder.as_deref(),
            Some(writer.scope.inbox.as_ref().unwrap().folder.as_str())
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
        let replacement = inbox_scope(db.reader(), "a").unwrap().0;
        assert_ne!(
            replacement.receiver,
            writer.scope.inbox.as_ref().unwrap().receiver
        );
    }
    assert_eq!(read(), Err(Failure::AccessDenied));
}

#[test]
fn receipt_failure_rolls_back_the_mcp_mutation_and_sync_event() {
    let writer = write_worker();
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
