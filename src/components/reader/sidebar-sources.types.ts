import type { AccountDto, FeedDto, FolderDto, TagDto } from "@/api/tauri-commands";

export type SidebarSourcesParams = {
  selectedAccountId: string | null;
};

type SidebarAccountStatusLabelSource = Pick<AccountDto, "id" | "sync_enabled">;
type SidebarAccountStatusLabels = Record<string, string>;
export type SidebarAccountStatusLabelsParams = readonly SidebarAccountStatusLabelSource[] | undefined;

type SidebarAccountSourceModel = {
  isFirstRun: boolean;
  confirmedAccounts: AccountDto[] | undefined;
  accounts: AccountDto[] | undefined;
  accountStatusLabels: SidebarAccountStatusLabels;
  selectedAccount: AccountDto | undefined;
};

type SidebarFeedTreeSourceModel = {
  feeds: FeedDto[] | undefined;
  folders: FolderDto[] | undefined;
  isFeedTreeLoading: boolean;
  showFeedTreeSkeleton: boolean;
  starredCountByFeedId: ReadonlyMap<string, number>;
  feedList: FeedDto[];
  folderList: FolderDto[];
  totalUnread: number;
  starredCount: number;
};

type SidebarTagSourceModel = {
  tags: TagDto[] | undefined;
  tagArticleCounts: Record<string, number> | undefined;
  isTagArticleCountsError: boolean;
  isTagArticleCountsFetching: boolean;
};

export type SidebarSourcesResult = SidebarAccountSourceModel & SidebarFeedTreeSourceModel & SidebarTagSourceModel;
