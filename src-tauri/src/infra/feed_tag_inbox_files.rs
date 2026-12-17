use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

use uuid::Uuid;

use super::feed_tag_sync_files::{directory, group_directory};
use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::{daily::is_uuid, inbox::MAX_REQUEST_BYTES};

const MAX_ENTRIES: usize = 1024;
const MAX_CATALOG: usize = 8 * 1024 * 1024;

fn failed() -> DomainError {
    DomainError::Persistence("Subscription tag inbox unavailable or invalid".into())
}

pub(crate) struct Inbox {
    inbox: PathBuf,
    results: PathBuf,
    catalog: PathBuf,
    cursor: PathBuf,
}

pub(crate) struct Pending {
    pub id: String,
    path: PathBuf,
}

pub(crate) fn relative_directory(group: &str, receiver: &str) -> String {
    format!("urr-feed-tags-v1/{group}/agents/{receiver}")
}

impl Inbox {
    pub(crate) fn open(root: &Path, group: &str, receiver: &str) -> DomainResult<Self> {
        if !is_uuid(receiver) {
            return Err(failed());
        }
        let mut base = group_directory(root, group)?;
        for part in ["agents", receiver] {
            base.push(part);
            directory(&base, true)?;
        }
        let inbox = base.join("inbox");
        let results = base.join("results");
        directory(&inbox, true)?;
        directory(&results, true)?;
        Ok(Self {
            inbox,
            results,
            catalog: base.join("catalog.json"),
            cursor: base.join(".scan-after"),
        })
    }

    pub(crate) fn pending(&self) -> DomainResult<Vec<Pending>> {
        directory(&self.inbox, false)?;
        directory(&self.results, false)?;
        let after = read(&self.cursor, 36)
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok())
            .filter(|id| is_uuid(id))
            .unwrap_or_default();
        let mut pending = BTreeMap::new();
        let mut more = false;
        for entry in fs::read_dir(&self.inbox).map_err(|_| failed())? {
            let path = entry.map_err(|_| failed())?.path();
            let Some(id) = request_name(&path) else {
                continue;
            };
            match fs::symlink_metadata(self.results.join(format!("{id}.json"))) {
                Ok(meta) if meta.is_file() => continue,
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                _ => return Err(failed()),
            }
            if fs::symlink_metadata(&path)
                .is_ok_and(|meta| !meta.is_file() || meta.len() > MAX_REQUEST_BYTES)
            {
                continue;
            }
            pending.insert((id <= after.as_str(), id.to_owned()), path);
            if pending.len() > MAX_ENTRIES {
                more = true;
                pending.pop_last();
            }
        }
        if more {
            let ((_, id), _) = pending.last_key_value().ok_or_else(failed)?;
            let _ = publish(&self.cursor, id.as_bytes(), true);
        }
        Ok(pending
            .into_iter()
            .map(|((_, id), path)| Pending { id, path })
            .collect())
    }

    pub(crate) fn receipt(&self, id: &str, json: &str) -> DomainResult<()> {
        if !is_uuid(id) {
            return Err(failed());
        }
        publish(
            &self.results.join(format!("{id}.json")),
            json.as_bytes(),
            false,
        )
    }

    pub(crate) fn catalog(&self, json: &[u8]) -> DomainResult<()> {
        if json.len() > MAX_CATALOG {
            return Err(failed());
        }
        if read(&self.catalog, MAX_CATALOG as u64).is_ok_and(|old| old.as_slice() == json) {
            return Ok(());
        }
        publish(&self.catalog, json, true)
    }
}

fn request_name(path: &Path) -> Option<&str> {
    let id = path.file_name()?.to_str()?.strip_suffix(".json")?;
    is_uuid(id).then_some(id)
}

impl Pending {
    pub(crate) fn read(&self) -> DomainResult<Vec<u8>> {
        read(&self.path, MAX_REQUEST_BYTES)
    }
}

fn read(path: &Path, max_bytes: u64) -> DomainResult<Vec<u8>> {
    let before = fs::symlink_metadata(path).map_err(|_| failed())?;
    if !before.is_file() || before.len() > max_bytes {
        return Err(failed());
    }
    #[cfg(windows)]
    super::feed_tag_sync_files::check_reparse(path, &before)?;
    let file = File::open(path).map_err(|_| failed())?;
    let opened = file.metadata().map_err(|_| failed())?;
    if !opened.is_file() || opened.len() > max_bytes {
        return Err(failed());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if (before.dev(), before.ino()) != (opened.dev(), opened.ino()) {
            return Err(failed());
        }
    }
    #[cfg(windows)]
    super::feed_tag_sync_files::check_reparse(
        path,
        &fs::symlink_metadata(path).map_err(|_| failed())?,
    )?;
    let mut bytes = Vec::new();
    file.take(max_bytes + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| failed())?;
    if bytes.len() as u64 > max_bytes {
        return Err(failed());
    }
    Ok(bytes)
}

