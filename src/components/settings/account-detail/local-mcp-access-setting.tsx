import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { LabeledSwitchRow } from "@/design-system";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { AgentInboxSection } from "../agent-inbox";
import { copyMcpClientSettings } from "../lib/mcp-client-settings";
import { McpAccessView } from "../mcp-access-view";

type Access = ReturnType<typeof useLocalMcpAccess>;
type Props = { accountId: string; canSync?: boolean; freshRss?: boolean };
const switchRow = "grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 lg:grid-cols-[minmax(0,1fr)_auto]";

export function LocalMcpAccessSetting({ accountId, canSync = true, freshRss = false }: Props) {
  const { t } = useTranslation("settings");
  const access = useLocalMcpAccess(accountId);
  const { status, writeStatus, statusFailed, statusFetching, retry } = access;
  return (
    <>
      <div className="min-w-0 space-y-2 text-sm text-foreground-soft">
        {!status && !statusFailed && <p role="status">{t("local_mcp.checking")}</p>}
        {statusFailed && (
          <>
            <SettingsErrorCard message={t("local_mcp.check_failed")} />
            <SettingsActionButton disabled={statusFetching} onClick={() => void retry()}>
              {t("local_mcp.retry")}
            </SettingsActionButton>
          </>
        )}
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
      {canSync && (
        <AgentInboxSection
          accountId={accountId}
          mcpSupport={
            statusFailed || !writeStatus ? "checking" : writeStatus === "unsupported" ? "unsupported" : "supported"
          }
          unavailable={!statusFailed && writeStatus === "unavailable"}
        />
      )}
    </>
  );
}

function ReadPermission({ access }: { access: Access }) {
  const { t } = useTranslation("settings");
  const { status, writeStatus, command, readGranted, grant, statusFailed } = access;
  const sharedScope = !access.organizationGranted && (writeStatus === "enabled" || writeStatus === "unavailable");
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
        <li>{t(sharedScope ? "local_mcp.read_shared_tools" : "local_mcp.read_tools")}</li>
        <li>{t(sharedScope ? "local_mcp.read_shared_labels" : "local_mcp.read_labels")}</li>
      </ul>
      {grant.isError && grant.variables.permission === "read" && (
        <SettingsErrorCard message={t("local_mcp.change_failed")} />
      )}
      {!statusFailed && !readGranted && access.organizationGranted && <p>{t("local_mcp.organization_reads")}</p>}
    </>
  );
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
  const showReadScope = freshRss || !access.readGranted;
  const moveScope = !freshRss ? "local_mcp.move" : canSync ? "local_mcp.move_remote" : "local_mcp.move_requires_url";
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
          {showReadScope && (
            <li>{t(freshRss ? "local_mcp.organization_read_local" : "local_mcp.organization_read")}</li>
          )}
          <li>{t("local_mcp.write_tools")}</li>
          <li>{t("local_mcp.edit_assignments")}</li>
          <li>{t("local_mcp.list_folders")}</li>
          <li>{t(moveScope)}</li>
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
  const { status, writeStatus, command, readGranted, organizationGranted, grant } = access;
  if (status === "blocked") return <p>{t("local_mcp.blocked")}</p>;
  return (
    <>
      {writeStatus === "enabled" && !readGranted && !organizationGranted && <p>{t("local_mcp.inbox_active")}</p>}
      {!command && <p>{t("local_mcp.missing")}</p>}
      {status === "unavailable" && (
        <>
          <SettingsErrorCard message={t("local_mcp.unavailable")} />
          {(readGranted || organizationGranted) && writeStatus !== "unavailable" && (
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
