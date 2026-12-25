use std::fs;
use std::path::Path;

use crate::domain::feed_tag::is_uuid;
use crate::domain::feed_tag::transfer::is_digest;
use crate::infra::feed_tag_sync_files::{directory, operation_name, MAX_ENTRIES};

pub(crate) fn sync_folder_display_name(path: &str) -> Option<String> {
    if path.trim().is_empty() {
        return None;
    }
    let name = Path::new(path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(path);
    Some(name.to_string())
}

fn has_operation_history(group: &Path, remaining: &mut usize) -> bool {
    let ops = group.join("ops");
    if directory(group, false).is_err() || directory(&ops, false).is_err() {
        return false;
    }
    let Ok(devices) = fs::read_dir(&ops) else {
        return false;
    };
    for device in devices.flatten() {
        let dir = device.path();
        if !dir
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(is_uuid)
            || directory(&dir, false).is_err()
        {
            continue;
        }
        let Some(next) = remaining.checked_sub(1) else {
            *remaining = 0;
            return false;
        };
        *remaining = next;
        let Ok(items) = fs::read_dir(&dir) else {
            continue;
        };
        for item in items.flatten() {
            let Some(next) = remaining.checked_sub(1) else {
                *remaining = 0;
                return false;
            };
            *remaining = next;
            if item.file_name().to_str().is_some_and(operation_name)
                && item.file_type().is_ok_and(|kind| kind.is_file())
            {
                return true;
            }
        }
    }
    false
}

pub(crate) fn other_group_history_only(root: &Path, group: &str) -> bool {
    if !root.is_absolute() || !is_digest(group) || directory(root, false).is_err() {
        return false;
    }
    let base = root.join("urr-feed-tags-v1");
    if directory(&base, false).is_err() {
        return false;
    }
    let mut remaining = MAX_ENTRIES;
    let Ok(entries) = fs::read_dir(&base) else {
        return false;
    };
    for entry in entries.flatten() {
        let Some(next) = remaining.checked_sub(1) else {
            return false;
        };
        remaining = next;
        let dir = entry.path();
        let Some(name) = dir.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if name != group && is_digest(name) && has_operation_history(&dir, &mut remaining) {
            return true;
        }
        if remaining == 0 {
            return false;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::{other_group_history_only, sync_folder_display_name, MAX_ENTRIES};
    use std::fs;
    use std::path::Path;

    const CURRENT: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const OTHER: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const DEVICE: &str = "01234567-89ab-4cde-b001-0123456789ab";

    fn write_operation(root: &Path, group: &str, name: &str) {
        let dir = root
            .join("urr-feed-tags-v1")
            .join(group)
            .join("ops")
            .join(DEVICE);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(name), "{}").unwrap();
    }

    #[test]
    fn reports_another_group_history_only_when_the_current_group_has_none() {
        let root = tempfile::tempdir().unwrap();
        assert!(!other_group_history_only(root.path(), CURRENT));
        write_operation(root.path(), OTHER, "00000001.json");
        assert!(other_group_history_only(root.path(), CURRENT));
        fs::create_dir_all(
            root.path()
                .join("urr-feed-tags-v1")
                .join(CURRENT)
                .join("ops"),
        )
        .unwrap();
        assert!(other_group_history_only(root.path(), CURRENT));
        write_operation(root.path(), CURRENT, "00000001.json");
        assert!(other_group_history_only(root.path(), CURRENT));
        fs::remove_file(
            root.path()
                .join("urr-feed-tags-v1")
                .join(OTHER)
                .join("ops")
                .join(DEVICE)
                .join("00000001.json"),
        )
        .unwrap();
        assert!(!other_group_history_only(root.path(), CURRENT));
    }

    #[test]
    fn ignores_non_history_entries_outside_the_operation_layout() {
        let root = tempfile::tempdir().unwrap();
        write_operation(root.path(), OTHER, "pending.tmp");
        let agents = root
            .path()
            .join("urr-feed-tags-v1")
            .join(OTHER)
            .join("agents")
            .join(DEVICE);
        fs::create_dir_all(&agents).unwrap();
        fs::write(agents.join("00000001.json"), "{}").unwrap();
        write_operation(root.path(), "not-a-digest", "00000001.json");
        assert!(!other_group_history_only(root.path(), CURRENT));
        assert!(!other_group_history_only(root.path(), "not-a-digest"));
    }

    #[test]
    fn own_group_entries_do_not_mask_other_group_history() {
        let root = tempfile::tempdir().unwrap();
        let device_dir = root
            .path()
            .join("urr-feed-tags-v1")
            .join(CURRENT)
            .join("ops")
            .join(DEVICE);
        fs::create_dir_all(&device_dir).unwrap();
        for index in 0..=MAX_ENTRIES {
            fs::write(device_dir.join(format!("{index:08}.tmp")), "").unwrap();
        }
        write_operation(root.path(), OTHER, "00000001.json");
        assert!(other_group_history_only(root.path(), CURRENT));
    }

    #[test]
    fn display_name_preserves_trailing_whitespace_in_the_folder_name() {
        assert_eq!(
            sync_folder_display_name("/tmp/Sync Folder "),
            Some("Sync Folder ".to_string())
        );
        assert_eq!(
            sync_folder_display_name("/tmp/Sync Folder /"),
            Some("Sync Folder ".to_string())
        );
    }

    #[test]
    fn display_name_keeps_a_root_path_visible() {
        assert_eq!(sync_folder_display_name("/"), Some("/".to_string()));
    }

    #[test]
    fn display_name_rejects_blank_paths() {
        assert_eq!(sync_folder_display_name("   "), None);
    }
}
