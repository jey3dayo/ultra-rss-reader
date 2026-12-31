import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { LabeledSwitchRow } from "@/design-system";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { copyMcpClientSettings } from "../lib/mcp-client-settings";
import { McpAccessView } from "../mcp-access-view";
import { LocalMcpAccessFailure } from "../shared/local-mcp-access-failure";

type Access = ReturnType<typeof useLocalMcpAccess>;
type Props = { accountId: string; canSync?: boolean; freshRss?: boolean };
const switchRow = "grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 lg:grid-cols-[minmax(0,1fr)_auto]";

export function LocalMcpAccessSetting({ accountId, canSync = true, freshRss = false }: Props) {
  const { t } = useTranslation("settings");
  const access = useLocalMcpAccess(accountId);
  const { status, statusFailed, statusFetching, retry } = access;
  return (
    <div className="min-w-0 space-y-2 text-sm text-foreground-soft">
      {!status && !statusFailed && <p role="status">{t("local_mcp.checking")}</p>}
      {statusFailed && <LocalMcpAccessFailure retrying={statusFetching} retry={retry} />}
      <LegacyInboxHint access={access} />
      {status === "unsupported" ? (
        <p>{t("local_mcp.unsupported")}</p>
      ) : (
        status && (
          <>
            <ReadPermission access={access} />
            <OrganizationPermission access={access} freshRss={freshRss} canSync={canSync} />
            {!statusFailed && <McpConnection accountId={accountId} access={access} />}
          </>
        )
      )}
    </div>
  );
}

function LegacyInboxHint({ access }: { access: Access }) {
  const { t } = useTranslation("settings");
  if (!access.legacyInboxOnly) return null;
  const hintKey =
    !access.readGranted && !access.organizationGranted
      ? "local_mcp.legacy_inbox_hint"
      : access.readGranted && !access.organizationGranted
        ? "local_mcp.legacy_inbox_hint_read_only"
        : !access.readGranted && access.organizationGranted
          ? "local_mcp.legacy_inbox_hint_organize_only"
          : null;
  if (!hintKey) return null;
  return (
    <p role="note">
      {t(hintKey, {
        read: t("local_mcp.standalone"),
        organize: t("local_mcp.organization"),
      })}
    </p>
  );
}

function ReadPermission({ access }: { access: Access }) {
  const { t } = useTranslation("settings");
  const { status, command, readGranted, grant, statusFailed } = access;
  return (
    <>
      <LabeledSwitchRow
        label={t("local_mcp.standalone")}
        rowClassName={switchRow}
        checked={readGranted}
        disabled={grant.isPending || (!readGranted && (statusFailed || status === "blocked" || !command))}
        onChange={(enabled) => grant.mutate({ permission: "read", enabled })}
      />
      <ul className="list-disc space-y-1 ps-5">
        <li>{t("local_mcp.read_tools")}</li>
        <li>{t("local_mcp.read_labels")}</li>
        <li>{t("local_mcp.read_starred_and_mutes")}</li>
      </ul>
      {grant.isError && grant.variables.permission === "read" && (
        <SettingsErrorCard message={t("local_mcp.change_failed")} />
      )}
      {!statusFailed && !readGranted && access.organizationGranted && <p>{t("local_mcp.organization_reads")}</p>}
    </>
  );
}

type OrganizationScopeKey =
  | "local_mcp.organization_read_local"
  | "local_mcp.organization_read"
  | "local_mcp.manage_labels"
  | "local_mcp.manage_folders_local"
  | "local_mcp.manage_folders_remote"
  | "local_mcp.manage_folders_requires_url"
  | "local_mcp.manage_subscriptions_local"
  | "local_mcp.manage_subscriptions_remote"
  | "local_mcp.manage_subscriptions_requires_url"
  | "local_mcp.manage_mute_keywords";

function resolveOrganizationScopeKeys({
  freshRss,
  canSync,
  showReadScope,
}: {
  freshRss: boolean;
  canSync: boolean;
  showReadScope: boolean;
}): OrganizationScopeKey[] {
  const folderScope: OrganizationScopeKey = !freshRss
    ? "local_mcp.manage_folders_local"
    : canSync
      ? "local_mcp.manage_folders_remote"
      : "local_mcp.manage_folders_requires_url";
  const subscriptionScope: OrganizationScopeKey = !freshRss
    ? "local_mcp.manage_subscriptions_local"
    : canSync
      ? "local_mcp.manage_subscriptions_remote"
      : "local_mcp.manage_subscriptions_requires_url";
  const readScope: OrganizationScopeKey[] = showReadScope
    ? [freshRss ? "local_mcp.organization_read_local" : "local_mcp.organization_read"]
    : [];
  return [...readScope, "local_mcp.manage_labels", folderScope, subscriptionScope, "local_mcp.manage_mute_keywords"];
}

function OrganizationPermission({
  access,
  freshRss,
  canSync,
}: {
  access: Access;
  freshRss: boolean;
  canSync: boolean;
}) {
  const { t } = useTranslation("settings");
  const { organizationStatus, organizationGranted, command, grant, statusFailed } = access;
  if (!organizationStatus || organizationStatus === "unsupported") return null;
  const scopeKeys = resolveOrganizationScopeKeys({
    freshRss,
    canSync,
    showReadScope: freshRss || !access.readGranted,
  });
  return (
    <div className="space-y-2 pt-2">
      <LabeledSwitchRow
        label={t("local_mcp.organization")}
        rowClassName={switchRow}
        checked={organizationGranted}
        disabled={
          grant.isPending || (!organizationGranted && (statusFailed || organizationStatus === "blocked" || !command))
        }
        onChange={(enabled) => grant.mutate({ permission: "organization", enabled })}
      />
      {organizationStatus === "blocked" ? (
        <p>{t("local_mcp.organization_blocked")}</p>
      ) : (
        <ul className="list-disc space-y-1 ps-5">
          {scopeKeys.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      )}
      {grant.isError && grant.variables.permission === "organization" && (
        <SettingsErrorCard message={t("local_mcp.organization_failed")} />
      )}
    </div>
  );
}

function McpConnection({ accountId, access }: { accountId: string; access: Access }) {
  const { t } = useTranslation("settings");
  const { status, command, readGranted, organizationGranted, grant } = access;
  if (status === "blocked") return <p>{t("local_mcp.blocked")}</p>;
  return (
    <>
      {!command && <p>{t("local_mcp.missing")}</p>}
      {status === "unavailable" && (
        <>
          <SettingsErrorCard message={t("local_mcp.unavailable")} />
          {(readGranted || organizationGranted) && (
            <SettingsActionButton
              disabled={grant.isPending}
              onClick={() => grant.mutate({ permission: organizationGranted ? "organization" : "read", enabled: true })}
            >
              {t("local_mcp.retry")}
            </SettingsActionButton>
          )}
        </>
      )}
      {status === "enabled" && command && (
        <McpAccessView
          accountId={accountId}
          command={command}
          clientArgs={access.clientArgs}
          copy={copyMcpClientSettings}
        />
      )}
    </>
  );
}
