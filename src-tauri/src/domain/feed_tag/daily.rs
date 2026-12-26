use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use super::transfer::is_digest;
use super::{is_uuid, validate_name};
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

impl Operation {
    pub(crate) fn validate(&self, group: &str) -> DomainResult<()> {
        if self.version != 1
            || self.group != group
            || !is_digest(group)
            || !is_uuid(&self.device)
            || !(1..=99_999_999).contains(&self.sequence)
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

    pub(crate) fn replay(ordered: impl IntoIterator<Item = (i64, Change)>) -> Self {
        let mut replay = Replay::default();
        for (clock, change) in ordered {
            replay.apply(clock, change);
        }
        replay.finish()
    }
}

#[derive(Default)]
struct Replay {
    projection: Projection,
    assignments: BTreeMap<String, BTreeMap<String, bool>>,
    merged_at: BTreeMap<String, i64>,
}

impl Replay {
    fn apply(&mut self, clock: i64, change: Change) {
        match change {
            Change::Name { tag, name } => self.apply_name(tag, name),
            Change::Delete { tag } => self.apply_delete(tag),
            Change::Link {
                tag,
                remote,
                assigned,
            } => self.apply_link(clock, tag, remote, assigned),
            Change::Merge { keep, other } => self.apply_merge(clock, keep, other),
        }
    }

    fn apply_name(&mut self, tag: String, name: String) {
        let tag = self.projection.resolve(tag);
        if !self.projection.removed.contains(&tag) {
            self.projection.names.insert(tag, name);
        }
    }

    fn apply_delete(&mut self, tag: String) {
        if self.projection.aliases.contains_key(&tag) {
            return;
        }
        self.projection.names.remove(&tag);
        self.projection.removed.insert(tag);
    }

    fn apply_link(&mut self, clock: i64, tag: String, remote: String, assigned: bool) {
        if !assigned && self.merged_at.get(&tag).is_some_and(|at| clock <= *at) {
            return;
        }
        self.assignments
            .entry(self.projection.resolve(tag))
            .or_default()
            .insert(remote, assigned);
    }

    fn apply_merge(&mut self, clock: i64, keep: String, other: String) {
        let keep = self.projection.resolve(keep);
        let other = self.projection.resolve(other);
        if keep == other
            || self.projection.removed.contains(&keep)
            || self.projection.removed.contains(&other)
        {
            return;
        }
        self.move_name(&keep, &other);
        self.merge_links(&keep, &other);
        self.redirect_aliases(clock, &keep, &other);
        self.merged_at.insert(other.clone(), clock);
        self.projection.aliases.insert(other, keep);
    }

    fn move_name(&mut self, keep: &str, other: &str) {
        if let Some(name) = self.projection.names.remove(other) {
            self.projection.names.entry(keep.to_owned()).or_insert(name);
        }
    }

    fn merge_links(&mut self, keep: &str, other: &str) {
        let Some(other_links) = self.assignments.remove(other) else {
            return;
        };
        let kept = self.assignments.entry(keep.to_owned()).or_default();
        for (remote, assigned) in other_links {
            kept.entry(remote)
                .and_modify(|current| *current |= assigned)
                .or_insert(assigned);
        }
    }

    fn redirect_aliases(&mut self, clock: i64, keep: &str, other: &str) {
        for (source, target) in &mut self.projection.aliases {
            if target == other {
                *target = keep.to_owned();
                self.merged_at.insert(source.clone(), clock);
            }
        }
    }

    fn finish(self) -> Projection {
        let mut projection = self.projection;
        for (tag, links) in self.assignments {
            if projection.names.contains_key(&tag) {
                projection.links.extend(
                    links
                        .into_iter()
                        .map(|(remote, assigned)| ((tag.clone(), remote), assigned)),
                );
            }
        }
        projection
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn name(tag: &str, name: &str) -> Change {
        Change::Name {
            tag: tag.to_owned(),
            name: name.to_owned(),
        }
    }

    fn link(tag: &str, remote: &str, assigned: bool) -> Change {
        Change::Link {
            tag: tag.to_owned(),
            remote: remote.to_owned(),
            assigned,
        }
    }

    fn merge(keep: &str, other: &str) -> Change {
        Change::Merge {
            keep: keep.to_owned(),
            other: other.to_owned(),
        }
    }

    #[test]
    fn stale_unassignment_after_merge_is_ignored_while_newer_clock_applies() {
        let projection = Projection::replay([
            (1, name("a", "A")),
            (2, merge("a", "b")),
            (2, link("b", "r1", false)),
            (2, link("b", "r2", true)),
            (3, link("b", "r1", false)),
        ]);

        assert_eq!(
            projection.links.get(&("a".into(), "r1".into())),
            Some(&false)
        );
        assert_eq!(
            projection.links.get(&("a".into(), "r2".into())),
            Some(&true)
        );
    }

    #[test]
    fn delete_of_merged_alias_is_ignored() {
        let projection = Projection::replay([
            (1, name("a", "A")),
            (2, merge("a", "b")),
            (3, Change::Delete { tag: "b".into() }),
        ]);

        assert_eq!(projection.names.get("a").map(String::as_str), Some("A"));
        assert!(projection.removed.is_empty());
        assert_eq!(projection.aliases.get("b").map(String::as_str), Some("a"));
    }

    #[test]
    fn merge_redirects_existing_aliases_and_unions_links() {
        let projection = Projection::replay([
            (1, name("c", "C")),
            (2, merge("b", "c")),
            (3, name("a", "A")),
            (4, link("c", "r1", true)),
            (5, link("a", "r1", false)),
            (5, link("b", "r1", true)),
            (6, merge("a", "b")),
            (6, link("c", "r3", false)),
            (7, link("c", "r2", false)),
        ]);

        assert_eq!(projection.names.get("a").map(String::as_str), Some("A"));
        assert_eq!(projection.aliases.get("b").map(String::as_str), Some("a"));
        assert_eq!(projection.aliases.get("c").map(String::as_str), Some("a"));
        assert_eq!(
            projection.links.get(&("a".into(), "r1".into())),
            Some(&true)
        );
        assert_eq!(
            projection.links.get(&("a".into(), "r2".into())),
            Some(&false)
        );
        assert!(!projection.links.contains_key(&("a".into(), "r3".into())));
    }

    #[test]
    fn links_for_tags_without_names_are_dropped() {
        let projection = Projection::replay([(1, link("x", "r1", true))]);

        assert!(projection.links.is_empty());
    }
}
