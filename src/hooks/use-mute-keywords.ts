import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { MuteKeywordScope } from "@/api/schemas";
import {
  createMuteKeyword,
  deleteMuteKeyword,
  listMuteKeywords,
  setMuteAutoMarkRead,
  updateMuteKeyword,
} from "@/api/tauri-commands";
import { APP_EVENTS } from "@/constants/events";
import { createMutation } from "@/hooks/create-mutation";
import {
  invalidateQueryKeysLogOnly,
  resolveArticleMutationInvalidationQueryKeys,
} from "@/lib/query/query-invalidation";
import { attachTauriListeners, listenTauriEvent } from "@/lib/runtime/tauri-event-listeners";

export type CreateMuteKeywordMutationInput = {
  keyword: string;
  scope: MuteKeywordScope;
};

export type DeleteMuteKeywordMutationInput = {
  muteKeywordId: string;
};

export type UpdateMuteKeywordMutationInput = {
  muteKeywordId: string;
  scope: MuteKeywordScope;
};

export type SetMuteAutoMarkReadMutationInput = {
  enabled: boolean;
};

type MuteKeywordQueryKey = readonly unknown[];

export const MUTE_KEYWORD_QUERY_KEY = ["muteKeywords"] as const satisfies MuteKeywordQueryKey;

export function resolveMuteKeywordInvalidationQueryKeys(): ReadonlyArray<MuteKeywordQueryKey> {
  return [MUTE_KEYWORD_QUERY_KEY, ...resolveArticleMutationInvalidationQueryKeys("mute-keyword")];
}

function invalidateMuteKeywordQueries(qc: QueryClient) {
  invalidateQueryKeysLogOnly(qc, resolveMuteKeywordInvalidationQueryKeys(), {
    actionOwner: "mute-keyword-mutation",
  });
}

export function useMuteKeywordMcpChanges() {
  const client = useQueryClient();
  useEffect(
    () =>
      attachTauriListeners([
        listenTauriEvent<unknown>(APP_EVENTS.mcpMuteKeywordsChanged, ({ payload }) => {
          if (typeof payload !== "string" || !payload.trim()) return;
          invalidateMuteKeywordQueries(client);
        }),
      ]),
    [client],
  );
}

export function useMuteKeywords() {
  return useQuery({
    queryKey: MUTE_KEYWORD_QUERY_KEY,
    queryFn: async () => Result.unwrap(await listMuteKeywords()),
  });
}

export const useCreateMuteKeyword = createMutation(
  ({ keyword, scope }: CreateMuteKeywordMutationInput) => createMuteKeyword(keyword, scope),
  invalidateMuteKeywordQueries,
);

export const useDeleteMuteKeyword = createMutation(
  ({ muteKeywordId }: DeleteMuteKeywordMutationInput) => deleteMuteKeyword(muteKeywordId),
  invalidateMuteKeywordQueries,
);

export const useUpdateMuteKeyword = createMutation(
  ({ muteKeywordId, scope }: UpdateMuteKeywordMutationInput) => updateMuteKeyword(muteKeywordId, scope),
  invalidateMuteKeywordQueries,
);

export const useSetMuteAutoMarkRead = createMutation(
  ({ enabled }: SetMuteAutoMarkReadMutationInput) => setMuteAutoMarkRead(enabled),
  invalidateMuteKeywordQueries,
);
