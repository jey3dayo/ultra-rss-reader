//! ClientLogin authentication, API access verification, and mutation/subscription edits.

use super::super::ClientLoginError;
use super::*;

fn edit_tag(mutation: &Mutation) -> ((&'static str, &'static str), &str) {
    match mutation {
        Mutation::MarkRead { remote_entry_id } => (("a", STATE_READ), remote_entry_id),
        Mutation::MarkUnread { remote_entry_id } => (("r", STATE_READ), remote_entry_id),
        Mutation::SetStarred {
            remote_entry_id,
            starred,
        } => (
            (if *starred { "a" } else { "r" }, STATE_STARRED),
            remote_entry_id,
        ),
    }
}

impl GReaderProvider {
    pub(crate) async fn rename_folder(&self, remote_id: &str, name: &str) -> DomainResult<()> {
        if !remote_id.starts_with(LABEL_PREFIX)
            || remote_id
                .strip_prefix(LABEL_PREFIX)
                .is_none_or(|label| label.is_empty() || label.contains('/'))
            || name.trim().is_empty()
            || name.contains('/')
        {
            return Err(DomainError::Validation(
                "Invalid remote folder identifier".into(),
            ));
        }
        let url = self.api_url("/reader/api/0/rename-tag");
        let body = format!(
            "s={}&dest={}{}",
            urlencoded(remote_id),
            urlencoded(LABEL_PREFIX),
            urlencoded(name)
        );
        let response = self
            .request(reqwest::Method::POST, &url)?
            .header("Authorization", self.auth_header()?)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|error| self.map_request_error(error))
            .and_then(Self::ensure_success_response)?;
        if Self::read_text_response(response).await?.trim() != "OK" {
            return Err(DomainError::Parse(
                "Unexpected folder rename response".into(),
            ));
        }
        Ok(())
    }

    #[cfg(all(
        feature = "local-mcp-preview",
        any(debug_assertions, feature = "local-mcp-direct", test)
    ))]
    pub(crate) async fn delete_folder(&self, remote_id: &str) -> DomainResult<()> {
        if remote_id
            .strip_prefix(LABEL_PREFIX)
            .is_none_or(|label| label.is_empty() || label.contains('/'))
        {
            return Err(DomainError::Validation(
                "Invalid remote folder identifier".into(),
            ));
        }
        let url = self.api_url("/reader/api/0/disable-tag");
        let response = self
            .request(reqwest::Method::POST, &url)?
            .header("Authorization", self.auth_header()?)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(format!("s={}", urlencoded(remote_id)))
            .send()
            .await
            .map_err(|error| self.map_request_error(error))
            .and_then(Self::ensure_success_response)?;
        if Self::read_text_response(response).await?.trim() != "OK" {
            return Err(DomainError::Parse(
                "Unexpected folder delete response".into(),
            ));
        }
        Ok(())
    }

    pub(crate) async fn authenticate_with_client_login(
        &mut self,
        credentials: &ProviderCredentials,
    ) -> Result<(), ClientLoginError> {
        let password = credentials
            .password
            .as_deref()
            .ok_or_else(|| DomainError::Auth("Password is required".into()))?;

        // The Email/username field is stored in token
        let username = credentials
            .token
            .as_deref()
            .ok_or_else(|| DomainError::Auth("Username is required".into()))?;

        let url = self.auth_url("/accounts/ClientLogin");
        let body = format!(
            "Email={}&Passwd={}",
            urlencoded(username),
            urlencoded(password)
        );

        let response = self
            .request(reqwest::Method::POST, &url)?
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|error| self.map_request_error(error))?;

        let credentials_rejected = response.status() == reqwest::StatusCode::UNAUTHORIZED
            && response
                .headers()
                .get("Google-Bad-Token")
                .is_some_and(|value| value == "true");
        let response = Self::ensure_success_response(response).map_err(|error| {
            if credentials_rejected {
                ClientLoginError::CredentialsRejected(error)
            } else {
                ClientLoginError::Other(error)
            }
        })?;
        let text = Self::read_text_response(response).await?;
        let auth_token = text
            .lines()
            .find_map(|line| line.strip_prefix("Auth="))
            .map(|s| s.to_string())
            .ok_or_else(|| DomainError::Auth("Auth token not found in response".into()))?;

        self.auth_token = Some(auth_token);
        self.fever_api_key = Some(super::super::fever::fever_api_key(username, password));
        Ok(())
    }

    pub(crate) async fn verify_api_access(&self) -> DomainResult<()> {
        self.get_folders_with_response_error()
            .await
            .map(|_| ())
            .map_err(GReaderResponseError::into_api_probe_error)
    }

    pub(in crate::infra::provider::greader) async fn push_mutations_impl(
        &self,
        mutations: &[Mutation],
    ) -> DomainResult<()> {
        let url = self.api_url("/reader/api/0/edit-tag");
        let auth = self.auth_header()?;

        for group in mutations.chunk_by(|left, right| edit_tag(left).0 == edit_tag(right).0) {
            for batch in group.chunks(EDIT_TAG_BATCH_SIZE) {
                let ((action, state), _) = edit_tag(&batch[0]);
                let mut body = String::new();
                for mutation in batch {
                    body.push_str("i=");
                    body.push_str(&urlencoded(edit_tag(mutation).1));
                    body.push('&');
                }
                body.push_str(action);
                body.push('=');
                body.push_str(&urlencoded(state));
                let response = self
                    .request(reqwest::Method::POST, &url)?
                    .header("Authorization", auth.clone())
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .body(body)
                    .send()
                    .await
                    .map_err(|error| self.map_request_error(error))
                    .and_then(Self::ensure_success_response)?;
                Self::read_text_response(response).await?;
            }
        }

        Ok(())
    }

    pub(in crate::infra::provider::greader) async fn delete_subscription_impl(
        &self,
        id: &FeedIdentifier,
    ) -> DomainResult<()> {
        let remote_id = match id {
            FeedIdentifier::Remote { remote_id } => remote_id,
            FeedIdentifier::Local { .. } => {
                return Err(DomainError::Validation(
                    "GReaderProvider does not support local feed identifiers".into(),
                ));
            }
        };

        let url = self.api_url("/reader/api/0/subscription/edit");
        let auth = self.auth_header()?;
        let body = format!("ac=unsubscribe&s={}", urlencoded(remote_id));

        let response = self
            .request(reqwest::Method::POST, &url)?
            .header("Authorization", auth)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|error| self.map_request_error(error))
            .and_then(Self::ensure_success_response)?;
        Self::read_text_response(response).await?;

        Ok(())
    }

    pub(in crate::infra::provider::greader) async fn edit_subscription_impl(
        &self,
        remote_id: &str,
        title: Option<&str>,
        add_folder_label: Option<&str>,
        remove_folder_label: Option<&str>,
    ) -> DomainResult<()> {
        if title.is_none() && add_folder_label.is_none() && remove_folder_label.is_none() {
            return Ok(());
        }

        let url = self.api_url("/reader/api/0/subscription/edit");
        let auth = self.auth_header()?;
        let mut body = format!("ac=edit&s={}", urlencoded(remote_id));
        if let Some(title) = title {
            body.push_str(&format!("&t={}", urlencoded(title)));
        }
        if let Some(folder_name) = add_folder_label {
            body.push_str(&format!(
                "&a={}{}",
                urlencoded(LABEL_PREFIX),
                urlencoded(folder_name)
            ));
        }
        if let Some(folder_name) = remove_folder_label {
            body.push_str(&format!(
                "&r={}{}",
                urlencoded(LABEL_PREFIX),
                urlencoded(folder_name)
            ));
        }

        let response = self
            .request(reqwest::Method::POST, &url)?
            .header("Authorization", auth)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
            .map_err(|error| self.map_request_error(error))
            .and_then(Self::ensure_success_response)?;
        Self::read_text_response(response).await?;

        Ok(())
    }
}
