use crate::commands::dto::AppError;

use super::normalize_folder_name;

mod create;
mod rename;
mod reorder;
mod update_feed;

pub use create::{__cmd__create_folder, __tauri_command_name_create_folder, create_folder};
pub use rename::{__cmd__rename_folder, __tauri_command_name_rename_folder, rename_folder};
pub use reorder::{
    __cmd__reorder_folders, __cmd__reset_folder_order, __tauri_command_name_reorder_folders,
    __tauri_command_name_reset_folder_order, reorder_folders, reset_folder_order,
};
pub use update_feed::{
    __cmd__update_feed_folder, __tauri_command_name_update_feed_folder, update_feed_folder,
};

#[cfg(test)]
pub(crate) use create::create_folder_in_db;
#[cfg(test)]
pub(crate) use rename::{rename_folder_in_db, rename_folder_with_remote_sync_boundary};
#[cfg(test)]
pub(crate) use reorder::{reorder_folders_in_db, reset_folder_order_in_db};
#[cfg(test)]
pub(super) use update_feed::update_feed_folder_with_session;
#[cfg(test)]
pub(crate) use update_feed::{
    classify_update_feed_folder_error, update_feed_folder_in_db,
    update_feed_folder_with_remote_sync_boundary,
};

pub(crate) fn validate_folder_name(
    name: &str,
    existing_names: &[String],
) -> Result<String, AppError> {
    let name = normalize_folder_name(name)?;
    if existing_names
        .iter()
        .any(|existing| existing.eq_ignore_ascii_case(&name))
    {
        return Err(AppError::UserVisible {
            message: format!("Folder name \"{name}\" is already in use"),
        });
    }
    Ok(name.to_string())
}
