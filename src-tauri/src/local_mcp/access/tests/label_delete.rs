use std::sync::atomic::{AtomicUsize, Ordering};

use crate::local_mcp::write::DeleteLabel;

use super::*;

#[test]
fn delete_label_previews_assignment_count_keeps_subscriptions_and_replays() {
    let (_, mut worker) = organization_worker("a", false);
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_label_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let delete = |label_id: &str, change| {
        Operation::DeleteLabel(DeleteLabel {
            label_id: label_id.to_owned(),
            change,
        })
    };
    let labels = call(Operation::ListLabels).unwrap();
    let comics = labels["labels"]
        .as_array()
        .unwrap()
        .iter()
        .find(|label| label["name"] == "Comics")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    {
        let guard = worker.db.lock().unwrap();
        SqliteFeedTagRepository::new(guard.writer(), "a")
            .unwrap()
            .change_links(
                crate::domain::feed_tag::FeedTagChange::Add,
                std::slice::from_ref(&comics),
                &["a-1".to_owned(), "a-2".to_owned()],
            )
            .unwrap();
    }

    assert_eq!(
        call(delete(
            &comics,
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            }
        )),
        Err(Failure::PreviewRequired)
    );
    let preview = call(delete(&comics, mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["label_name"], "Comics");
    assert_eq!(preview["labels_to_delete"], 1);
    assert_eq!(preview["assignments_to_remove"], 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(delete(&comics, mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["labels_deleted"], 1);
    assert_eq!(applied["assignments_removed"], 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert!(!call(Operation::ListLabels).unwrap()["labels"]
        .as_array()
        .unwrap()
        .iter()
        .any(|label| label["id"] == comics.as_str()));
    let subscriptions = call(Operation::ListSubscriptions).unwrap();
    let remaining = subscriptions["subscriptions"].as_array().unwrap();
    assert_eq!(remaining.len(), 2);
    assert!(remaining
        .iter()
        .all(|item| item["label_ids"].as_array().unwrap().is_empty()));

    assert_eq!(
        call(delete(&comics, mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(delete(
            &Uuid::new_v4().to_string(),
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(delete(&comics, mcp_control(Uuid::new_v4(), None))),
        Err(Failure::InvalidInput)
    );
}

#[test]
fn delete_label_rejects_apply_when_assignments_changed_after_preview() {
    let (_, worker) = organization_worker("a", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let delete = |label_id: &str, change| {
        Operation::DeleteLabel(DeleteLabel {
            label_id: label_id.to_owned(),
            change,
        })
    };
    let labels = call(Operation::ListLabels).unwrap();
    let comics = labels["labels"].as_array().unwrap()[0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let preview = call(delete(&comics, mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["assignments_to_remove"], 0);
    {
        let guard = worker.db.lock().unwrap();
        SqliteFeedTagRepository::new(guard.writer(), "a")
            .unwrap()
            .change_links(
                crate::domain::feed_tag::FeedTagChange::Add,
                std::slice::from_ref(&comics),
                &["a-1".to_owned()],
            )
            .unwrap();
    }
    assert_eq!(
        call(delete(
            &comics,
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
}
