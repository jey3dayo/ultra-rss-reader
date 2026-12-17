import { Result } from "@praha/byethrow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import { getLocalMcpAccess, setLocalMcpAccess } from "@/api/tauri-commands/feed-tag-sync";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSwitchRow } from "@/design-system";

const queryRoot = createSchemaVersionedQueryKey("localMcpAccess");

export function LocalMcpAccessSetting({ accountId }: { accountId: string }) {
  const { t } = useTranslation("settings");
  const client = useQueryClient();
  const queryKey = [...queryRoot, accountId] as const;
  const configuration = useQuery({
    queryKey,
    queryFn: async () => Result.unwrap(await getLocalMcpAccess(accountId)),
  });
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => Result.unwrap(await setLocalMcpAccess(accountId, enabled)),
    onSuccess: async (status) => {
      client.setQueryData(queryKey, status);
      await client.invalidateQueries({ queryKey: queryRoot });
    },
  });

  const status = configuration.data;
  if (!status || status === "unsupported") return null;
  return (
    <SettingsSection
      heading={t("local_mcp.heading")}
      note={t("local_mcp.note")}
      surface="flat"
      className="mb-6 sm:mb-7"
    >
      {mutation.isError && <SettingsErrorCard message={t("local_mcp.error")} />}
      {status === "other_account" && <p className="text-sm text-foreground-soft">{t("local_mcp.other_account")}</p>}
      <LabeledSwitchRow
        label={t("local_mcp.access")}
        checked={status === "enabled"}
        disabled={mutation.isPending || status === "blocked" || status === "other_account"}
        onChange={(enabled) => mutation.mutate(enabled)}
      />
    </SettingsSection>
  );
}
