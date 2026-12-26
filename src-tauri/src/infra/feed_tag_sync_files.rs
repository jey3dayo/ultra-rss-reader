use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::domain::error::{DomainError, DomainResult};
use crate::domain::feed_tag::transfer::is_digest;
use crate::domain::feed_tag::{daily::Operation, is_uuid};

const MAX_FILE: u64 = 2 * 1024 * 1024;
const MAX_TOTAL: u64 = 64 * 1024 * 1024;
pub(crate) const MAX_ENTRIES: usize = 65_536;

fn unavailable() -> DomainError {
    DomainError::Persistence("Subscription tag sync folder unavailable or invalid".into())
}

#[derive(Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FolderIssue {
    Limit,
    UnsupportedFolder,
    DownloadPending,
    Unavailable,
}

impl From<DomainError> for FolderIssue {
    fn from(_: DomainError) -> Self {
        Self::Unavailable
    }
}

#[cfg(any(windows, test))]
fn cloud_tag(tag: u32) -> bool {
    tag & !0x0000_f000 == 0x9000_001a
}

#[cfg(windows)]
pub(crate) fn check_reparse(path: &Path, meta: &fs::Metadata) -> DomainResult<()> {
    use std::os::windows::{
        fs::{MetadataExt, OpenOptionsExt},
        io::AsRawHandle,
    };
    use windows::Win32::{
        Foundation::HANDLE,
        Storage::FileSystem::{
            FileAttributeTagInfo, GetFileInformationByHandleEx, FILE_ATTRIBUTE_REPARSE_POINT,
            FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        },
    };
    if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT.0 == 0 {
        return Ok(());
    }
    let handle = OpenOptions::new()
        .access_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0 | FILE_FLAG_BACKUP_SEMANTICS.0)
        .open(path)
        .map_err(|_| unavailable())?;
    let mut info = FILE_ATTRIBUTE_TAG_INFO::default();
    unsafe {
        GetFileInformationByHandleEx(
            HANDLE(handle.as_raw_handle()),
            FileAttributeTagInfo,
            std::ptr::from_mut(&mut info).cast(),
            std::mem::size_of::<FILE_ATTRIBUTE_TAG_INFO>() as u32,
        )
        .map_err(|_| unavailable())?;
    }
    if !cloud_tag(info.ReparseTag) {
        return Err(unavailable());
    }
    Ok(())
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
    check_directory(path, &metadata)
}

fn check_directory(_path: &Path, metadata: &fs::Metadata) -> DomainResult<()> {
    if !metadata.is_dir() || metadata.is_symlink() {
        return Err(unavailable());
    }
    #[cfg(windows)]
    check_reparse(_path, metadata)?;
    Ok(())
}

fn channel_directory(
    root: &Path,
    group: &str,
    parts: &[&str],
    create: bool,
) -> DomainResult<Option<PathBuf>> {
    if !root.is_absolute() || !is_digest(group) {
        return Err(unavailable());
    }
    directory(root, false)?;
    let mut path = root.to_path_buf();
    for part in ["urr-feed-tags-v1", group]
        .into_iter()
        .chain(parts.iter().copied())
    {
        path.push(part);
        if create {
            directory(&path, true)?;
        } else {
            match fs::symlink_metadata(&path) {
                Ok(metadata) => check_directory(&path, &metadata)?,
                Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
                Err(_) => return Err(unavailable()),
            }
        }
    }
    Ok(Some(path))
}

fn operations(root: &Path, group: &str, create: bool) -> DomainResult<Option<PathBuf>> {
    channel_directory(root, group, &["ops"], create)
}

fn read(path: &Path) -> DomainResult<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(|_| unavailable())?;
    if !meta.is_file() || meta.is_symlink() || meta.len() > MAX_FILE {
        return Err(unavailable());
    }
    #[cfg(windows)]
    check_reparse(path, &meta)?;
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| file.take(MAX_FILE + 1).read_to_end(&mut bytes))
        .map_err(|_| unavailable())?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(unavailable());
    }
    Ok(bytes)
}

