import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { FeedTagSyncView } from "./feed-tag-sync-view";

export function FeedTagSyncSection({ accountId }: { accountId: string }) {
  const props = useFeedTagSync(accountId);
  return <FeedTagSyncView key={accountId} accountId={accountId} {...props} />;
}
