use std::collections::BTreeSet;

use rmcp::schemars;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{metadata::safe_text, protocol::Failure};
use crate::domain::feed_tag::{is_uuid, transfer::is_digest, validate_name};
use crate::domain::folder::normalize_folder_name;
use crate::domain::mute_keyword::MuteKeywordScope;

mod unsubscribe;
pub(super) use unsubscribe::Unsubscribe;

pub(super) const MAX_ASSIGNMENTS: usize = 32;

#[derive(Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(rename_all = "snake_case")]
pub(super) enum Mode {
    #[default]
    Preview,
    Apply,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct Control {
    /// New UUID. Preview and apply use distinct IDs; retry an uncertain apply with its original ID.
    #[schemars(with = "String")]
    pub(super) request_id: Uuid,
    #[serde(default)]
    pub(super) mode: Mode,
    /// Required for apply: the confirmation ID returned by the successful preview.
    #[schemars(with = "Option<String>")]
    pub(super) preview_id: Option<Uuid>,
}

impl Control {
    pub(super) fn validate(&self) -> Result<(), Failure> {
        if self.request_id.is_nil() {
            return Err(Failure::InvalidInput);
        }
        match (self.mode, self.preview_id) {
            (Mode::Preview, None) => Ok(()),
            (Mode::Apply, Some(id)) if !id.is_nil() && id != self.request_id => Ok(()),
            (Mode::Apply, None) => Err(Failure::PreviewRequired),
            _ => Err(Failure::InvalidInput),
        }
    }
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct Create {
    pub(super) name: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct DeleteFolder {
    pub(super) folder_id: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct RenameFolder {
    pub(super) folder_id: String,
    pub(super) name: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct DeleteLabel {
    pub(super) label_id: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct RenameLabel {
    pub(super) label_id: String,
    pub(super) name: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct RenameSubscription {
    pub(super) subscription_id: String,
    pub(super) name: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct Assign {
    pub(super) label_id: String,
    #[schemars(length(min = 1, max = 32))]
    pub(super) subscription_ids: Vec<String>,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct SetLabels {
    pub(super) subscription_id: String,
    #[schemars(length(max = 32))]
    pub(super) label_ids: Vec<String>,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct MoveToFolder {
    pub(super) subscription_id: String,
    pub(super) folder_id: String,
    pub(super) change: Control,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(rename_all = "snake_case")]
pub(super) enum MuteScope {
    Title,
    Body,
    TitleAndBody,
}

impl MuteScope {
    pub(super) fn into_domain(self) -> MuteKeywordScope {
        match self {
            Self::Title => MuteKeywordScope::Title,
            Self::Body => MuteKeywordScope::Body,
            Self::TitleAndBody => MuteKeywordScope::TitleAndBody,
        }
    }

    pub(super) fn as_str(self) -> &'static str {
        match self {
            Self::Title => "title",
            Self::Body => "body",
            Self::TitleAndBody => "title_and_body",
        }
    }
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct CreateMuteKeyword {
    pub(super) keyword: String,
    pub(super) scope: MuteScope,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct UpdateMuteKeyword {
    pub(super) mute_keyword_id: String,
    pub(super) scope: MuteScope,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct DeleteMuteKeyword {
    pub(super) mute_keyword_id: String,
    pub(super) change: Control,
}

#[derive(Deserialize, Serialize, schemars::JsonSchema)]
#[schemars(crate = "rmcp::schemars")]
#[serde(deny_unknown_fields)]
pub(super) struct MoveSubscriptionsToFolder {
    #[schemars(length(min = 1, max = 32))]
    pub(super) subscription_ids: Vec<String>,
    pub(super) folder_id: String,
    pub(super) change: Control,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Mutation {
    Create {
        name: String,
    },
    CreateFolder {
        name: String,
    },
    DeleteFolder {
        folder_id: String,
    },
    RenameFolder {
        folder_id: String,
        name: String,
    },
    DeleteLabel {
        label_id: String,
    },
    RenameLabel {
        label_id: String,
        name: String,
    },
    RenameSubscription {
        subscription_id: String,
        name: String,
    },
    Unsubscribe {
        subscription_id: String,
    },
    Assign {
        label_id: String,
        subscription_ids: BTreeSet<String>,
    },
    Remove {
        label_id: String,
        subscription_ids: BTreeSet<String>,
    },
    SetLabels {
        subscription_id: String,
        label_ids: BTreeSet<String>,
    },
    MoveToFolder {
        subscription_id: String,
        folder_id: String,
    },
    MoveSubscriptionsToFolder {
        subscription_ids: BTreeSet<String>,
        folder_id: String,
    },
    CreateMuteKeyword {
        keyword: String,
        scope: MuteScope,
    },
    UpdateMuteKeyword {
        mute_keyword_id: String,
        scope: MuteScope,
    },
    DeleteMuteKeyword {
        mute_keyword_id: String,
    },
}

impl DeleteFolder {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.folder_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::DeleteFolder {
            folder_id: self.folder_id.clone(),
        })
    }
}

fn folder_name(raw: &str) -> Result<String, Failure> {
    let name = normalize_folder_name(raw).map_err(|_| Failure::InvalidInput)?;
    if name.contains('/') || safe_text(name.clone()) != name {
        return Err(Failure::InvalidInput);
    }
    Ok(name)
}

impl RenameFolder {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.folder_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::RenameFolder {
            folder_id: self.folder_id.clone(),
            name: folder_name(&self.name)?,
        })
    }
}

impl DeleteLabel {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_uuid(&self.label_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::DeleteLabel {
            label_id: self.label_id.clone(),
        })
    }
}

fn display_name(raw: &str) -> Result<String, Failure> {
    let name = validate_name(raw).map_err(|_| Failure::InvalidInput)?;
    if safe_text(name.to_owned()) != name {
        return Err(Failure::InvalidInput);
    }
    Ok(name.to_owned())
}

impl RenameLabel {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_uuid(&self.label_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::RenameLabel {
            label_id: self.label_id.clone(),
            name: display_name(&self.name)?,
        })
    }
}

impl RenameSubscription {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.subscription_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::RenameSubscription {
            subscription_id: self.subscription_id.clone(),
            name: display_name(&self.name)?,
        })
    }
}

impl Create {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        Ok(Mutation::Create {
            name: display_name(&self.name)?,
        })
    }

    pub(super) fn validated_folder(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        Ok(Mutation::CreateFolder {
            name: folder_name(&self.name)?,
        })
    }
}

impl Assign {
    pub(super) fn validated(&self, remove: bool) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_uuid(&self.label_id)
            || self.subscription_ids.is_empty()
            || self.subscription_ids.len() > MAX_ASSIGNMENTS
            || !self.subscription_ids.iter().all(|id| is_digest(id))
        {
            return Err(Failure::InvalidInput);
        }
        let subscription_ids: BTreeSet<_> = self.subscription_ids.iter().cloned().collect();
        if subscription_ids.len() != self.subscription_ids.len() {
            return Err(Failure::InvalidInput);
        }
        let label_id = self.label_id.clone();
        Ok(if remove {
            Mutation::Remove {
                label_id,
                subscription_ids,
            }
        } else {
            Mutation::Assign {
                label_id,
                subscription_ids,
            }
        })
    }
}

impl SetLabels {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.subscription_id)
            || self.label_ids.len() > MAX_ASSIGNMENTS
            || !self.label_ids.iter().all(|id| is_uuid(id))
        {
            return Err(Failure::InvalidInput);
        }
        let label_ids: BTreeSet<_> = self.label_ids.iter().cloned().collect();
        if label_ids.len() != self.label_ids.len() {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::SetLabels {
            subscription_id: self.subscription_id.clone(),
            label_ids,
        })
    }
}

impl MoveToFolder {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.subscription_id) || !is_digest(&self.folder_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::MoveToFolder {
            subscription_id: self.subscription_id.clone(),
            folder_id: self.folder_id.clone(),
        })
    }
}

