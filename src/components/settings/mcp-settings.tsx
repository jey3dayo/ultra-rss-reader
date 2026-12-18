import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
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
  const defaultId = useUiStore((state) => state.subscriptionsWorkspace?.accountId ?? state.selectedAccountId);
  const [accountId, setAccountId] = useState<string | null>(null);
  const items = accounts.data ?? [];
  const current = items.find(({ id }) => id === (accountId ?? defaultId)) ?? items[0];
  if (accounts.isError || !current) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {accounts.isPending ? tc("loading") : t(accounts.isError ? "labels.accounts_failed" : "labels.no_account")}
      </p>
    );
  }
  return (
    <div className="min-w-0 space-y-4">
      <SettingsSection heading={t("local_mcp.target")} surface="flat">
        <LabeledSelectRow
          label={t("labels.account")}
          name="mcp-account"
          settingsControlId="mcp-account"
          value={current.id}
          options={items.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={setAccountId}
        />
      </SettingsSection>
      {current.kind !== "FreshRss" ? (
        <p role="status" className="text-sm text-foreground-soft">
          {t("local_mcp.freshrss")}
        </p>
      ) : !isValidRequiredHttpServerUrl(current.server_url?.trim() ?? "") ? (
        <p role="status" className="text-sm text-foreground-soft">
          {t("tag_sync.server_url_required")}
        </p>
      ) : (
        <>
          <AgentInboxSection key={`inbox-${current.id}`} accountId={current.id} />
          {isMicrosoftStoreBuild() ? (
            <p role="status" className="text-sm text-foreground-soft">
              {t("local_mcp.unsupported")}
            </p>
          ) : (
            <LocalMcpAccessSetting key={current.id} accountId={current.id} />
          )}
        </>
      )}
    </div>
  );
}
