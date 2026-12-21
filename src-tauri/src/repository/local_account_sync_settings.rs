use crate::domain::error::DomainResult;
use crate::domain::local_account_sync::{LocalSyncAccountId, LocalSyncDeviceId};
use crate::domain::types::AccountId;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalAccountSyncSettings {
    pub account_id: AccountId,
    pub sync_folder_path: String,
    pub sync_account_id: LocalSyncAccountId,
    pub device_id: LocalSyncDeviceId,
    pub enabled: bool,
    pub last_export_digest: Option<String>,
}

pub trait LocalAccountSyncSettingsRepository {
    fn find_by_account_id(
        &self,
        account_id: &AccountId,
    ) -> DomainResult<Option<LocalAccountSyncSettings>>;

    fn save(&self, settings: &LocalAccountSyncSettings) -> DomainResult<()>;

    fn load_export_snapshot(
        &self,
        account_id: &AccountId,
        settings: &LocalAccountSyncSettings,
    ) -> DomainResult<Option<String>>;

    fn save_export_snapshot(
        &self,
        account_id: &AccountId,
        settings: &LocalAccountSyncSettings,
        digest: &str,
        snapshot: &str,
    ) -> DomainResult<()>;

    fn load_last_sync_at(&self, account_id: &AccountId) -> DomainResult<Option<String>>;

    fn mark_synced(&self, account_id: &AccountId) -> DomainResult<()>;
}
