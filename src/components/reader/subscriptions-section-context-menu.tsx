import { useTranslation } from "react-i18next";
import { SubscriptionsSectionContextMenuView } from "./subscriptions-section-context-menu-view";

type SubscriptionsSectionContextMenuProps = {
  folderIds: string[];
  onOpenSubscriptionsIndex: () => void;
  onExpandAllFolders: (folderIds: string[]) => void;
  onCollapseAllFolders: () => void;
};

export function SubscriptionsSectionContextMenu({
  folderIds,
  onOpenSubscriptionsIndex,
  onExpandAllFolders,
  onCollapseAllFolders,
}: SubscriptionsSectionContextMenuProps) {
  const { t } = useTranslation("sidebar");

  return (
    <SubscriptionsSectionContextMenuView
      openSubscriptionsIndexLabel={t("open_subscriptions_index")}
      expandAllFoldersLabel={t("expand_all_folders")}
      collapseAllFoldersLabel={t("collapse_all_folders")}
      hasFolders={folderIds.length > 0}
      onOpenSubscriptionsIndex={onOpenSubscriptionsIndex}
      onExpandAllFolders={() => onExpandAllFolders(folderIds)}
      onCollapseAllFolders={onCollapseAllFolders}
    />
  );
}
