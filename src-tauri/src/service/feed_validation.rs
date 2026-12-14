use crate::domain::error::DomainError;
use crate::domain::folder::normalize_folder_name as normalize_folder_domain_name;
use crate::service::app_error::AppError;

const FEED_TITLE_MAX_CHARS: usize = 200;

pub(crate) fn validate_feed_title(title: &str) -> Result<String, AppError> {
    let title = title.trim();
    if title.is_empty() {
        return Err(AppError::UserVisible {
            message: "Feed title cannot be empty".into(),
        });
    }
    if title.chars().count() > FEED_TITLE_MAX_CHARS {
        return Err(AppError::UserVisible {
            message: format!("Feed title must be {FEED_TITLE_MAX_CHARS} characters or less"),
        });
    }
    Ok(title.to_string())
}

pub(crate) fn normalize_folder_name(name: &str) -> Result<String, AppError> {
    normalize_folder_domain_name(name).map_err(|error| match error {
        DomainError::Validation(message) => AppError::UserVisible { message },
        error => AppError::from(error),
    })
}
