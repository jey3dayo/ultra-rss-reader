use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::transfer::is_digest;
use super::validate_name;
use crate::domain::error::{DomainError, DomainResult};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Operation {
    pub version: u8,
    pub group: String,
    pub device: String,
    pub sequence: i64,
    pub clock: i64,
    pub changes: Vec<Change>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Change {
    Name {
        tag: String,
        name: String,
    },
    Delete {
        tag: String,
    },
    Link {
        tag: String,
        remote: String,
        assigned: bool,
    },
    Merge {
        keep: String,
        other: String,
    },
}

pub(crate) fn is_uuid(value: &str) -> bool {
    Uuid::parse_str(value).is_ok_and(|id| !id.is_nil() && id.to_string() == value)
}

impl Operation {
    pub(crate) fn validate(&self, group: &str) -> DomainResult<()> {
        if self.version != 1
            || self.group != group
            || !is_digest(group)
            || !is_uuid(&self.device)
            || !(1..i64::MAX).contains(&self.sequence)
            || !(0..i64::MAX).contains(&self.clock)
            || self.changes.is_empty()
            || !self
                .changes
                .iter()
                .all(|change| change.valid(self.clock == 0))
        {
            return Err(DomainError::Validation("Invalid feed tag operation".into()));
        }
        Ok(())
    }
}

impl Change {
    fn valid(&self, initial: bool) -> bool {
        match self {
            Self::Name { tag, name } => {
                is_uuid(tag) && validate_name(name).is_ok_and(|valid| valid == name.as_str())
            }
            Self::Delete { tag } => !initial && is_uuid(tag),
            Self::Link {
                tag,
                remote,
                assigned,
            } => (!initial || *assigned) && is_uuid(tag) && is_digest(remote),
            Self::Merge { keep, other } => {
                !initial && keep != other && is_uuid(keep) && is_uuid(other)
            }
        }
    }
}

#[derive(Default)]
pub(crate) struct Projection {
    pub names: BTreeMap<String, String>,
    pub removed: BTreeSet<String>,
    pub aliases: BTreeMap<String, String>,
    pub links: BTreeMap<(String, String), bool>,
}

impl Projection {
    fn resolve(&self, id: String) -> String {
        self.aliases.get(&id).cloned().unwrap_or(id)
    }

    pub(crate) fn replay(ordered: impl IntoIterator<Item = Change>) -> Self {
        let mut state = Self::default();
        let mut assignments = BTreeMap::<String, BTreeMap<String, bool>>::new();
        for change in ordered {
            match change {
                Change::Name { tag, name } => {
                    let tag = state.resolve(tag);
                    if !state.removed.contains(&tag) {
                        state.names.insert(tag, name);
                    }
                }
                Change::Delete { tag } => {
                    if state.aliases.contains_key(&tag) {
                        continue;
                    }
                    state.names.remove(&tag);
                    state.removed.insert(tag);
                }
                Change::Link {
                    tag,
                    remote,
                    assigned,
                } => {
                    assignments
                        .entry(state.resolve(tag))
                        .or_default()
                        .insert(remote, assigned);
                }
                Change::Merge { keep, other } => {
                    let keep = state.resolve(keep);
                    let other = state.resolve(other);
                    if keep == other
                        || state.removed.contains(&keep)
                        || state.removed.contains(&other)
                    {
                        continue;
                    }
                    if let Some(name) = state.names.remove(&other) {
                        state.names.entry(keep.clone()).or_insert(name);
                    }
                    if let Some(other_links) = assignments.remove(&other) {
                        let kept = assignments.entry(keep.clone()).or_default();
                        for (remote, assigned) in other_links {
                            kept.entry(remote)
                                .and_modify(|current| *current |= assigned)
                                .or_insert(assigned);
                        }
                    }
                    for target in state.aliases.values_mut() {
                        if *target == other {
                            target.clone_from(&keep);
                        }
                    }
                    state.aliases.insert(other, keep);
                }
            }
        }
        for (tag, links) in assignments {
            if state.names.contains_key(&tag) {
                state.links.extend(
                    links
                        .into_iter()
                        .map(|(remote, assigned)| ((tag.clone(), remote), assigned)),
                );
            }
        }
        state
    }
}
