import { Result } from "@praha/byethrow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { type AppError, clearNotificationHistory, listNotificationHistory } from "@/api/tauri-commands";
import { queryKeys } from "@/lib/query/query-invalidation";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";

export function useNotificationHistory() {
  return useQuery({
    queryKey: queryKeys.notificationHistory.root,
    queryFn: () => listNotificationHistory().then(Result.unwrap()),
  });
}

export function useClearNotificationHistory() {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const showToast = useUiStore((state) => state.showToast);

  return useMutation<null, AppError, void>({
    mutationFn: () => clearNotificationHistory().then(Result.unwrap()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.notificationHistory.root });
      showToast(t("history_and_logs.clear_success"));
    },
    onError: (error) => {
      console.error("Failed to clear notification history:", error);
      showToast({
        message: t("history_and_logs.clear_failed", { message: localizeUserVisibleAppErrorMessage(error) }),
        severity: "error",
      });
    },
  });
}
