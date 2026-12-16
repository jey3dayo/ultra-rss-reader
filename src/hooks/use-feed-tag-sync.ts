import { Result } from "@praha/byethrow";
import { type QueryClient, skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { FeedTagSyncSetting } from "@/api/schemas";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import { configureFeedTagSync, getFeedTagSync, runFeedTagSync } from "@/api/tauri-commands/feed-tag-sync";
import { getQueryKeyRootName, queryKeys } from "@/lib/query/query-invalidation";

const root = createSchemaVersionedQueryKey("feedTagSync");
const statusKey = (accountId: string) => [...root, accountId] as const;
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

async function exchange(client: QueryClient) {
  const outcomes = Result.unwrap(await runFeedTagSync());
  client.setQueryData([...root, "unavailable"], false);
  await Promise.all(
    outcomes.map(async ({ account_id: id, failed, inbox_failed, rejected, changed }) => {
      client.setQueryData(inboxNoticeKey(id), Boolean(inbox_failed));
      client.setQueryData(noticeKey(id), failed || rejected > 0);
      await Promise.all([
        changed ? refreshTags(client, id) : Promise.resolve(),
        client.invalidateQueries({ queryKey: statusKey(id) }),
      ]);
    }),
  );
}

type Batch = { again: boolean; done: Promise<void> };
const active = new WeakMap<QueryClient, Batch>();

export function syncFeedTags(client: QueryClient): Promise<void> {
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
  void syncFeedTags(client);
}

export function useAutomaticFeedTagSync(ready: boolean) {
  const client = useQueryClient();
  useEffect(() => {
    if (!ready) return;
    const request = () => {
      void syncFeedTags(client);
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
    };
  }, [client, ready]);
}

export function useFeedTagSync(accountId: string) {
  const client = useQueryClient();
  const status = useQuery({
    queryKey: statusKey(accountId),
    queryFn: () => getFeedTagSync(accountId).then(Result.unwrap()),
  });
  const inboxNotice = useQuery<boolean>({ queryKey: inboxNoticeKey(accountId), queryFn: skipToken });
  const notice = useQuery<boolean>({ queryKey: noticeKey(accountId), queryFn: skipToken });
  const unavailable = useQuery<boolean>({ queryKey: [...root, "unavailable"], queryFn: skipToken });
  const configure = useMutation({
    mutationFn: (setting: FeedTagSyncSetting) => configureFeedTagSync(accountId, setting).then(Result.unwrap()),
    onSuccess: async (ok, setting) => {
      if (!ok) return;
      await client.invalidateQueries({ queryKey: statusKey(accountId) });
      if (setting.action === "merge") await refreshTags(client, accountId);
      if (setting.action !== "pause") await syncFeedTags(client);
    },
  });
  return {
    status: status.data,
    pending: status.isPending || configure.isPending,
    inboxFailed: Boolean(status.data?.enabled && status.data.inbox_folder && inboxNotice.data),
    failed: status.isError || configure.isError || Boolean(status.data?.enabled && (notice.data || unavailable.data)),
    change: configure.mutate,
    retry: () => syncFeedTags(client),
  };
}
