import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";

type TagOrderReorderVariables = {
  orderedIds: string[];
};

export type TagOrderReorderFailure = {
  message: string;
  orderedIds: string[];
  version: number;
};

type TagOrderReorderContext<TItem> = {
  previous: TItem[] | undefined;
  version: number;
};

export function useTagOrderReorder<TItem extends { id: string }>({
  queryKey,
  reorder,
}: {
  queryKey: QueryKey;
  reorder: (orderedIds: readonly string[]) => Promise<TItem[]>;
}) {
  const queryClient = useQueryClient();
  const requestVersionRef = useRef(0);
  const [failure, setFailure] = useState<TagOrderReorderFailure | null>(null);

  const mutation = useMutation<TItem[], Error, TagOrderReorderVariables, TagOrderReorderContext<TItem>>({
    mutationFn: ({ orderedIds }) => reorder(orderedIds),
    onMutate: async ({ orderedIds }) => {
      requestVersionRef.current += 1;
      const version = requestVersionRef.current;
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<TItem[]>(queryKey);
      if (previous) {
        const byId = new Map(previous.map((item) => [item.id, item]));
        const next = orderedIds.map((id) => byId.get(id));
        if (next.length === previous.length && next.every((item): item is TItem => item !== undefined)) {
          queryClient.setQueryData<TItem[]>(queryKey, next);
        }
      }
      return { previous, version };
    },
    onSuccess: (items, _variables, context) => {
      if (context?.version !== requestVersionRef.current) return;
      queryClient.setQueryData<TItem[]>(queryKey, items);
      setFailure(null);
    },
    onError: (error, variables, context) => {
      const isCurrent = context?.version === requestVersionRef.current;
      if (isCurrent && context?.previous) {
        queryClient.setQueryData<TItem[]>(queryKey, context.previous);
      }
      if (!isCurrent) return;
      setFailure({
        message: localizeUserVisibleAppErrorMessage(error.message),
        orderedIds: [...variables.orderedIds],
        version: requestVersionRef.current,
      });
    },
  });

  const clearFailure = useCallback((version?: number) => {
    setFailure((current) => {
      if (!current) return current;
      if (version !== undefined && current.version !== version) return current;
      return null;
    });
  }, []);

  return {
    ...mutation,
    failure,
    clearFailure,
  };
}
