import { Result } from "@praha/byethrow";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { exportMigrationBundle } from "@/api/tauri-commands";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";

type ExportState =
  { status: "idle" | "pending" } | { status: "error" | "complete"; accountId: string; message: string };

export function useMigrationBundleExport() {
  const { t } = useTranslation(["settings", "common"]);
  const [state, setState] = useState<ExportState>({ status: "idle" });
  const busy = useRef(false);
  const pending = state.status === "pending";
  useRegisterSettingsDirtyState({
    owner: "migration-bundle",
    dirty: false,
    pending,
    blockingReason: pending ? "migration-bundle-pending" : null,
  });

  async function run(accountId: string) {
    if (busy.current) return;
    busy.current = true;
    setState({ status: "pending" });
    try {
      const result = Result.pipe(
        await exportMigrationBundle(accountId),
        Result.inspectError(({ type, kind }) => console.error("Migration export failed", { type, kind })),
      );
      if (Result.isFailure(result)) {
        let message = t("migrationBundle.failed");
        switch (result.error.kind) {
          case "migration_bundle_cleanup_failed":
            message = t("migrationBundle.cleanupFailed");
            break;
          case "database_locked":
            message = t("common:errors.database_locked");
            break;
          case "invalid_feed_tag_transfer_target":
            message = t("migrationBundle.invalid_target");
            break;
        }
        setState({ status: "error", accountId, message });
        return;
      }
      const summary = result.value;
      const message = summary
        ? t("migrationBundle.success", { folder: summary.folder })
        : t("migrationBundle.cancelled");
      const skipped = summary?.omitted ? t("feed_tag_file.omitted", { count: summary.omitted }) : "";
      setState({ status: "complete", accountId, message: message + skipped });
    } catch {
      console.error("Migration export failed", { type: "exception" });
      setState({ status: "error", accountId, message: t("migrationBundle.failed") });
    } finally {
      busy.current = false;
    }
  }

  return { state, pending, run, clear: () => setState({ status: "idle" }) };
}
