import { Result } from "@praha/byethrow";
import { type QueryClient, skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import i18n from "i18next";
import { useEffect } from "react";
import type { FeedTagSyncSetting } from "@/api/schemas";
import { parseAppErrorOrNull } from "@/api/schemas/error";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import { type AccountDto, recordNotificationHistoryEntry } from "@/api/tauri-commands";
import {
  configureFeedTagSync,
  getFeedTagSync,
  getLocalMcpAccess,
  runFeedTagSync,
  setLocalMcpOrganizationAccess,
  setLocalMcpReadAccess,
} from "@/api/tauri-commands/feed-tag-sync";
import { APP_EVENTS } from "@/constants/events";
import {
  getQueryKeyRootName,
  invalidateDeleteFeedQueries,
  invalidateFeedFolderMoveQueries,
  invalidateQueryKeysLogOnly,
  queryKeys,
} from "@/lib/query/query-invalidation";
import { attachTauriListeners, listenTauriEvent } from "@/lib/runtime/tauri-event-listeners";
import { truncateNotificationHistoryText } from "@/lib/ui/notification-history";
import { useFeedTagSyncWarningStore } from "@/stores/feed-tag-sync-warning-store";

const root = createSchemaVersionedQueryKey("feedTagSync");
const statusKey = (accountId: string) => [...root, accountId] as const;
const configurationFailureKey = (accountId: string) => [...root, "configurationFailure", accountId] as const;
const inboxNoticeKey = (accountId: string) => [...root, "inboxNotice", accountId] as const;
const noticeKey = (accountId: string) => [...root, "notice", accountId] as const;

async function refreshTags(client: QueryClient, accountId: string) {
  const keys = [queryKeys.feedTags.byAccount(accountId), [...queryKeys.feedTagged.root, accountId]];
  await Promise.all(
    keys.map(async (queryKey) => {
      await client.cancelQueries({ queryKey });
      await client.invalidateQueries({ queryKey });
    }),
  );
}

async function refreshLocalMcpAccess(client: QueryClient) {
  const filter = { queryKey: queryKeys.localMcpAccess.root };
  await client.cancelQueries(filter);
  await client.invalidateQueries(filter);
}

type ConfigurationFailure = { action: FeedTagSyncSetting["action"]; reason: Notice } | null;

type Notice =
  | "limit"
  | "unsupported_folder"
  | "download_pending"
  | "unavailable"
  | "unconfirmed"
  | "folder_unavailable"
  | "incomplete_history"
  | null;

function recordFeedTagSyncWarningHistory(client: QueryClient, accountId: string) {
  const accountName =
    client.getQueryData<AccountDto[]>(queryKeys.accounts.root)?.find((account) => account.id === accountId)?.name ??
    null;
  const message = accountName
    ? i18n.t("sidebar:feed_tag_sync_warning_title", { account: accountName })
    : i18n.t("sidebar:feed_tag_sync_warning_history");
  void recordNotificationHistoryEntry({
    severity: "warning",
    message: truncateNotificationHistoryText(message, 2000),
    ...(accountName ? { accountName: truncateNotificationHistoryText(accountName, 200) } : {}),
  })
    .then((result) => {
      if (Result.isFailure(result)) {
        console.error("Failed to record feed tag sync notification history:", Result.unwrapError(result));
        return;
      }
      void invalidateQueryKeysLogOnly(client, [queryKeys.notificationHistory.root]);
    })
    .catch((error: unknown) => {
      console.error("Failed to record feed tag sync notification history:", error);
    });
}

function applyFeedTagSyncWarning(client: QueryClient, accountId: string, failed: boolean) {
  const warnings = useFeedTagSyncWarningStore.getState();
  if (!failed) {
    warnings.resolve(accountId);
    return;
  }
  if (warnings.markUnresolved(accountId)) {
    recordFeedTagSyncWarningHistory(client, accountId);
  }
}

function folderNotice(error: unknown): Notice {
  switch (parseAppErrorOrNull(error)?.kind) {
    case "feed_tag_sync_limit":
      return "limit";
    case "feed_tag_sync_download_pending":
      return "download_pending";
    case "feed_tag_sync_unsupported_folder":
      return "unsupported_folder";
    case "feed_tag_sync_folder_unavailable":
      return "folder_unavailable";
    case "feed_tag_sync_incomplete_history":
      return "incomplete_history";
    default:
      return null;
  }
}

function isInboxConfigurationAction(action: FeedTagSyncSetting["action"] | undefined) {
  return action === "enable_inbox" || action === "disable_inbox";
}

function separateConfigurationFailures(failure: ConfigurationFailure | undefined) {
  const inboxConfigurationFailed = isInboxConfigurationAction(failure?.action);
  return { inboxConfigurationFailed, syncFailure: inboxConfigurationFailed ? null : failure };
}

async function exchange(client: QueryClient) {
  const outcomes = Result.unwrap(await runFeedTagSync());
  client.setQueryData([...root, "unavailable"], false);
  await Promise.all(
    outcomes.map(async ({ account_id: id, failed, inbox_failed, reason, rejected, changed }) => {
      applyFeedTagSyncWarning(client, id, failed || Boolean(inbox_failed) || rejected > 0);
      client.setQueryData<ConfigurationFailure>(configurationFailureKey(id), (previous) => {
        if (isInboxConfigurationAction(previous?.action)) return previous;
        return previous?.reason === "incomplete_history" && (failed || rejected > 0) ? previous : null;
      });
      client.setQueryData(inboxNoticeKey(id), Boolean(inbox_failed));
      client.setQueryData<Notice>(noticeKey(id), failed || rejected > 0 ? (reason ?? "unavailable") : null);
      await Promise.all([
        changed ? refreshTags(client, id) : Promise.resolve(),
        client.invalidateQueries({ queryKey: statusKey(id) }),
      ]);
    }),
  );
  return outcomes;
}

type SyncResults = Awaited<ReturnType<typeof exchange>> | undefined;
type Batch = { again: boolean; manual: boolean; done: Promise<SyncResults> };
const active = new WeakMap<QueryClient, Batch>();

const timers = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();

function cancelScheduled(client: QueryClient) {
  clearTimeout(timers.get(client));
  timers.delete(client);
}

export function scheduleFeedTagSync(client: QueryClient) {
  cancelScheduled(client);
  timers.set(
    client,
    setTimeout(() => {
      void syncFeedTags(client);
    }, 350),
  );
}

export function syncFeedTags(client: QueryClient, source: "automatic" | "manual" = "automatic") {
  const current = active.get(client);
  const manual = source === "manual";
  if (current?.manual && manual) return current.done;
  cancelScheduled(client);
  if (current) {
    current.again = true;
    current.manual ||= manual;
    return current.done;
  }
  const batch: Batch = { again: false, manual, done: Promise.resolve(undefined) };
  active.set(client, batch);
  batch.done = (async () => {
    try {
      let outcomes: SyncResults;
      do {
        batch.again = false;
        outcomes = await exchange(client).catch(() => {
          client.setQueryData([...root, "unavailable"], true);
          return undefined;
        });
      } while (batch.again);
      return outcomes;
    } finally {
      active.delete(client);
    }
  })();
  return batch.done;
}

export function feedTagEdited(client: QueryClient, accountId: string) {
  void client.invalidateQueries({ queryKey: statusKey(accountId) });
  scheduleFeedTagSync(client);
}

export function useAutomaticFeedTagSync(ready: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!ready) return;
    const request = () => {
      scheduleFeedTagSync(client);
    };
    request();
    const remove = client.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        getQueryKeyRootName(event.query.queryKey) === "feeds"
      ) {
        request();
      }
    });
    const stopMcp = attachTauriListeners([
      listenTauriEvent<unknown>(APP_EVENTS.mcpFoldersChanged, ({ payload }) => {
        if (typeof payload !== "string" || !payload.trim()) return;
        invalidateFeedFolderMoveQueries(client);
        void invalidateQueryKeysLogOnly(client, [queryKeys.folders.root, queryKeys.folderArticles.root], {
          actionOwner: "feed-folder-move",
        });
      }),
      listenTauriEvent<unknown>(APP_EVENTS.mcpLabelsChanged, ({ payload }) => {
        if (typeof payload !== "string" || !payload.trim()) return;
        void refreshTags(client, payload);
        feedTagEdited(client, payload);
      }),
      listenTauriEvent<unknown>(APP_EVENTS.mcpUnsubscribed, ({ payload }) => {
        if (typeof payload !== "string" || !payload.trim()) return;
        invalidateDeleteFeedQueries(client, { accountId: payload });
      }),
    ]);
    return () => {
      stopMcp();
      remove();
      cancelScheduled(client);
    };
  }, [client, ready]);
}