fn publish(path: &Path, bytes: &[u8], replace: bool) -> DomainResult<()> {
    let parent = path.parent().ok_or_else(failed)?;
    directory(parent, false)?;
    let temp = parent.join(format!(".{}.tmp", Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| failed())?;
    let write = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = write.and_then(|_| {
        if replace {
            fs::rename(&temp, path)
        } else {
            fs::hard_link(&temp, path)
        }
    });
    let _ = fs::remove_file(&temp);
    match result {
        Ok(()) => Ok(()),
        Err(error) if !replace && error.kind() == ErrorKind::AlreadyExists => {
            match read(path, MAX_REQUEST_BYTES) {
                Ok(old) if old.as_slice() == bytes => Ok(()),
                _ => Err(failed()),
            }
        }
        Err(_) => Err(failed()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_finalized_requests_for_this_receiver_are_visible_and_results_are_immutable() {
        let temp = tempfile::tempdir().unwrap();
        let group = "a".repeat(64);
        let one = Uuid::new_v4().to_string();
        let two = Uuid::new_v4().to_string();
        let inbox = Inbox::open(temp.path(), &group, &one).unwrap();
        let other = Inbox::open(temp.path(), &group, &two).unwrap();
        let request = Uuid::new_v4().to_string();
        fs::write(inbox.inbox.join(format!("{request}.tmp")), b"{}").unwrap();
        fs::write(inbox.inbox.join("fake.json"), b"{}").unwrap();
        assert!(inbox.pending().unwrap().is_empty());
        fs::rename(
            inbox.inbox.join(format!("{request}.tmp")),
            inbox.inbox.join(format!("{request}.json")),
        )
        .unwrap();
        let pending = inbox.pending().unwrap();
        assert_eq!(pending[0].id, request);
        assert_eq!(pending[0].read().unwrap(), b"{}");
        assert!(other.pending().unwrap().is_empty());
        assert!(!temp
            .path()
            .join("urr-feed-tags-v1")
            .join(&group)
            .join("ops")
            .exists());
        inbox.receipt(&request, "{}").unwrap();
        inbox.receipt(&request, "{}").unwrap();
        assert!(inbox.receipt(&request, "[]").is_err());
        assert!(inbox.pending().unwrap().is_empty());
    }

    #[test]
    fn unfinished_requests_are_processed_in_batches_without_failing_the_scan() {
        let temp = tempfile::tempdir().unwrap();
        let inbox = Inbox::open(temp.path(), &"a".repeat(64), &Uuid::new_v4().to_string()).unwrap();
        for _ in 0..=MAX_ENTRIES {
            fs::write(inbox.inbox.join(format!("{}.json", Uuid::new_v4())), b"{}").unwrap();
        }
        fs::create_dir(&inbox.cursor).unwrap();
        let first = inbox.pending().unwrap();
        assert_eq!(first.len(), MAX_ENTRIES);
        for item in &first {
            fs::write(inbox.results.join(format!("{}.json", item.id)), b"{}").unwrap();
        }
        let next = inbox.pending().unwrap();
        assert_eq!(next.len(), 1);
        assert!(!first.iter().any(|item| item.id == next[0].id));
    }

    #[test]
    fn a_batch_without_receipts_does_not_starve_later_requests_after_reopening() {
        let temp = tempfile::tempdir().unwrap();
        let group = "a".repeat(64);
        let receiver = Uuid::new_v4().to_string();
        let inbox = Inbox::open(temp.path(), &group, &receiver).unwrap();
        for id in 1..=MAX_ENTRIES + 1 {
            let name = format!("{}.json", Uuid::from_u128(id as u128));
            fs::write(inbox.inbox.join(name), b"{}").unwrap();
        }
        let first = inbox.pending().unwrap();
        assert_eq!(first.len(), MAX_ENTRIES);
        let reopened = Inbox::open(temp.path(), &group, &receiver).unwrap();
        let next = reopened.pending().unwrap();
        assert_eq!(
            next[0].id,
            Uuid::from_u128(MAX_ENTRIES as u128 + 1).to_string()
        );
        assert!(!first.iter().any(|item| item.id == next[0].id));
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_requests_and_result_directories() {
        let temp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let group = "a".repeat(64);
        let receiver = Uuid::new_v4().to_string();
        let inbox = Inbox::open(temp.path(), &group, &receiver).unwrap();
        fs::write(outside.path().join("private.json"), b"{}").unwrap();
        let request = Uuid::new_v4().to_string();
        std::os::unix::fs::symlink(
            outside.path().join("private.json"),
            inbox.inbox.join(format!("{request}.json")),
        )
        .unwrap();
        assert!(inbox.pending().unwrap().is_empty());
        assert!(read(
            &inbox.inbox.join(format!("{request}.json")),
            MAX_REQUEST_BYTES
        )
        .is_err());
        fs::remove_dir(&inbox.results).unwrap();
        std::os::unix::fs::symlink(outside.path(), &inbox.results).unwrap();
        assert!(inbox.receipt(&request, "{}").is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 1);
    }
}
