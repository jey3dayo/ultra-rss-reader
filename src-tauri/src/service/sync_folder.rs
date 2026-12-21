use std::path::Path;

pub(crate) fn sync_folder_display_name(path: &str) -> Option<String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return None;
    }
    let name = Path::new(trimmed)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or(trimmed);
    Some(name.to_string())
}

#[cfg(test)]
mod tests {
    use super::sync_folder_display_name;

    #[test]
    fn display_name_uses_the_last_folder_segment() {
        assert_eq!(
            sync_folder_display_name(" /tmp/Sync Folder/ "),
            Some("Sync Folder".to_string())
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
