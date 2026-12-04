#[derive(Clone, Copy)]
pub(super) enum SafeGReaderEndpoint {
    ClientLogin,
    TagList,
    SubscriptionList,
    SubscriptionQuickadd,
    SubscriptionEdit,
    StreamContents,
    StreamItemsIds,
    EditTag,
    UnreadCount,
    ApiOther,
}

impl SafeGReaderEndpoint {
    fn from_path(path: &str) -> Self {
        if path.ends_with("/accounts/ClientLogin") {
            Self::ClientLogin
        } else if path.ends_with("/reader/api/0/tag/list") {
            Self::TagList
        } else if path.ends_with("/reader/api/0/subscription/list") {
            Self::SubscriptionList
        } else if path.ends_with("/reader/api/0/subscription/quickadd") {
            Self::SubscriptionQuickadd
        } else if path.ends_with("/reader/api/0/subscription/edit") {
            Self::SubscriptionEdit
        } else if path.contains("/reader/api/0/stream/contents/") {
            Self::StreamContents
        } else if path.ends_with("/reader/api/0/stream/items/ids") {
            Self::StreamItemsIds
        } else if path.ends_with("/reader/api/0/edit-tag") {
            Self::EditTag
        } else if path.ends_with("/reader/api/0/unread-count") {
            Self::UnreadCount
        } else {
            Self::ApiOther
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::ClientLogin => "client-login",
            Self::TagList => "tag-list",
            Self::SubscriptionList => "subscription-list",
            Self::SubscriptionQuickadd => "subscription-quickadd",
            Self::SubscriptionEdit => "subscription-edit",
            Self::StreamContents => "stream-contents",
            Self::StreamItemsIds => "stream-items-ids",
            Self::EditTag => "edit-tag",
            Self::UnreadCount => "unread-count",
            Self::ApiOther => "api-other",
        }
    }
}

#[derive(Clone, Copy)]
pub(in crate::infra::provider::greader) enum SafeGReaderFailureReason {
    HttpAuth,
    HtmlContentType,
    HtmlBody,
    InvalidMutationShape,
    BodyCap,
}

impl SafeGReaderFailureReason {
    fn as_str(self) -> &'static str {
        match self {
            Self::HttpAuth => "http-auth",
            Self::HtmlContentType => "html-content-type",
            Self::HtmlBody => "html-body",
            Self::InvalidMutationShape => "invalid-mutation-shape",
            Self::BodyCap => "body-cap",
        }
    }
}

#[derive(Clone, Copy)]
pub(super) struct SafeGReaderFailureContext {
    pub(super) endpoint: SafeGReaderEndpoint,
    status: u16,
}

impl SafeGReaderFailureContext {
    pub(super) fn from_response(response: &reqwest::Response) -> Self {
        Self::from_path_and_status(response.url().path(), response.status().as_u16())
    }

    fn from_path_and_status(path: &str, status: u16) -> Self {
        Self {
            endpoint: SafeGReaderEndpoint::from_path(path),
            status,
        }
    }

    pub(super) fn format(self, reason: SafeGReaderFailureReason) -> String {
        format!(
            "endpoint={} status={} reason={}",
            self.endpoint.as_str(),
            self.status,
            reason.as_str()
        )
    }
}

#[cfg(test)]
pub(in crate::infra::provider::greader) fn safe_greader_failure_diagnostic(
    path: &str,
    status: u16,
    reason: SafeGReaderFailureReason,
) -> String {
    SafeGReaderFailureContext::from_path_and_status(path, status).format(reason)
}

pub(super) fn log_greader_api_failure(
    context: SafeGReaderFailureContext,
    reason: SafeGReaderFailureReason,
) {
    log::warn!("{}", context.format(reason));
}