function inboxConfigurationRetry(
  failure: ConfigurationFailure | undefined,
  syncEnabled: boolean | undefined,
  retry: (setting: FeedTagSyncSetting) => void,
) {
  const action = failure?.action;
  if (action === "disable_inbox" || (action === "enable_inbox" && syncEnabled)) {
    return { action, run: () => retry({ action }) };
  }
}

export function useFeedTagSync(accountId: string) {
  const client = useQueryClient();
  const status = useQuery({
    queryKey: statusKey(accountId),
    queryFn: () => getFeedTagSync(accountId).then(Result.unwrap()),
  });
  const configurationFailure = useQuery<ConfigurationFailure>({
    queryKey: configurationFailureKey(accountId),
    queryFn: skipToken,
  });
  const inboxNotice = useQuery<boolean>({ queryKey: inboxNoticeKey(accountId), queryFn: skipToken });
  const notice = useQuery<Notice>({ queryKey: noticeKey(accountId), queryFn: skipToken });
  const unavailable = useQuery<boolean>({ queryKey: [...root, "unavailable"], queryFn: skipToken });
  const configure = useMutation({
    mutationFn: (setting: FeedTagSyncSetting) => configureFeedTagSync(accountId, setting).then(Result.unwrap()),
    onError: (error, setting) => {
      client.setQueryData<ConfigurationFailure>(configurationFailureKey(accountId), {
        action: setting.action,
        reason: folderNotice(error),
      });
    },
    onSuccess: async (ok, setting) => {
      client.setQueryData<ConfigurationFailure>(configurationFailureKey(accountId), (previous) =>
        ok || previous?.action === setting.action ? null : previous,
      );
      if (!ok) return;
      if (setting.action === "pause" || setting.action === "disconnect") {
        useFeedTagSyncWarningStore.getState().resolve(accountId);
      }
      client.setQueryData<Notice>(noticeKey(accountId), null);
      if (isInboxConfigurationAction(setting.action)) {
        client.setQueryData(inboxNoticeKey(accountId), false);
        await client.invalidateQueries({ queryKey: statusKey(accountId) });
        void refreshLocalMcpAccess(client);
        void syncFeedTags(client);
        return;
      }
      await Promise.all([client.invalidateQueries({ queryKey: statusKey(accountId) }), refreshLocalMcpAccess(client)]);
      if (setting.action === "merge") await refreshTags(client, accountId);
      if (setting.action !== "pause" && setting.action !== "disconnect") await syncFeedTags(client);
    },
  });
  const { syncFailure, inboxConfigurationFailed } = separateConfigurationFailures(configurationFailure.data);
  return {
    status: status.isError && !status.data?.enabled ? undefined : status.data,
    pending: status.isPending || configure.isPending,
    inboxFailed: Boolean(status.data?.enabled && status.data.inbox_folder && inboxNotice.data),
    inboxConfigurationFailed,
    failed: status.isError || Boolean(syncFailure || (status.data?.enabled && (notice.data || unavailable.data))),
    reason: syncFailure
      ? syncFailure.reason
      : status.data?.enabled && !status.isError && !unavailable.data
        ? notice.data
        : null,
    change: configure.mutate,
    retry: async () => {
      if (status.isError || !status.data) {
        const refreshed = await status.refetch();
        if (!status.data?.enabled || !refreshed.data?.enabled) return false;
      }
      const outcomes = await syncFeedTags(client, "manual");
      if (!outcomes) return false;
      const outcome = outcomes.find((item) => item.account_id === accountId);
      if (!outcome) {
        client.setQueryData<Notice>(noticeKey(accountId), "unconfirmed");
        return false;
      }
      return !outcome.failed && !outcome.inbox_failed && outcome.rejected === 0;
    },
    retryInbox: inboxConfigurationRetry(configurationFailure.data, status.data?.enabled, configure.mutate),
  };
}

