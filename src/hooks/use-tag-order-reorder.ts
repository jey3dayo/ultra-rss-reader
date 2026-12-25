import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";

type TagOrderReorderVariables = {
  orderedIds: string[];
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
  const { t } = useTranslation("settings");
  const showToast = useUiStore((state) => state.showToast);
  const retryRef = useRef<(variables: TagOrderReorderVariables) => void>(() => {});
  const requestVersionRef = useRef(0);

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
      if (context?.version === requestVersionRef.current) {
        queryClient.setQueryData<TItem[]>(queryKey, items);
      }
    },
    onError: (error, variables, context) => {
      const isCurrent = context?.version === requestVersionRef.current;
      if (isCurrent && context?.previous) {
        queryClient.setQueryData<TItem[]>(queryKey, context.previous);
      }
      if (!isCurrent) return;
      const failedVersion = requestVersionRef.current;
      const message = localizeUserVisibleAppErrorMessage(error.message);
      showToast({
        message: t("tag_manage.reorder_failed", { message }),
        severity: "error",
        actions: [
          {
            label: t("tag_manage.retry"),
            onClick: () => {
              if (requestVersionRef.current !== failedVersion) return;
              retryRef.current(variables);
            },
          },
        ],
      });
    },
  });

  useLayoutEffect(() => {
    retryRef.current = (variables) => {
      void mutation.mutate(variables);
    };
  });

  return mutation;
}
