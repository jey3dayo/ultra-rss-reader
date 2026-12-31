import type { AccountSyncStatusDto, DatabaseInfoDto } from "@/api/tauri-commands";
import type { InvokableCommandName } from "@/api/tauri-commands/command-names";
import type { ValidatedMockTauriCommandArgs } from "./tauri-types";

export const mockPlatformInfo = {
  kind: "windows",
  manual_update_check_available: true,
  capabilities: {
    supports_reading_list: false,
    supports_background_browser_open: false,
    supports_runtime_window_icon_replacement: true,
    supports_native_browser_navigation: true,
    uses_dev_file_credentials: false,
  },
};

export function mockTauriRuntimeCommand(cmd: InvokableCommandName, args: ValidatedMockTauriCommandArgs): unknown {
  switch (cmd) {
    case "get_sync_state":
      return false;
    case "get_account_sync_status":
      return {
        last_success_at: null,
        last_error: null,
        error_count: 0,
        next_retry_at: null,
        waiting_for_credential_access: false,
      } satisfies AccountSyncStatusDto;
    case "open_in_browser":
    case "plugin:opener|open_url":
    case "open_log_dir":
    case "open_sync_folder":
    case "record_notification_history_entry":
    case "record_read_diagnostics_batch":
    case "backup_database":
      return null;
    case "list_notification_history":
      return [];
    case "clear_notification_history":
      return null;
    case "reset_oversized_dev_credentials_store":
      return false;
    case "get_credential_storage":
      return { storage: "os_keychain", configurable: true };
    case "set_credential_storage":
      return { storage: args.storage, configurable: true };
    case "plugin:event|listen":
      return 1;
    case "plugin:event|unlisten":
      return null;
    case "get_platform_info":
      return structuredClone(mockPlatformInfo);
    case "get_database_info":
      return {
        db_size_bytes: 1024,
        wal_size_bytes: 256,
        shm_size_bytes: 0,
        total_size_bytes: 1280,
      } satisfies DatabaseInfoDto;
    case "get_dev_runtime_options":
      return {
        dev_intent: null,
        dev_web_url: null,
        dev_window_width: null,
        dev_window_height: null,
      };
    case "check_browser_embed_support":
      return true;
    case "create_or_update_browser_webview":
      return {
        url: args.url,
        can_go_back: false,
        can_go_forward: false,
        is_loading: true,
        load_generation: 1,
      };
    case "set_browser_webview_bounds":
      return null;
    case "focus_browser_webview":
      return null;
    case "get_browser_webview_current_url":
      return "https://example.com/article";
    case "go_back_browser_webview":
    case "go_forward_browser_webview":
    case "reload_browser_webview":
      return {
        url: "https://example.com/article",
        can_go_back: false,
        can_go_forward: false,
        is_loading: false,
        load_generation: 1,
      };
    case "close_browser_webview":
      return null;
    case "trigger_sync":
    case "trigger_startup_sync":
    case "trigger_sync_account":
    case "trigger_sync_feed":
      return {
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [],
      };
    case "trigger_automatic_sync":
      return {
        synced: false,
        total: 0,
        succeeded: 0,
        failed: [],
        warnings: [],
      };
    case "trigger_wake_sync":
      return [];
    case "check_for_update":
      return null;
    case "get_release_history":
      return { releases: [], has_more: false };
    case "get_release_notes":
      return { body: null };
    case "plugin:window|set_always_on_top":
    case "plugin:window|set_badge_count":
    case "plugin:window|set_icon":
      return null;
    case "plugin:window|is_always_on_top":
      return false;
    default:
      throw new Error(`Unhandled Tauri mock command: ${cmd}`);
  }
}
