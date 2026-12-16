import { Result } from "@praha/byethrow";
import { type QueryClient, skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { FeedTagSyncSetting } from "@/api/schemas";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import { configureFeedTagSync, getFeedTagSync, runFeedTagSync } from "@/api/tauri-commands/feed-tag-sync";
import { getQueryKeyRootName, queryKeys } from "@/lib/query/query-invalidation";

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

type ConfigurationFailure = FeedTagSyncSetting["action"] | null;

type Notice = "limit" | "unsupported_folder" | "unavailable" | null;

async function exchange(client: QueryClient) {
  const outcomes = Result.unwrap(await runFeedTagSync());
  client.setQueryData([...root, "unavailable"], false);
  await Promise.all(
    outcomes.map(async ({ account_id: id, failed, inbox_failed, reason, rejected, changed }) => {
      client.setQueryData<ConfigurationFailure>(configurationFailureKey(id), null);
      client.setQueryData(inboxNoticeKey(id), Boolean(inbox_failed));
      client.setQueryData<Notice>(noticeKey(id), failed || rejected > 0 ? (reason ?? "unavailable") : null);
      await Promise.all([
        changed ? refreshTags(client, id) : Promise.resolve(),
        client.invalidateQueries({ queryKey: statusKey(id) }),
      ]);
    }),
  );
}

type Batch = { again: boolean; done: Promise<void> };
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

export function syncFeedTags(client: QueryClient): Promise<void> {
  cancelScheduled(client);
  const current = active.get(client);
  if (current) {
    current.again = true;
    return current.done;
  }
  const batch: Batch = { again: false, done: Promise.resolve() };
  active.set(client, batch);
  batch.done = (async () => {
    try {
      do {
        batch.again = false;
        await exchange(client).catch(() => {
          client.setQueryData([...root, "unavailable"], true);
        });
      } while (batch.again);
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
        if (typeof event.query.queryKey[2] === "string") {
          void client.invalidateQueries({ queryKey: queryKeys.feedTags.byAccount(event.query.queryKey[2]) });
          void client.invalidateQueries({ queryKey: [...queryKeys.feedTagged.root, event.query.queryKey[2]] });
        }
        request();
      }
    });
    return () => {
      remove();
      cancelScheduled(client);
    };
  }, [client, ready]);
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
    onError: (_, setting) => {
      client.setQueryData<ConfigurationFailure>(configurationFailureKey(accountId), setting.action);
    },
    onSuccess: async (ok, setting) => {
      client.setQueryData<ConfigurationFailure>(configurationFailureKey(accountId), (previous) =>
        ok || previous === setting.action ? null : previous,
      );
      if (!ok) return;
      client.setQueryData<Notice>(noticeKey(accountId), null);
      await client.invalidateQueries({ queryKey: statusKey(accountId) });
      if (setting.action === "merge") await refreshTags(client, accountId);
      if (setting.action !== "pause" && setting.action !== "disconnect") await syncFeedTags(client);
    },
  });
  return {
    status: status.isError && !status.data?.enabled ? undefined : status.data,
    pending: status.isPending || configure.isPending,
    inboxFailed: Boolean(status.data?.enabled && status.data.inbox_folder && inboxNotice.data),
    failed:
      status.isError ||
      Boolean(configurationFailure.data || (status.data?.enabled && (notice.data || unavailable.data))),
    reason:
      status.data?.enabled && !status.isError && !configurationFailure.data && !unavailable.data ? notice.data : null,
    change: configure.mutate,
    retry: async () => {
      if (status.isError || !status.data) {
        const refreshed = await status.refetch();
        if (!status.data?.enabled || !refreshed.data?.enabled) return;
      }
      await syncFeedTags(client);
    },
  };
}
