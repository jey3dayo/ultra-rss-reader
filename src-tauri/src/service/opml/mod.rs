pub(crate) mod export;
pub(crate) mod import;

use crate::domain::error::DomainError;
use crate::infra::feed_discovery::validate_discovery_request_url;
use crate::infra::opml::{self, OpmlFeed};
use crate::service::app_error::AppError;

use super::feed_validation::{normalize_folder_name, validate_feed_title};

pub(crate) const OPML_IMPORT_CONTENT_MAX_BYTES: usize = 4096 * 1024;
const UNSUPPORTED_URL_VALIDATION_MESSAGE: &str = "Only http:// and https:// URLs are supported";
pub(crate) const OPML_IMPORT_CONTENT_TOO_LARGE_MESSAGE: &str = "OPML import file is too large";

pub(crate) fn parse_import_opml(opml_content: &str) -> Result<Vec<OpmlFeed>, AppError> {
    if opml_content.len() > OPML_IMPORT_CONTENT_MAX_BYTES {
        return Err(AppError::UserVisible {
            message: OPML_IMPORT_CONTENT_TOO_LARGE_MESSAGE.to_string(),
        });
    }

    let feeds =
        opml::parse_opml(opml_content).map_err(|message| AppError::UserVisible { message })?;
    normalize_import_opml_feeds(feeds)
}

fn normalize_import_opml_feeds(feeds: Vec<OpmlFeed>) -> Result<Vec<OpmlFeed>, AppError> {
    feeds
        .into_iter()
        .map(|feed| {
            let title = validate_feed_title(&feed.title)?;
            let xml_url = validate_opml_feed_url(feed.xml_url.trim())?.into();
            let html_url = feed
                .html_url
                .as_deref()
                .map(validate_opml_feed_url)
                .transpose()?
                .map(String::from);
            let folder = feed
                .folder
                .as_deref()
                .map(normalize_folder_name)
                .transpose()?;
            Ok(OpmlFeed {
                title,
                xml_url,
                html_url,
                folder,
            })
        })
        .collect()
}

pub(crate) fn validate_opml_feed_url(url: &str) -> Result<reqwest::Url, AppError> {
    let parsed = reqwest::Url::parse(url).map_err(|_| AppError::UserVisible {
        message: UNSUPPORTED_URL_VALIDATION_MESSAGE.to_string(),
    })?;

    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err(AppError::UserVisible {
            message: UNSUPPORTED_URL_VALIDATION_MESSAGE.to_string(),
        });
    }

    validate_discovery_request_url(&parsed).map_err(|error| match error {
        DomainError::Validation(message) => AppError::UserVisible { message },
        other => AppError::from(other),
    })?;

    Ok(parsed)
}
