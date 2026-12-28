import { cn } from "cn";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SETTINGS_DETAIL_MAX_WIDTH_CLASS } from "@/components/settings/shared/settings-surface";
import { FOCUSABLE_HEADING_CLASS_NAME } from "@/constants";
import { LabeledSelectRow } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { isMicrosoftStoreBuild } from "@/lib/release-notes";
import { useUiStore } from "@/stores/ui-store";
import { LocalMcpAccessSetting } from "./account-detail/local-mcp-access-setting";

export function McpSettings() {
  const { t } = useTranslation("settings");
  if (isMicrosoftStoreBuild()) {
    return (
      <SettingsContentLayout
        title={t("nav.mcp")}
        titleLayout="stacked-left"
        maxWidthClassName={SETTINGS_DETAIL_MAX_WIDTH_CLASS}
      >
        <div className="min-w-0 space-y-1.5">
          <h3
            data-settings-control="mcp-account"
            tabIndex={-1}
            className={cn(
              "font-sans text-(length:--font-size-sm) leading-[1.35] font-semibold text-foreground",
              FOCUSABLE_HEADING_CLASS_NAME,
            )}
          >
            {t("local_mcp.store_unsupported_heading")}
          </h3>
          <p className="text-sm leading-[1.5] text-foreground-soft">{t("local_mcp.store_unsupported_reason")}</p>
        </div>
      </SettingsContentLayout>
    );
  }
  return (
    <SettingsContentLayout
      title={t("nav.mcp")}
      titleLayout="stacked-left"
      maxWidthClassName={SETTINGS_DETAIL_MAX_WIDTH_CLASS}
      titleControlId="mcp-account"
    >
      <McpAccountSettings />
    </SettingsContentLayout>
  );
}

function McpAccountSettings() {
  const { t } = useTranslation("settings");
  const accounts = useAccounts();
  if (!accounts.data) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {accounts.isPending ? t("local_mcp.checking_accounts") : t("labels.accounts_failed")}
      </p>
    );
  }

  return (
    <McpAccountPicker
      items={accounts.data.filter(({ kind }) => kind === "FreshRss" || kind === "Local")}
      refreshFailed={accounts.isRefetchError}
    />
  );
}

function McpAccountPicker({ items, refreshFailed }: { items: readonly AccountDto[]; refreshFailed: boolean }) {
  const { t } = useTranslation("settings");
  const defaultId = useUiStore((state) => state.subscriptionsWorkspace?.accountId ?? state.selectedAccountId);
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === defaultId)?.id ?? items[0]?.id);
  const current = items.find(({ id }) => id === accountId);

  if (!items.length) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("local_mcp.freshrss")}
      </p>
    );
  }

  const options = items.map(({ id, name }) => ({ value: id, label: name }));
  if (!current) options.unshift({ value: "", label: t("local_mcp.pick_account") });

  return (
    <div className="min-w-0 space-y-4">
      {refreshFailed && <SettingsErrorCard message={t("local_mcp.accounts_refresh_failed")} />}
      {options.length === 1 && current && (
        <p className="text-sm text-foreground-soft">
          {t("labels.account")} <strong className="font-medium text-foreground">{current.name}</strong>
        </p>
      )}
      {options.length > 1 && (
        <LabeledSelectRow
          label={t("labels.account")}
          name="mcp-account"
          value={current?.id ?? ""}
          options={options}
          requireOptionPress
          onChange={(id) => {
            if (id) setAccountId(id);
          }}
        />
      )}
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
  const accountId = account.id;
  const freshRss = account.kind === "FreshRss";
  const canSync = freshRss && isValidRequiredHttpServerUrl(account.server_url ?? "");
  return <LocalMcpAccessSetting accountId={accountId} canSync={canSync} freshRss={freshRss} />;
}
