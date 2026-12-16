import { useTranslation } from "react-i18next";
import { TagSectionContextMenuView } from "./tag-section-context-menu-view";

type TagSectionContextMenuProps = {
  onManageTags: () => void;
};

export function TagSectionContextMenu({ onManageTags }: TagSectionContextMenuProps) {
  const { t } = useTranslation("sidebar");
  return <TagSectionContextMenuView manageTagsLabel={t("manage_tags")} onManageTags={onManageTags} />;
}
