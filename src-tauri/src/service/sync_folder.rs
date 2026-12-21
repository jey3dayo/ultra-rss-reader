use std::path::Path;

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

#[cfg(test)]
mod tests {
    use super::sync_folder_display_name;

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
