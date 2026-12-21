use super::*;
use crate::infra::db::{
    connection::DbManager,
    test_fixtures::{AccountFixture, FeedFixture},
};
use crate::infra::provider::{
    greader::GReaderProvider,
    traits::{Credentials, FeedProvider},
};
use crate::service::sync::freshrss::GReaderSession;

fn fixture(server: Option<&str>) -> DbManager {
    let db = DbManager::new_in_memory().unwrap();
    let conn = db.writer();
    AccountFixture::local("a").insert(conn);
    AccountFixture::local("b").insert(conn);
    let mut feed = FeedFixture::new(&AccountId("a".into()), "private-key");
    if let Some(url) = server {
        conn.execute(
            "UPDATE accounts SET kind='FreshRss',server_url=?1,username='test' WHERE id='a'",
            [url],
        )
        .unwrap();
        feed = feed.remote_id("feed/7");
    }
    feed.insert(conn);
    conn.execute_batch(
        "INSERT INTO folders(id,account_id,name,sort_order) VALUES
        ('old-key','a','Old',0), ('new-key','a','New',1), ('foreign','b','Other',0);
        UPDATE feeds SET folder_id='old-key' WHERE id='private-key';",
    )
    .unwrap();
    if server.is_some() {
        conn.execute_batch("UPDATE folders SET remote_id='user/-/label/' || name WHERE account_id='a';
            INSERT INTO folders(id,account_id,name,sort_order) VALUES ('private','a','Unsynced',2);").unwrap();
    }
    db
}

fn preview(conn: &Connection) -> MovePlan {
    let feed = local_subscription_ids(conn, "a").unwrap();
    let target = list(conn, "a")
        .unwrap()
        .into_iter()
        .find(|f| f.name == "New")
        .expect("empty folder should be listed");
    plan(conn, "a", &feed["private-key"], &target.id).expect("same account move should preview")
}

fn current(conn: &Connection) -> String {
    conn.query_row(
        "SELECT folder_id FROM feeds WHERE id='private-key'",
        [],
        |row| row.get(0),
    )
    .unwrap()
}

#[test]
fn rename_recovery_rejects_settled_other_folder_while_original_remains() {
    let db = fixture(Some("https://example.test"));
    let conn = db.writer();
    let old = list(conn, "a")
        .unwrap()
        .into_iter()
        .find(|folder| folder.name == "Old")
        .unwrap();
    let plan = plan_rename(conn, "a", &old.id, "Fresh").expect("rename should preview");
    let recovery = plan.recovery();
    conn.execute(
        "UPDATE folders SET name='Fresh', remote_id='user/-/label/Fresh' WHERE id='new-key'",
        [],
    )
    .unwrap();
    assert!(matches!(
        resume_rename(conn, "a", &old.id, "Fresh", &recovery),
        Err(Failure::PreviewChanged)
    ));
    assert_eq!(
        list(conn, "a")
            .unwrap()
            .into_iter()
            .find(|folder| folder.id == old.id)
            .unwrap()
            .raw_name,
        "Old"
    );
}

#[test]
fn rename_recovery_accepts_membership_changes_while_original_remains() {
    let db = fixture(Some("https://example.test"));
    let conn = db.writer();
    let old = list(conn, "a")
        .unwrap()
        .into_iter()
        .find(|folder| folder.name == "Old")
        .unwrap();
    let plan = plan_rename(conn, "a", &old.id, "Fresh").expect("rename should preview");
    let recovery = plan.recovery();
    conn.execute("UPDATE feeds SET folder_id=NULL WHERE id='private-key'", [])
        .unwrap();
    let resumed = resume_rename(conn, "a", &old.id, "Fresh", &recovery)
        .expect("recovery should ignore changed membership");
    assert!(resumed.changed());
    assert_eq!(resumed.id, old.id);
}

#[test]
fn local_move_uses_only_the_previewed_account_and_folder() {
    let db = fixture(None);
    let conn = db.writer();
    let change = preview(conn);
    let json = serde_json::json!(change);
    assert_eq!(json["current_folder"]["name"], "Old");
    assert_eq!(json["destination_folder"]["name"], "New");
    assert!(!json.to_string().contains("-key"));
    assert!(!json.to_string().contains("https://"));
    assert_eq!(current(conn), "old-key");
    let foreign = list(conn, "b").unwrap().remove(0);
    assert!(matches!(
        plan(conn, "a", &change.subscription_id, &foreign.id),
        Err(Failure::InvalidInput)
    ));
    assert!(matches!(
        plan(conn, "b", &change.subscription_id, &foreign.id),
        Err(Failure::InvalidInput)
    ));
    assert!(!change.requires_remote());
    let tx = conn.unchecked_transaction().unwrap();
    apply(&tx, &change).expect("previewed move should succeed");
    tx.commit().unwrap();
    assert_eq!(current(conn), "new-key");
    assert!(!preview(conn).changed());
}

#[test]
fn renamed_destination_invalidates_preview_even_with_the_same_id() {
    let db = fixture(None);
    let conn = db.writer();
    let change = preview(conn);
    conn.execute(
        "UPDATE folders SET name='https://secret.test/path' WHERE id='new-key'",
        [],
    )
    .unwrap();
    assert!(list(conn, "a")
        .unwrap()
        .iter()
        .any(|folder| folder.name.is_empty()));
    let tx = conn.unchecked_transaction().unwrap();
    assert_eq!(apply(&tx, &change), Err(Failure::PreviewChanged));
    assert_eq!(current(&tx), "old-key");
}

async fn setup(
    server: &mut mockito::Server,
    categories: &[&str],
    include_destination: bool,
) -> GReaderSession {
    let labels = |names: &[&str]| {
        names
            .iter()
            .map(|name| serde_json::json!({"id": format!("user/-/label/{name}")}))
            .collect::<Vec<_>>()
    };
    server.mock("GET", "/api/greader.php/reader/api/0/subscription/list?output=json")
        .with_body(serde_json::json!({"subscriptions":[{
            "id":"feed/7","title":"Test Feed","url":"https://example.test/feeds/private-key.xml",
            "categories":labels(categories)
        }]}).to_string()).create_async().await;
    let tags = if include_destination {
        labels(&["Old", "New"])
    } else {
        labels(&["Old"])
    };
    server
        .mock("GET", "/api/greader.php/reader/api/0/tag/list?output=json")
        .with_body(serde_json::json!({"tags":tags}).to_string())
        .create_async()
        .await;
    server
        .mock("POST", "/api/greader.php/accounts/ClientLogin")
        .with_body("Auth=tok\n")
        .create_async()
        .await;
    let mut provider = GReaderProvider::for_freshrss(&server.url());
    provider
        .authenticate(&Credentials {
            password: Some("test".into()),
            token: Some("test".into()),
        })
        .await
        .expect("mock session should authenticate");
    GReaderSession::from_provider_for_tests(provider)
}

#[tokio::test]
async fn preflight_rejects_unpublished_folders_and_changed_membership() {
    for (categories, target_exists, pending) in [
        (vec!["Old"], false, false),
        (vec!["New"], true, false),
        (vec!["Other"], true, true),
        (vec!["Old", "Other"], true, false),
        (vec![], true, false),
    ] {
        let mut server = mockito::Server::new_async().await;
        let db = fixture(Some(&server.url()));
        let conn = db.writer();
        assert!(list(conn, "a")
            .unwrap()
            .iter()
            .all(|f| f.name != "Unsynced"));
        let session = setup(&mut server, &categories, target_exists).await;
        assert!(matches!(
            prepare_with_session(std::slice::from_ref(&preview(conn)), pending, session).await,
            Err(Failure::PreviewChanged)
        ));
        assert_eq!(current(conn), "old-key");
    }
}

#[tokio::test]
async fn cached_destination_requires_confirmed_remote_membership_without_editing() {
    for (category, exists) in [("Other", true), ("New", false), ("New", true)] {
        let mut server = mockito::Server::new_async().await;
        let db = fixture(Some(&server.url()));
        let conn = db.writer();
        conn.execute(
            "UPDATE feeds SET folder_id='new-key' WHERE id='private-key'",
            [],
        )
        .unwrap();
        let change = preview(conn);
        assert!(!change.changed() && change.requires_remote());
        let session = setup(&mut server, &[category], exists).await;
        let edit = server
            .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
            .expect(0)
            .create_async()
            .await;
        let action = prepare_with_session(std::slice::from_ref(&change), false, session).await;
        if category == "New" && exists {
            action
                .expect("confirmed destination")
                .send()
                .await
                .expect("no-op must succeed");
        } else {
            assert!(matches!(action, Err(Failure::PreviewChanged)));
        }
        edit.assert_async().await;
    }
}

#[tokio::test]
async fn accepted_move_resumes_after_sync_without_another_edit() {
    let mut server = mockito::Server::new_async().await;
    let db = fixture(Some(&server.url()));
    let conn = db.writer();
    let change = preview(conn);
    let session = setup(&mut server, &["Old"], true).await;
    let edit = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .match_header("Authorization", "GoogleLogin auth=tok")
        .match_body(mockito::Matcher::AllOf(
            [
                "ac=edit",
                "s=feed%2F7",
                "a=user%2F-%2Flabel%2FNew",
                "r=user%2F-%2Flabel%2FOld",
            ]
            .map(|part| mockito::Matcher::Regex(format!("(^|&){part}(&|$)")))
            .to_vec(),
        ))
        .expect(1)
        .create_async()
        .await;
    let action = prepare_with_session(std::slice::from_ref(&change), false, session)
        .await
        .expect("server must confirm source and destination");
    let recovery = change.recovery();
    action.send().await.expect("edit should succeed");
    edit.assert_async().await;
    assert_eq!(current(conn), "old-key");
    server.reset();
    let session = setup(&mut server, &["New"], true).await;
    let edit = server
        .mock("POST", "/api/greader.php/reader/api/0/subscription/edit")
        .expect(0)
        .create_async()
        .await;
    conn.execute(
        "UPDATE feeds SET folder_id='new-key' WHERE id='private-key'",
        [],
    )
    .unwrap();
    let recovered = resume(
        conn,
        "a",
        &change.subscription_id,
        &change.destination_folder.id,
        &recovery,
    )
    .expect("normal sync may refresh the cache first");
    prepare_with_session(std::slice::from_ref(&recovered), true, session)
        .await
        .expect("same request can reconcile")
        .send()
        .await
        .expect("reconciliation should not repost");
    let tx = conn.unchecked_transaction().unwrap();
    apply(&tx, &recovered).unwrap();
    tx.commit().unwrap();
    assert_eq!(current(conn), "new-key");
    edit.assert_async().await;
    conn.execute(
        "UPDATE feeds SET url='https://changed.test/' WHERE id='private-key'",
        [],
    )
    .unwrap();
    assert!(matches!(
        resume(
            conn,
            "a",
            &change.subscription_id,
            &change.destination_folder.id,
            &recovery
        ),
        Err(Failure::PreviewChanged)
    ));
}
