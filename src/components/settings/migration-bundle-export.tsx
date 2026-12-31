import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { LabeledControlRow, LabeledSelectRow, SurfaceCard } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { hasTauriRuntime } from "@/lib/window/window-chrome";
import { useMigrationBundleExport } from "./hooks/use-migration-bundle-export";

type EmptyMessageKey =
  "common:loading" | "labels.accounts_failed" | "migrationBundle.no_target" | "migrationBundle.empty";

function resolveEmptyMessageKey(isPending: boolean, isError: boolean, hasFreshRss: boolean): EmptyMessageKey {
  if (isPending) return "common:loading";
  if (isError) return "labels.accounts_failed";
  return hasFreshRss ? "migrationBundle.no_target" : "migrationBundle.empty";
}

export function MigrationBundleExport() {
  const { t } = useTranslation(["settings", "common"]);
  const accounts = useAccounts();
  const items =
    accounts.data?.filter(
      ({ kind, server_url, username }) =>
        kind === "Local" || (kind === "FreshRss" && isValidRequiredHttpServerUrl(server_url ?? "") && username?.trim()),
    ) ?? [];
  const [selected, setSelected] = useState<string>();
  const account = items.find(({ id }) => id === selected) ?? items[0];
  const { state, pending, run, clear } = useMigrationBundleExport();
  if (!hasTauriRuntime()) {
    return <p className="text-sm text-foreground-soft">{t("migrationBundle.desktop")}</p>;
  }
  if (!account) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t(
          resolveEmptyMessageKey(
            accounts.isPending,
            accounts.isError,
            accounts.data?.some(({ kind }) => kind === "FreshRss") ?? false,
          ),
        )}
      </p>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      {items.length > 1 ? (
        <LabeledSelectRow
          label={t("migrationBundle.account")}
          name="migration-account"
          settingsControlId="migration-account"
          disabled={pending}
          options={items.map(({ id, name }) => ({ value: id, label: name }))}
          value={account.id}
          onChange={(id) => {
            setSelected(id);
            clear();
          }}
        />
      ) : (
        <p className="text-sm text-foreground-soft">
          {t("migrationBundle.account")} <strong className="font-medium text-foreground">{account.name}</strong>
        </p>
      )}
      <LabeledControlRow
        label={t("migrationBundle.title")}
        description={
          <>
            {t("migrationBundle.description")}
            <span className="mt-1 block">{t("migrationBundle.privacy")}</span>
          </>
        }
        className="lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 [&>div:last-child]:lg:justify-end"
      >
        {({ descriptionId }) => (
          <SettingsLoadingActionButton
            aria-describedby={descriptionId}
            size="standalone"
            loading={pending}
            loadingLabel={t("data.settings_profile_exporting")}
            onClick={() => void run(account.id)}
          >
            {t("migrationBundle.action")}
          </SettingsLoadingActionButton>
        )}
      </LabeledControlRow>
      {state.status === "error" && state.accountId === account.id && (
        <SurfaceCard variant="info" tone="danger" padding="compact" role="alert">
          <p className="text-sm">{state.message}</p>
        </SurfaceCard>
      )}
      {state.status === "complete" && state.accountId === account.id && (
        <p role="status" className="wrap-anywhere text-sm text-foreground-soft">
          {state.message}
        </p>
      )}
    </div>
  );
}
