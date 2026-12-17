import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { FeedTagSyncView } from "./feed-tag-sync-view";
import { LocalMcpAccessSetting } from "./local-mcp-access-setting";

export function FeedTagSyncSection({ accountId }: { accountId: string }) {
  const props = useFeedTagSync(accountId);
  return (
    <>
      <FeedTagSyncView key={accountId} {...props} />
      {props.status?.enabled && props.status.inbox_folder && (
        <LocalMcpAccessSetting key={accountId} accountId={accountId} />
      )}
    </>
  );
}
