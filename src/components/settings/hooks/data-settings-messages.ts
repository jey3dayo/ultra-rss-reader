import type { TFunction } from "i18next";
import type { SettingsProfileImportResult } from "@/api/schemas";
import type { AppError } from "@/api/tauri-commands";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";

export const SETTINGS_PROFILE_EXPORT_FILENAME = "ultra-rss-reader-settings-profile.json";

export function buildSettingsProfileImportSuccessMessage(
  t: TFunction<"settings">,
  result: SettingsProfileImportResult,
): string {
  return t("data.settings_profile_import_success", {
    accountsCreated: result.accounts_created,
    accountsUpdated: result.accounts_updated,
    preferencesImported: result.preferences_imported,
    preferencesSkipped: result.preferences_skipped,
    tagsCreated: result.tags_created,
    tagsUpdated: result.tags_updated,
    muteKeywordsCreated: result.mute_keywords_created,
    muteKeywordsSkipped: result.mute_keywords_skipped,
  });
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function getUserFacingAppErrorMessage(error: AppError): string {
  return localizeUserVisibleAppErrorMessage(error.message);
}
