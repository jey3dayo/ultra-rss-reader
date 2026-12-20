use std::sync::atomic::{AtomicUsize, Ordering};

use crate::local_mcp::write::RenameLabel;

use super::*;

#[test]
fn rename_label_keeps_assignments_rejects_duplicates_and_replays() {
    let (_, mut worker) = organization_worker("a", false);
    let notifications = Arc::new(AtomicUsize::new(0));
    let observed = notifications.clone();
    worker.on_label_change = Arc::new(move |_| {
        observed.fetch_add(1, Ordering::Relaxed);
    });
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let rename = |label_id: &str, name: &str, change| {
        Operation::RenameLabel(RenameLabel {
            label_id: label_id.to_owned(),
            name: name.to_owned(),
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

    let preview = call(rename(&comics, "Manga", mcp_control(Uuid::new_v4(), None))).unwrap();
    assert_eq!(preview["status"], "preview");
    assert_eq!(preview["label_name"], "Comics");
    assert_eq!(preview["new_name"], "Manga");
    assert_eq!(preview["assignments"], 2);
    assert_eq!(preview["labels_to_rename"], 1);
    assert_eq!(notifications.load(Ordering::Relaxed), 0);

    let apply_id = Uuid::new_v4();
    let token = preview_token(&preview);
    let applied = call(rename(&comics, "Manga", mcp_control(apply_id, Some(token)))).unwrap();
    assert_eq!(applied["status"], "applied_to_this_device");
    assert_eq!(applied["labels_renamed"], 1);
    assert_eq!(applied["assignments_kept"], 2);
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    let after = call(Operation::ListLabels).unwrap();
    assert!(after["labels"]
        .as_array()
        .unwrap()
        .iter()
        .any(|label| label["id"] == comics.as_str() && label["name"] == "Manga"));
    {
        let guard = worker.db.lock().unwrap();
        let tags = SqliteFeedTagRepository::new(guard.reader(), "a")
            .unwrap()
            .list()
            .unwrap();
        let renamed = tags.iter().find(|tag| tag.id == comics).unwrap();
        assert_eq!(renamed.feed_ids.len(), 2);
    }

    assert_eq!(
        call(rename(&comics, "Manga", mcp_control(apply_id, Some(token)))),
        Ok(applied)
    );
    assert_eq!(notifications.load(Ordering::Relaxed), 1);
    assert_eq!(
        call(rename(&comics, "Other", mcp_control(apply_id, Some(token)))),
        Err(Failure::RequestIdConflict)
    );
}

#[test]
fn rename_label_refuses_taken_names_unknown_ids_and_stale_previews() {
    let (_, worker) = organization_worker("a", false);
    let client = Uuid::new_v4();
    let call = |operation| worker.dispatch(organization_request("a", client, operation));
    let rename = |label_id: &str, name: &str, change| {
        Operation::RenameLabel(RenameLabel {
            label_id: label_id.to_owned(),
            name: name.to_owned(),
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
    let other = {
        let guard = worker.db.lock().unwrap();
        SqliteFeedTagRepository::new(guard.writer(), "a")
            .unwrap()
            .create("News")
            .unwrap()
            .id
    };

    for taken in ["News", "news", "Comics"] {
        assert_eq!(
            call(rename(&comics, taken, mcp_control(Uuid::new_v4(), None))),
            Err(Failure::InvalidInput)
        );
    }
    assert_eq!(
        call(rename(
            &Uuid::new_v4().to_string(),
            "Fresh",
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(rename(
            &comics,
            "https://name:fixture@example.test/",
            mcp_control(Uuid::new_v4(), None)
        )),
        Err(Failure::InvalidInput)
    );
    assert_eq!(
        call(rename(
            &comics,
            "Fresh",
            Control {
                request_id: Uuid::new_v4(),
                mode: Mode::Apply,
                preview_id: None,
            }
        )),
        Err(Failure::PreviewRequired)
    );

    let preview = call(rename(&comics, "Fresh", mcp_control(Uuid::new_v4(), None))).unwrap();
    {
        let guard = worker.db.lock().unwrap();
        SqliteFeedTagRepository::new(guard.writer(), "a")
            .unwrap()
            .rename(&other, "Fresh")
            .unwrap();
    }
    assert_eq!(
        call(rename(
            &comics,
            "Fresh",
            mcp_control(Uuid::new_v4(), Some(preview_token(&preview)))
        )),
        Err(Failure::PreviewChanged)
    );
}
