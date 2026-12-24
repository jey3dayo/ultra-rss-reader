import { Result } from "@praha/byethrow";
import { useQuery } from "@tanstack/react-query";
import { listNotificationHistory } from "@/api/tauri-commands";
import { queryKeys } from "@/lib/query/query-invalidation";

export function useNotificationHistory() {
  return useQuery({
    queryKey: queryKeys.notificationHistory.root,
    queryFn: () => listNotificationHistory().then(Result.unwrap()),
  });
}
