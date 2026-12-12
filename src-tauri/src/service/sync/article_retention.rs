use std::sync::Mutex;

use tracing::warn;

use crate::domain::account::Account;
use crate::domain::error::{DomainError, DomainResult};
use crate::infra::db::connection::DbManager;
use crate::infra::db::sqlite_account::SqliteAccountRepository;
use crate::infra::db::sqlite_article::SqliteArticleRepository;
use crate::repository::account::AccountRepository;
use crate::repository::article::ArticleMaintenanceRepository;

pub fn purge_old_articles(db: &Mutex<DbManager>) {
    let accounts = match load_accounts_for_purge(db) {
        Ok(a) => a,
        Err(e) => {
            warn!("Failed to load accounts for purge: {e}");
            return;
        }
    };

    for account in &accounts {
        if account.keep_read_items_days <= 0 {
            continue;
        }
        let cutoff = chrono::Utc::now() - chrono::Duration::days(account.keep_read_items_days);
        match db.lock() {
            Ok(g) => {
                let repo = SqliteArticleRepository::new(g.writer());
                match repo.purge_old_read(&account.id, cutoff) {
                    Ok(n) if n > 0 => {
                        tracing::info!(
                            account_id = %account.id.as_ref(),
                            count = n,
                            "Purged old read articles for account"
                        );
                    }
                    Ok(_) => {}
                    Err(e) => {
                        warn!(
                            account_id = %account.id.as_ref(),
                            "Failed to purge articles for account: {e}"
                        );
                    }
                }
            }
            Err(e) => {
                tracing::error!("Database mutex poisoned: {e}");
                warn!("Lock error during purge: {e}");
            }
        }
    }
}

fn load_accounts_for_purge(db: &Mutex<DbManager>) -> DomainResult<Vec<Account>> {
    let guard = db.lock().map_err(|error| {
        tracing::error!("Database mutex poisoned: {error}");
        DomainError::Persistence(format!("Lock error: {error}"))
    })?;
    SqliteAccountRepository::new(guard.reader()).find_all()
}
