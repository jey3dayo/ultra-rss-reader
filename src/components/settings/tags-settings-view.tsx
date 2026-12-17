import { cn } from "cn";
import { Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_LIST_ROW_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import type { TagViewItem } from "@/lib/tags.types";

type TagsSettingsListItem = TagViewItem & { countLabel?: string };

type TagsSettingsViewProps = {
  title: string;
  feedTagsHint: string;
  savedHeading: string;
  emptyState: string;
  loadFailureState?: string | null;
  before?: ReactNode;
  createForm?: ReactNode;
  actionsDisabled?: boolean;
  after?: ReactNode;
  tags: TagsSettingsListItem[];
  editAriaLabel: (name: string) => string;
  deleteAriaLabel: (name: string) => string;
  onEdit: (tagId: string) => void;
  onDelete: (tagId: string) => void;
};

export function TagsSettingsView({
  title,
  feedTagsHint,
  savedHeading,
  emptyState,
  loadFailureState,
  before,
  createForm,
  actionsDisabled,
  after,
  tags,
  editAriaLabel,
  deleteAriaLabel,
  onEdit,
  onDelete,
}: TagsSettingsViewProps) {
  return (
    <SettingsContentLayout
      title={title}
      subtitle={feedTagsHint}
      titleLayout="stacked-left"
      outerTestId="tags-settings-root"
    >
      {before}
      <SettingsSection
        heading={savedHeading}
        surface="flat"
        className={SETTINGS_SECTION_PADDING_CLASS}
        headingClassName="mb-2"
      >
        {createForm}
        {loadFailureState ? (
          <p
            className={cn("border-b py-2 text-sm text-foreground-soft", SETTINGS_DIVIDER_CLASS)}
            data-tags-settings-state="error"
          >
            {loadFailureState}
          </p>
        ) : tags.length === 0 ? (
          <p className={cn("border-b py-2 text-sm text-foreground-soft", SETTINGS_DIVIDER_CLASS)}>{emptyState}</p>
        ) : (
          <div>
            {tags.map((tag) => (
              <div
                key={tag.id}
                data-testid={`tags-settings-row-${tag.id}`}
                className={cn(
                  "motion-contextual-surface flex items-center justify-between gap-3 border-b",
                  SETTINGS_LIST_ROW_CLASS,
                  SETTINGS_DIVIDER_CLASS,
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {tag.color ? (
                    <span
                      aria-hidden="true"
                      data-testid={`tags-settings-color-dot-${tag.id}`}
                      className="inline-block size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                  ) : null}
                  <span
                    className="max-w-full truncate text-(length:--font-size-sm) leading-[1.35] text-[color:var(--form-row-label)]"
                    dir="auto"
                    title={tag.name}
                  >
                    {tag.name}
                  </span>
                </div>

                {tag.countLabel && <span className="shrink-0 text-xs text-foreground-soft">{tag.countLabel}</span>}
                <div className="flex shrink-0 items-center gap-1">
                  <SettingsActionButton
                    type="button"
                    size="icon"
                    tone="subtle"
                    disabled={actionsDisabled}
                    aria-label={editAriaLabel(tag.name)}
                    onClick={() => onEdit(tag.id)}
                  >
                    <Pencil className="size-3.5" />
                  </SettingsActionButton>
                  <SettingsActionButton
                    type="button"
                    size="icon"
                    tone="danger"
                    disabled={actionsDisabled}
                    aria-label={deleteAriaLabel(tag.name)}
                    onClick={() => onDelete(tag.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </SettingsActionButton>
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsSection>
      {after}
    </SettingsContentLayout>
  );
}