impl CreateMuteKeyword {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        let keyword = self.keyword.trim();
        if !(3..=100).contains(&keyword.chars().count()) || safe_text(keyword.to_owned()) != keyword
        {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::CreateMuteKeyword {
            keyword: keyword.to_owned(),
            scope: self.scope,
        })
    }
}

impl UpdateMuteKeyword {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_uuid(&self.mute_keyword_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::UpdateMuteKeyword {
            mute_keyword_id: self.mute_keyword_id.clone(),
            scope: self.scope,
        })
    }
}

impl DeleteMuteKeyword {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_uuid(&self.mute_keyword_id) {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::DeleteMuteKeyword {
            mute_keyword_id: self.mute_keyword_id.clone(),
        })
    }
}

impl MoveSubscriptionsToFolder {
    pub(super) fn validated(&self) -> Result<Mutation, Failure> {
        self.change.validate()?;
        if !is_digest(&self.folder_id)
            || self.subscription_ids.is_empty()
            || self.subscription_ids.len() > MAX_ASSIGNMENTS
            || !self.subscription_ids.iter().all(|id| is_digest(id))
        {
            return Err(Failure::InvalidInput);
        }
        let subscription_ids: BTreeSet<_> = self.subscription_ids.iter().cloned().collect();
        if subscription_ids.len() != self.subscription_ids.len() {
            return Err(Failure::InvalidInput);
        }
        Ok(Mutation::MoveSubscriptionsToFolder {
            subscription_ids,
            folder_id: self.folder_id.clone(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_credentials_in_label_names_and_checks_distinct_apply_ids() {
        let request_id = Uuid::new_v4();
        let create = |name: &str, mode, preview_id| Create {
            name: name.to_owned(),
            change: Control {
                request_id,
                mode,
                preview_id,
            },
        };
        for unsafe_name in [
            "https://name:fixture@example.test/",
            "ｈｔｔｐｓ：／／example.test",
            "hidden\u{200B} format",
        ] {
            assert!(matches!(
                create(unsafe_name, Mode::Preview, None).validated(),
                Err(Failure::InvalidInput)
            ));
        }
        assert!(matches!(
            create("Comics", Mode::Apply, None).validated(),
            Err(Failure::PreviewRequired)
        ));
        assert!(matches!(
            create("Comics", Mode::Apply, Some(request_id)).validated(),
            Err(Failure::InvalidInput)
        ));
        assert!(
            matches!(create("  コミック  ", Mode::Preview, None).validated(), Ok(Mutation::Create { name }) if name == "コミック")
        );
    }

    #[test]
    fn validates_folder_names_preview_ids_and_32_subscription_bulk_move_bounds() {
        let request_id = Uuid::new_v4();
        let create_folder = |name: &str, mode, preview_id| Create {
            name: name.to_owned(),
            change: Control {
                request_id,
                mode,
                preview_id,
            },
        };
        for unsafe_or_invalid in [
            "",
            "   ",
            "Tech/Gadget",
            "https://name:fixture@example.test/",
            "ｈｔｔｐｓ：／／example.test",
            "hidden\u{200B} format",
            &"a".repeat(101),
        ] {
            assert!(matches!(
                create_folder(unsafe_or_invalid, Mode::Preview, None).validated_folder(),
                Err(Failure::InvalidInput)
            ));
        }
        assert!(matches!(
            create_folder("Gadget", Mode::Apply, None).validated_folder(),
            Err(Failure::PreviewRequired)
        ));
        assert!(matches!(
            create_folder("Gadget", Mode::Apply, Some(request_id)).validated_folder(),
            Err(Failure::InvalidInput)
        ));
        assert!(matches!(
            create_folder("  ガジェット  ", Mode::Preview, None).validated_folder(),
            Ok(Mutation::CreateFolder { name }) if name == "ガジェット"
        ));

        let digest = |index: usize| format!("{index:064x}");
        let bulk_move = |ids: Vec<String>, mode, preview_id| MoveSubscriptionsToFolder {
            subscription_ids: ids,
            folder_id: "f".repeat(64),
            change: Control {
                request_id,
                mode,
                preview_id,
            },
        };
        assert!(matches!(
            bulk_move(vec![digest(1)], Mode::Apply, None).validated(),
            Err(Failure::PreviewRequired)
        ));
        assert!(matches!(
            bulk_move(Vec::new(), Mode::Preview, None).validated(),
            Err(Failure::InvalidInput)
        ));
        assert!(matches!(
            bulk_move(vec![digest(1), digest(1)], Mode::Preview, None).validated(),
            Err(Failure::InvalidInput)
        ));
        assert!(bulk_move((0..1).map(digest).collect(), Mode::Preview, None)
            .validated()
            .is_ok());
        assert!(
            bulk_move((0..32).map(digest).collect(), Mode::Preview, None)
                .validated()
                .is_ok()
        );
        assert!(matches!(
            bulk_move((0..33).map(digest).collect(), Mode::Preview, None).validated(),
            Err(Failure::InvalidInput)
        ));
    }

    #[test]
    fn validates_mute_keyword_length_safety_and_preview_ids() {
        let request_id = Uuid::new_v4();
        let create = |keyword: &str, scope, mode, preview_id| CreateMuteKeyword {
            keyword: keyword.to_owned(),
            scope,
            change: Control {
                request_id,
                mode,
                preview_id,
            },
        };
        for invalid in [
            "",
            "  ",
            "ab",
            &"a".repeat(101),
            "https://name:fixture@example.test/",
            "hidden\u{200B} format",
        ] {
            assert!(matches!(
                create(invalid, MuteScope::Title, Mode::Preview, None).validated(),
                Err(Failure::InvalidInput)
            ));
        }
        assert!(matches!(
            create("giveaway", MuteScope::Title, Mode::Apply, None).validated(),
            Err(Failure::PreviewRequired)
        ));
        assert!(matches!(
            create("giveaway", MuteScope::Title, Mode::Apply, Some(request_id)).validated(),
            Err(Failure::InvalidInput)
        ));
        assert!(matches!(
            create("  giveaway  ", MuteScope::TitleAndBody, Mode::Preview, None).validated(),
            Ok(Mutation::CreateMuteKeyword { keyword, scope })
                if keyword == "giveaway" && scope == MuteScope::TitleAndBody
        ));
        assert_eq!(
            MuteScope::TitleAndBody.into_domain(),
            MuteKeywordScope::TitleAndBody
        );
    }

    #[test]
    fn validates_mute_keyword_update_and_delete_ids_and_preview_rules() {
        let request_id = Uuid::new_v4();
        let id = Uuid::new_v4().to_string();
        let update = |mute_keyword_id: &str, mode, preview_id| UpdateMuteKeyword {
            mute_keyword_id: mute_keyword_id.to_owned(),
            scope: MuteScope::Body,
            change: Control {
                request_id,
                mode,
                preview_id,
            },
        };
        let delete = |mute_keyword_id: &str, mode, preview_id| DeleteMuteKeyword {
            mute_keyword_id: mute_keyword_id.to_owned(),
            change: Control {
                request_id,
                mode,
                preview_id,
            },
        };
        for invalid_id in ["", "not-a-uuid"] {
            assert!(matches!(
                update(invalid_id, Mode::Preview, None).validated(),
                Err(Failure::InvalidInput)
            ));
            assert!(matches!(
                delete(invalid_id, Mode::Preview, None).validated(),
                Err(Failure::InvalidInput)
            ));
        }
        assert!(matches!(
            update(&id, Mode::Apply, None).validated(),
            Err(Failure::PreviewRequired)
        ));
        assert!(matches!(
            delete(&id, Mode::Apply, None).validated(),
            Err(Failure::PreviewRequired)
        ));
        assert!(matches!(
            delete(&id, Mode::Apply, Some(request_id)).validated(),
            Err(Failure::InvalidInput)
        ));
        assert!(matches!(
            update(&id, Mode::Preview, None).validated(),
            Ok(Mutation::UpdateMuteKeyword { mute_keyword_id, scope })
                if mute_keyword_id == id && scope == MuteScope::Body
        ));
        assert!(matches!(
            delete(&id, Mode::Preview, None).validated(),
            Ok(Mutation::DeleteMuteKeyword { mute_keyword_id }) if mute_keyword_id == id
        ));
    }
}
