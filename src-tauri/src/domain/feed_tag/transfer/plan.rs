use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;
use sha2::{Digest, Sha256};

use super::{Additions, Assignment, FeedReference, TagAssignment, TagDefinition, TagFile};
use crate::domain::error::DomainResult;
use crate::domain::feed_tag::FeedTag;

pub(crate) struct Snapshot {
    pub group: Option<String>,
    pub tags: Vec<FeedTag>,
    pub feeds: BTreeMap<String, FeedReference>,
    pub retired: BTreeSet<String>,
}

#[derive(Debug, Serialize)]
pub struct ExportSummary {
    pub tags: usize,
    pub links: usize,
    pub omitted: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Disposition {
    Add,
    Existing,
    Conflict,
}

#[derive(Debug, Default, Serialize)]
pub struct LinkCounts {
    pub add: usize,
    pub existing: usize,
    pub unmatched: usize,
    pub conflict: usize,
}

#[derive(Debug, Serialize)]
pub struct PreviewRow {
    pub name: String,
    pub status: Disposition,
    pub links: LinkCounts,
}

#[derive(Debug, Serialize)]
pub struct Preview {
    pub revision: String,
    pub rows: Vec<PreviewRow>,
}

impl Snapshot {
    pub fn export(self) -> DomainResult<(String, ExportSummary)> {
        let mut tags = Vec::new();
        let mut assignments = BTreeSet::new();
        let mut omitted = 0;
        for tag in self.tags {
            for id in tag.feed_ids {
                let Some(feed) = self.feeds.get(&id) else {
                    omitted += 1;
                    continue;
                };
                if feed.remote_digest.is_none() && feed.url_digest.is_none() {
                    omitted += 1;
                    continue;
                }
                if !assignments.insert(Assignment {
                    tag_id: tag.id.clone(),
                    feed: feed.clone(),
                }) {
                    omitted += 1;
                }
            }
            tags.push(TagDefinition {
                id: tag.id,
                name: tag.name,
            });
        }
        let summary = ExportSummary {
            tags: tags.len(),
            links: assignments.len(),
            omitted,
        };
        let json = TagFile::new(self.group, tags, assignments).encode()?;
        Ok((json, summary))
    }

    pub fn plan(&self, account_id: &str, file: &TagFile) -> DomainResult<(Preview, Additions)> {
        let mut additions = Additions::default();
        let mut rows = Vec::new();
        let mut positions = BTreeMap::new();
        let by_id: BTreeMap<_, _> = self.tags.iter().map(|tag| (&tag.id, tag)).collect();
        let names: BTreeSet<_> = self
            .tags
            .iter()
            .map(|tag| tag.name.to_ascii_lowercase())
            .collect();
        for tag in &file.tags {
            let status = match by_id.get(&tag.id) {
                _ if self.retired.contains(&tag.id) => Disposition::Conflict,
                Some(local) if local.name == tag.name => Disposition::Existing,
                Some(_) => Disposition::Conflict,
                None if names.contains(&tag.name.to_ascii_lowercase()) => Disposition::Conflict,
                None => {
                    additions.tags.push(tag.clone());
                    Disposition::Add
                }
            };
            positions.insert(&tag.id, rows.len());
            rows.push(PreviewRow {
                name: tag.name.clone(),
                status,
                links: LinkCounts::default(),
            });
        }
        let same_group = self.group.is_some() && self.group == file.group;
        let mut targets = BTreeMap::new();
        for (id, feed) in &self.feeds {
            for key in feed.keys(same_group) {
                targets
                    .entry(key)
                    .and_modify(|value| *value = None)
                    .or_insert(Some(id));
            }
        }
        let mut links = BTreeSet::new();
        for link in &file.assignments {
            let row = &mut rows[positions[&link.tag_id]];
            let target = link
                .feed
                .keys(same_group)
                .next()
                .and_then(|key| targets.get(&key));
            match target {
                _ if row.status == Disposition::Conflict => row.links.conflict += 1,
                None => row.links.unmatched += 1,
                Some(None) => row.links.conflict += 1,
                Some(Some(id)) => {
                    let exists = by_id
                        .get(&link.tag_id)
                        .is_some_and(|tag| tag.feed_ids.binary_search(id).is_ok());
                    if !exists
                        && links.insert(TagAssignment {
                            tag_id: link.tag_id.clone(),
                            feed_id: (*id).clone(),
                        })
                    {
                        row.links.add += 1;
                    } else {
                        row.links.existing += 1;
                    }
                }
            }
        }
        additions.links = links.into_iter().collect();
        let state = (account_id, &self.group, file, &rows, &additions);
        let bytes = serde_json::to_vec(&state).map_err(|_| super::invalid_file())?;
        let revision = hex::encode(Sha256::digest(bytes));
        Ok((Preview { revision, rows }, additions))
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum MatchKey<'a> {
    Remote(&'a str),
    Url(&'a str),
}

impl FeedReference {
    fn keys(&self, same_group: bool) -> impl Iterator<Item = MatchKey<'_>> {
        self.remote_digest
            .as_deref()
            .filter(|_| same_group)
            .map(MatchKey::Remote)
            .into_iter()
            .chain(self.url_digest.as_deref().map(MatchKey::Url))
    }
}
