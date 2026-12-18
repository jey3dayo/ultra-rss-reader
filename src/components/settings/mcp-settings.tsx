import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSelectRow } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { isMicrosoftStoreBuild } from "@/lib/release-notes";
import { useUiStore } from "@/stores/ui-store";
import { LocalMcpAccessSetting } from "./account-detail/local-mcp-access-setting";
import { AgentInboxSection } from "./agent-inbox";

export function McpSettings() {
  const { t } = useTranslation("settings");
  return (
    <SettingsContentLayout title={t("nav.mcp")} titleLayout="stacked-left">
      <McpAccountSettings />
    </SettingsContentLayout>
  );
}

function McpAccountSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  if (!accounts.data) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
      </p>
    );
  }

  return <McpAccountPicker items={accounts.data} refreshFailed={accounts.isRefetchError} />;
}

function McpAccountPicker({ items, refreshFailed }: { items: readonly AccountDto[]; refreshFailed: boolean }) {
  const { t } = useTranslation("settings");
  const defaultId = useUiStore((state) => state.subscriptionsWorkspace?.accountId ?? state.selectedAccountId);
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === defaultId)?.id ?? items[0]?.id);
  const current = items.find(({ id }) => id === accountId);

  if (!items.length) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("labels.no_account")}
      </p>
    );
  }

  const options = items.map(({ id, name }) => ({ value: id, label: name }));
  if (!current) options.unshift({ value: "", label: t("local_mcp.pick_account") });

  return (
    <div className="min-w-0 space-y-4">
      {refreshFailed && <SettingsErrorCard message={t("local_mcp.accounts_refresh_failed")} />}
      <SettingsSection heading={t("local_mcp.target")} surface="flat">
        <LabeledSelectRow
          label={t("labels.account")}
          name="mcp-account"
          settingsControlId="mcp-account"
          value={current?.id ?? ""}
          options={options}
          requireOptionPress
          onChange={(id) => {
            if (id) setAccountId(id);
          }}
        />
      </SettingsSection>
      {current ? (
        <McpForAccount key={current.id} account={current} />
      ) : accountId ? (
        <p role="status" className="text-sm text-foreground-soft">
          {t("local_mcp.account_removed")}
        </p>
      ) : null}
    </div>
  );
}

function McpForAccount({ account }: { account: AccountDto }) {
  const { t } = useTranslation("settings");
  if (account.kind !== "FreshRss") {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("local_mcp.freshrss")}
      </p>
    );
  }
  if (!isValidRequiredHttpServerUrl(account.server_url?.trim() ?? "")) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("tag_sync.server_url_required")}
      </p>
    );
  }
  return (
    <>
      <AgentInboxSection accountId={account.id} />
      {isMicrosoftStoreBuild() ? (
        <p role="status" className="text-sm text-foreground-soft">
          {t("local_mcp.unsupported")}
        </p>
      ) : (
        <LocalMcpAccessSetting accountId={account.id} />
      )}
    </>
  );
}