export function useLocalMcpAccess(accountId: string) {
  const client = useQueryClient();
  const grant = useMutation({
    mutationFn: async ({ permission, enabled }: { permission: "read" | "organization"; enabled: boolean }) => {
      const setAccess = permission === "read" ? setLocalMcpReadAccess : setLocalMcpOrganizationAccess;
      return Result.unwrap(await setAccess(accountId, enabled));
    },
    onSettled: () => refreshLocalMcpAccess(client),
  });
  const queryKey = queryKeys.localMcpAccess.byAccount(accountId);
  const configuration = useQuery({
    queryKey,
    refetchOnMount: "always",
    gcTime: 0,
    refetchInterval: ({ state }) => {
      const status = state.data?.status;
      return status === "enabled" ? 3000 : false;
    },
    queryFn: async () => Result.unwrap(await getLocalMcpAccess(accountId)),
  });
  return {
    status: configuration.data?.status,
    writeStatus: configuration.data?.write_status,
    readGranted: configuration.data?.read_granted ?? false,
    organizationStatus: configuration.data?.organization_status,
    organizationGranted: configuration.data?.organization_granted ?? false,
    grant,
    command: configuration.data?.command ?? null,
    clientArgs: configuration.data?.client_args,
    retry: configuration.refetch,
    statusFetching: configuration.isFetching,
    statusFailed: configuration.isError,
  };
}
