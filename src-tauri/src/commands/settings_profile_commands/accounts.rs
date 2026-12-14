use crate::domain::account::Account;

use super::SettingsProfileAccount;

pub(super) fn account_to_profile_account(account: Account) -> SettingsProfileAccount {
    SettingsProfileAccount {
        source_id: account.id.0,
        kind: account.kind,
        name: account.name,
        server_url: account.server_url,
        username: account.username,
        sync_interval_secs: account.sync_interval_secs,
        sync_on_startup: account.sync_on_startup,
        sync_on_wake: account.sync_on_wake,
        sync_enabled: account.sync_enabled,
        keep_read_items_days: account.keep_read_items_days,
    }
}