fn hard_link_issue(error: &std::io::Error) -> FolderIssue {
    #[cfg(windows)]
    if matches!(error.raw_os_error(), Some(1 | 50)) {
        return FolderIssue::UnsupportedFolder;
    }
    match error.kind() {
        ErrorKind::Unsupported => FolderIssue::UnsupportedFolder,
        _ => FolderIssue::Unavailable,
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum WriteMode {
    Pending,
    Restore,
}

pub(crate) fn validate_writable_folder(root: &Path) -> Result<(), FolderIssue> {
    directory(root, false).map_err(|_| FolderIssue::Unavailable)?;
    let temp = root.join(format!(".{}.tmp", Uuid::new_v4()));
    let link = root.join(format!(".{}.tmp", Uuid::new_v4()));
    let result = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| FolderIssue::Unavailable)
        .and_then(|mut file| {
            file.write_all(b"validation")
                .and_then(|()| file.sync_all())
                .map_err(|_| FolderIssue::Unavailable)
        })
        .and_then(|()| fs::hard_link(&temp, &link).map_err(|error| hard_link_issue(&error)));
    let _ = fs::remove_file(&link);
    let _ = fs::remove_file(&temp);
    result
}

fn publish(dir: &Path, op: &Operation, mode: WriteMode) -> Result<(), FolderIssue> {
    let path = dir.join(format!("{:08}.json", op.sequence));
    if mode == WriteMode::Restore && path.symlink_metadata().is_ok() {
        return Ok(());
    }
    let bytes = serde_json::to_vec(op).map_err(|_| unavailable())?;
    if bytes.len() as u64 > MAX_FILE {
        return Err(FolderIssue::Unavailable);
    }
    let temp = dir.join(format!(".{}.tmp", Uuid::new_v4()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| unavailable())?;
    let write = file.write_all(&bytes).and_then(|_| file.sync_all());
    drop(file);
    let result = write.map_err(|_| FolderIssue::Unavailable).and_then(|()| {
        match fs::hard_link(&temp, &path) {
            Ok(()) => Ok(()),
            Err(error)
                if mode == WriteMode::Restore && error.kind() == ErrorKind::AlreadyExists =>
            {
                Ok(())
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => match read(&path) {
                Ok(old) if old == bytes => Ok(()),
                _ => Err(FolderIssue::Unavailable),
            },
            Err(error) => Err(hard_link_issue(&error)),
        }
    });
    let _ = fs::remove_file(&temp);
    result
}

#[derive(Default)]
pub(crate) struct Scan {
    pub received: Vec<Operation>,
    pub rejected: usize,
}

pub(crate) fn publish_outbox(
    root: &Path,
    group: &str,
    outbox: &[Operation],
) -> Result<(), FolderIssue> {
    write_operations(root, group, outbox, WriteMode::Pending)
}

pub(crate) fn restore_missing(
    root: &Path,
    group: &str,
    shared: &[Operation],
) -> Result<(), FolderIssue> {
    write_operations(root, group, shared, WriteMode::Restore)
}

fn write_operations(
    root: &Path,
    group: &str,
    events: &[Operation],
    mode: WriteMode,
) -> Result<(), FolderIssue> {
    let ops = operations(root, group, true)?.ok_or_else(unavailable)?;
    for batch in events.chunk_by(|a, b| a.device == b.device) {
        let device = &batch[0].device;
        if !is_uuid(device) {
            return Err(FolderIssue::Unavailable);
        }
        let dir = ops.join(device);
        if mode == WriteMode::Restore && dir.symlink_metadata().is_ok_and(|meta| !meta.is_dir()) {
            continue;
        }
        directory(&dir, true)?;
        for op in batch {
            op.validate(group)?;
            publish(&dir, op, mode)?;
        }
    }
    Ok(())
}

pub(crate) fn operation_name(name: &str) -> bool {
    name.strip_suffix(".json")
        .is_some_and(|stem| stem.len() == 8 && stem.bytes().all(|b| b.is_ascii_digit()))
}

struct ScanState {
    result: Scan,
    total: u64,
    remaining: usize,
}

impl ScanState {
    fn new() -> Self {
        Self {
            result: Scan::default(),
            total: 0,
            remaining: MAX_ENTRIES,
        }
    }

    fn consume_entry(&mut self) -> Result<(), FolderIssue> {
        self.remaining = self.remaining.checked_sub(1).ok_or(FolderIssue::Limit)?;
        Ok(())
    }

    fn reject(&mut self) {
        self.result.rejected += 1;
    }
}

pub(crate) fn scan(root: &Path, group: &str) -> Result<Scan, FolderIssue> {
    let Some(ops) = operations(root, group, false)? else {
        return Ok(Scan::default());
    };
    let mut state = ScanState::new();
    for entry in fs::read_dir(&ops).map_err(|_| unavailable())? {
        let dir = entry.map_err(|_| unavailable())?.path();
        let Some(source) = source_device_name(&dir) else {
            continue;
        };
        state.consume_entry()?;
        if directory(&dir, false).is_err() {
            state.reject();
            continue;
        }
        scan_device(&dir, source, group, &mut state)?;
    }
    Ok(state.result)
}

fn source_device_name(dir: &Path) -> Option<&str> {
    dir.file_name()
        .and_then(|name| name.to_str())
        .filter(|name| is_uuid(name))
}

fn scan_device(
    dir: &Path,
    source: &str,
    group: &str,
    state: &mut ScanState,
) -> Result<(), FolderIssue> {
    for item in fs::read_dir(dir).map_err(|_| unavailable())? {
        let path = item.map_err(|_| unavailable())?.path();
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if is_download_pending(name) {
            return Err(FolderIssue::DownloadPending);
        }
        if !operation_name(name) {
            continue;
        }
        state.consume_entry()?;
        scan_operation(dir, source, &path, group, state)?;
    }
    Ok(())
}

fn is_download_pending(name: &str) -> bool {
    name.strip_prefix('.')
        .and_then(|name| name.strip_suffix(".icloud"))
        .is_some_and(operation_name)
}

fn scan_operation(
    dir: &Path,
    source: &str,
    path: &Path,
    group: &str,
    state: &mut ScanState,
) -> Result<(), FolderIssue> {
    let Ok(bytes) = read(path) else {
        state.reject();
        return Ok(());
    };
    state.total += bytes.len() as u64;
    if state.total > MAX_TOTAL {
        return Err(FolderIssue::Limit);
    }
    let Ok(op) = serde_json::from_slice::<Operation>(&bytes) else {
        state.reject();
        return Ok(());
    };
    if !operation_is_valid(dir, source, path, group, &op) {
        state.reject();
        return Ok(());
    }
    state.result.received.push(op);
    Ok(())
}

fn operation_is_valid(dir: &Path, source: &str, path: &Path, group: &str, op: &Operation) -> bool {
    op.device == source
        && op.clock <= i64::MAX / 2
        && dir.join(format!("{:08}.json", op.sequence)) == path
        && op.validate(group).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::feed_tag::daily::Change;

    #[test]
    fn scanning_an_empty_root_does_not_create_the_operation_directory() {
        let root = tempfile::tempdir().unwrap();
        let group = "a".repeat(64);
        let first = scan(root.path(), &group).unwrap();
        assert!(first.received.is_empty());
        assert_eq!(first.rejected, 0);
        assert!(fs::read_dir(root.path()).unwrap().next().is_none());
        assert!(matches!(
            scan(&root.path().join("missing"), &group),
            Err(FolderIssue::Unavailable)
        ));
    }

    #[test]
    fn retries_are_immutable_and_only_canonical_operations_cross_the_folder() {
        let temp = tempfile::tempdir().unwrap();
        let group = "a".repeat(64);
        let device = Uuid::new_v4().to_string();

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
            publish_outbox(temp.path(), &group, std::slice::from_ref(&op)).unwrap();
        }
        op.clock = 2;
        assert!(publish_outbox(temp.path(), &group, &[op]).is_err());
        let dir = operations(temp.path(), &group, false)
            .unwrap()
            .unwrap()
            .join(&device);
        fs::write(dir.join("00000002.json"), "[").unwrap();
        fs::write(dir.join("pending.tmp"), "[").unwrap();
        fs::copy(dir.join("00000001.json"), dir.join("00000003.json")).unwrap();
        fs::write(dir.parent().unwrap().join(".DS_Store"), "[").unwrap();
        fs::create_dir(dir.with_file_name(format!("{device} 2"))).unwrap();
        fs::write(dir.join(".pending.json"), "[").unwrap();
        for copy in [
            "00000001 2.json",
            "00000001 (conflicted copy).json",
            "1.json",
            "1234567a.json",
            ".copy.json.icloud",
        ] {
            fs::write(dir.join(copy), "[").unwrap();
        }
        let report = scan(temp.path(), &group).unwrap();
        assert_eq!(report.received, [original]);
        assert_eq!(report.rejected, 2);
        fs::write(dir.join(".00000006.json.icloud"), "").unwrap();
        assert!(matches!(
            scan(temp.path(), &group),
            Err(FolderIssue::DownloadPending)
        ));
    }

    #[test]
    fn writable_folder_validation_leaves_no_probe_files_behind() {
        let root = tempfile::tempdir().unwrap();
        validate_writable_folder(root.path()).unwrap();
        assert!(fs::read_dir(root.path()).unwrap().next().is_none());
        assert!(matches!(
            validate_writable_folder(&root.path().join("missing")),
            Err(FolderIssue::Unavailable)
        ));
        let file = root.path().join("file");
        fs::write(&file, "").unwrap();
        assert!(matches!(
            validate_writable_folder(&file),
            Err(FolderIssue::Unavailable)
        ));
    }

    #[cfg(unix)]
    #[test]
    fn writable_folder_validation_rejects_a_read_only_folder() {
        use std::os::unix::fs::PermissionsExt;
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("read-only");
        fs::create_dir(&dir).unwrap();
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o555)).unwrap();
        let probe = dir.join("probe");
        if fs::write(&probe, b"").is_ok() {
            let _ = fs::remove_file(&probe);
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
            return;
        }
        let validation = validate_writable_folder(&dir);
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(matches!(validation, Err(FolderIssue::Unavailable)));
    }

    #[test]
    fn permission_and_network_failures_do_not_suggest_switching_filesystems() {
        assert!(matches!(
            hard_link_issue(&ErrorKind::PermissionDenied.into()),
            FolderIssue::Unavailable
        ));
        assert!(matches!(
            hard_link_issue(&ErrorKind::Unsupported.into()),
            FolderIssue::UnsupportedFolder
        ));
        #[cfg(unix)]
        for code in [1, 50] {
            assert!(matches!(
                hard_link_issue(&std::io::Error::from_raw_os_error(code)),
                FolderIssue::Unavailable
            ));
        }
    }

    #[test]
    fn only_cloud_placeholder_reparse_points_are_allowed() {
        assert!(cloud_tag(0x9000_001a));
        assert!(cloud_tag(0x9000_f01a));
        assert!(!cloud_tag(0xa000_0003));
        assert!(!cloud_tag(0xa000_000c));
        assert!(!cloud_tag(0x9000_001b));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_a_symlink_before_writing_outside_the_chosen_folder() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), root.path().join("urr-feed-tags-v1")).unwrap();
        assert!(operations(root.path(), &"b".repeat(64), false).is_err());
        assert!(operations(root.path(), &"b".repeat(64), true).is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
    }
}
