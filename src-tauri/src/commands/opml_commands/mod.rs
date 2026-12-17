mod export;
mod import;

pub(crate) use export::OpmlExportReveal;
pub use export::{
    __cmd__export_opml_to_file, __cmd__reveal_exported_opml,
    __tauri_command_name_export_opml_to_file, __tauri_command_name_reveal_exported_opml,
    export_opml_to_file, reveal_exported_opml,
};
pub use import::{__cmd__import_opml, __tauri_command_name_import_opml, import_opml};

#[cfg(test)]
pub(crate) use export::export_opml_to_file_in_db;

#[cfg(test)]
pub(crate) use import::{import_opml_in_db, import_opml_inner};

#[cfg(test)]
pub(crate) use crate::commands::dto::AppError;
#[cfg(test)]
pub(crate) use crate::domain::feed::Feed;
#[cfg(test)]
pub(crate) use crate::domain::folder::Folder;
#[cfg(test)]
pub(crate) use crate::domain::types::{AccountId, FeedId, FolderId};
#[cfg(test)]
pub(crate) use crate::infra::opml::{self, OpmlFeed};

#[cfg(test)]
pub(crate) use crate::service::opml::export::{
    build_export_opml_feeds, ensure_opml_extension, opml_export_temp_path,
    opml_generate_log_error_for_test, validate_opml_export_path,
};
#[cfg(test)]
pub(crate) use crate::service::opml::import::FORCE_IMPORT_QUERY_STATISTICS_REFRESH_FAILURE;
#[cfg(test)]
pub(crate) use crate::service::opml::{
    parse_import_opml, OPML_IMPORT_CONTENT_MAX_BYTES, OPML_IMPORT_CONTENT_TOO_LARGE_MESSAGE,
};

#[cfg(test)]
mod tests;
