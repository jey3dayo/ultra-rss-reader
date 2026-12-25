import { KeyRound, TriangleAlert } from "lucide-react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { NavRowButton } from "@/design-system";
import { useAccountSyncStatuses } from "@/hooks/use-account-sync-statuses";
import { useFeedTagSyncGlobalWarning, useFeedTagSyncWarningAccountIds } from "@/stores/feed-tag-sync-warning-store";
import { useUiStore } from "@/stores/ui-store";
import { type AccountSwitcherProps, AccountSwitcherView } from "./account-switcher-view";
import { useAccountCredentialAccessCheck } from "./hooks/sidebar/use-account-credential-access-check";

export type SidebarAccountSectionProps = AccountSwitcherProps & {
  containerRef: RefObject<HTMLDivElement | null>;
};

export function SidebarAccountSection({
  containerRef,
  title,
  lastSyncedLabel,
  accounts,
  accountStatusLabels,
  selectedAccountId,
  isExpanded,
  menuId,
  menuLabel,
  triggerRef,
  itemRefs,
  onToggle,
  onSelectAccount,
  onClose,
  renderContextMenu,
}: SidebarAccountSectionProps) {
  const { t } = useTranslation("sidebar");
  const statuses = useAccountSyncStatuses(accounts);
  const warningAccountIds = useFeedTagSyncWarningAccountIds();
  const globalWarning = useFeedTagSyncGlobalWarning();
  const globalWarningTitle = t("feed_tag_sync_global_warning_title");
  const globalWarningDescription = t("feed_tag_sync_global_warning_description");
  const { checkConnection, isChecking } = useAccountCredentialAccessCheck();
  return (
    <div ref={containerRef}>
      <AccountSwitcherView
        title={title}
        lastSyncedLabel={lastSyncedLabel}
        accounts={accounts}
        accountStatusLabels={accountStatusLabels}
        selectedAccountId={selectedAccountId}
        isExpanded={isExpanded}
        menuId={menuId}
        menuLabel={menuLabel}
        triggerRef={triggerRef}
        itemRefs={itemRefs}
        onToggle={onToggle}
        onSelectAccount={onSelectAccount}
        onClose={onClose}
        renderContextMenu={renderContextMenu}
      />
      {accounts
        .filter((account) => statuses[account.id]?.waiting_for_credential_access)
        .map((account) => {
          const checking = isChecking(account.id);
          const title = t("account_connection_attention", { account: account.name });
          const description = t(checking ? "account_connection_checking" : "account_connection_check_prompt");
          return (
            <div className="px-3 pb-2" key={account.id}>
              <NavRowButton
                tone="sidebar"
                title={title}
                description={description}
                leading={<KeyRound aria-hidden="true" className="size-4" />}
                onClick={() => void checkConnection(account)}
                disabled={checking}
                aria-busy={checking}
                aria-label={`${title} — ${description}`}
                className="min-h-11 items-center gap-2 text-sm"
              />
            </div>
          );
        })}
      {globalWarning ? (
        <div className="px-3 pb-2">
          <NavRowButton
            tone="sidebar"
            title={globalWarningTitle}
            description={globalWarningDescription}
            leading={<TriangleAlert aria-hidden="true" className="size-4 text-state-warning-foreground" />}
            onClick={() => useUiStore.getState().openSettings("sync")}
            aria-label={`${globalWarningTitle} — ${globalWarningDescription}`}
            className="min-h-11 items-center gap-2 text-sm"
          />
        </div>
      ) : null}
      {accounts
        .filter((account) => warningAccountIds.has(account.id))
        .map((account) => {
          const title = t("feed_tag_sync_warning_title", { account: account.name });
          const description = t("feed_tag_sync_warning_description");
          return (
            <div className="px-3 pb-2" key={`feed-tag-sync-warning-${account.id}`}>
              <NavRowButton
                tone="sidebar"
                title={title}
                description={description}
                leading={<TriangleAlert aria-hidden="true" className="size-4 text-state-warning-foreground" />}
                onClick={() => useUiStore.getState().openSettings("sync", account.id)}
                aria-label={`${title} — ${description}`}
                className="min-h-11 items-center gap-2 text-sm"
              />
            </div>
          );
        })}
    </div>
  );
}
