use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::daily::{is_uuid, Operation};
use crate::domain::feed_tag::transfer::is_digest;

const MAX_FILE: u64 = 2 * 1024 * 1024;
const MAX_TOTAL: u64 = 64 * 1024 * 1024;
const MAX_ENTRIES: usize = 65_536;

fn unavailable() -> DomainError {
    DomainError::Persistence("Subscription tag sync folder unavailable or invalid".into())
}

pub(crate) fn directory(path: &Path, create: bool) -> DomainResult<()> {
    if create {
        match fs::create_dir(path) {
            Ok(()) => {}
            Err(err) if err.kind() == ErrorKind::AlreadyExists => {}
            Err(_) => return Err(unavailable()),
        }
    }
    let metadata = fs::symlink_metadata(path).map_err(|_| unavailable())?;
    if !metadata.is_dir() || metadata.is_symlink() {
        return Err(unavailable());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err(unavailable());
        }
    }
    Ok(())
}

pub(crate) fn group_directory(root: &Path, group: &str) -> DomainResult<PathBuf> {
    if !root.is_absolute() || !is_digest(group) {
        return Err(unavailable());
    }
    directory(root, false)?;
    let mut path = root.to_path_buf();
    for part in ["urr-feed-tags-v1", group] {
        path.push(part);
        directory(&path, true)?;
    }
    Ok(path)
}

fn read(path: &Path) -> DomainResult<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(|_| unavailable())?;
    if !meta.is_file() || meta.is_symlink() || meta.len() > MAX_FILE {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(MAX_FILE + 1).read_to_end(&mut bytes))
        .map_err(|_| unavailable())?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(unavailable());
    }
    Ok(bytes)
}

fn publish(dir: &Path, op: &Operation) -> DomainResult<()> {
    let path = dir.join(format!("{:08}.json", op.sequence));
    let bytes = serde_json::to_vec(op).map_err(|_| unavailable())?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(unavailable());
    }
    let temp = dir.join(format!(".{}.tmp", Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| unavailable())?;
    let write = file.write_all(&bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = match write.and_then(|_| fs::hard_link(&temp, &path)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::AlreadyExists => match read(&path) {
            Ok(old) if old == bytes => Ok(()),
            _ => Err(unavailable()),
        },
        Err(_) => Err(unavailable()),
    };
    let _ = fs::remove_file(&temp);
    result
}

fn operations(root: &Path, group: &str) -> DomainResult<PathBuf> {
    let ops = group_directory(root, group)?.join("ops");
    directory(&ops, true)?;
    Ok(ops)
}

pub(crate) fn publish_outbox(
    root: &Path,
    group: &str,
    device: &str,
    outbox: &[Operation],
) -> DomainResult<()> {
    let ops = operations(root, group)?;
    publish_operations(&ops, group, device, outbox)
}

fn publish_operations(
    ops: &Path,
    group: &str,
    device: &str,
    outbox: &[Operation],
) -> DomainResult<()> {
    if !is_uuid(device) {
        return Err(unavailable());
    }
    if outbox.is_empty() {
        return Ok(());
    }
    let own = ops.join(device);
    directory(&own, true)?;
    for op in outbox {
        op.validate(group)?;
        if op.device != device {
            return Err(unavailable());
        }
        publish(&own, op)?;
    }
    Ok(())
}

#[derive(Default)]
pub(crate) struct Scan {
    pub received: Vec<Operation>,
    pub rejected: usize,
}

pub(crate) fn exchange(
    root: &Path,
    group: &str,
    device: &str,
    outbox: &[Operation],
) -> DomainResult<Scan> {
    let ops = operations(root, group)?;
    publish_operations(&ops, group, device, outbox)?;
    let mut result = Scan::default();
    let mut total = 0;
    let mut remaining = MAX_ENTRIES;
    for entry in fs::read_dir(&ops).map_err(|_| unavailable())? {
        remaining = remaining.checked_sub(1).ok_or_else(unavailable)?;
        let dir = entry.map_err(|_| unavailable())?.path();
        let Some(source) = dir.file_name().and_then(|name| name.to_str()) else {
            result.rejected += 1;
            continue;
        };
        if !is_uuid(source) || directory(&dir, false).is_err() {
            result.rejected += 1;
            continue;
        }
        if source == device {
            continue;
        }
        for item in fs::read_dir(&dir).map_err(|_| unavailable())? {
            remaining = remaining.checked_sub(1).ok_or_else(unavailable)?;
            let path = item.map_err(|_| unavailable())?.path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let Ok(bytes) = read(&path) else {
                result.rejected += 1;
                continue;
            };
            total += bytes.len() as u64;
            if total > MAX_TOTAL {
                return Err(unavailable());
            }
            let Ok(op) = serde_json::from_slice::<Operation>(&bytes) else {
                result.rejected += 1;
                continue;
            };
            if op.device != source
                || dir.join(format!("{:08}.json", op.sequence)) != path
                || op.validate(group).is_err()
            {
                result.rejected += 1;
                continue;
            }
            result.received.push(op);
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::feed_tag::daily::Change;

    #[test]
    fn retries_are_immutable_and_only_canonical_operations_cross_the_folder() {
        let temp = tempfile::tempdir().unwrap();
        let group = "a".repeat(64);
        let device = Uuid::new_v4().to_string();
        let observer = Uuid::new_v4().to_string();
        let mut op = Operation {
            version: 1,
            group: group.clone(),
            device: device.clone(),
            clock: 1,
            sequence: 1,
            changes: vec![Change::Name {
                tag: Uuid::new_v4().to_string(),
                name: "Comic".into(),
            }],
        };
        let original = op.clone();
        for _ in 0..2 {
            exchange(temp.path(), &group, &device, std::slice::from_ref(&op)).unwrap();
        }
        op.clock = 2;
        assert!(exchange(temp.path(), &group, &device, &[op]).is_err());
        let dir = operations(temp.path(), &group).unwrap().join(&device);
        fs::write(dir.join("00000002.json"), "[").unwrap();
        fs::write(dir.join("pending.tmp"), "[").unwrap();
        fs::copy(dir.join("00000001.json"), dir.join("00000003.json")).unwrap();
        let report = exchange(temp.path(), &group, &observer, &[]).unwrap();
        assert_eq!(report.received, [original]);
        assert_eq!(report.rejected, 2);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_a_symlink_before_writing_outside_the_chosen_folder() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), root.path().join("urr-feed-tags-v1")).unwrap();
        assert!(operations(root.path(), &"b".repeat(64)).is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }
}
