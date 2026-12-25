import { cn } from "cn";
import { Check, ChevronRight, Plus } from "lucide-react";
import { createContext, type ReactNode, useContext, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto } from "@/api/tauri-commands";
import { controlChipVariants } from "@/design-system";
import { ContextMenu } from "@/design-system/context-menu";
import { Menu } from "@/design-system/menu";
import { useArticleTags, useTagArticle, useTags, useUntagArticle } from "@/hooks/use-tags";
import { openReaderDialog } from "@/lib/reader/open-reader-dialog";
import { useUiStore } from "@/stores/ui-store";
import { ArticleTagCreateDialog } from "./article-tag-create-dialog";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

type ArticleTagMenuProps = { article: ArticleDto; onCreateNew: () => void };
type ArticleTagMenuHandle = ReturnType<typeof Menu.createHandle>;

const ArticleTagMenuHandleContext = createContext<ArticleTagMenuHandle | null>(null);

function ArticleTagMenuPopup({ article, onCreateNew }: ArticleTagMenuProps) {
  const { t } = useTranslation("reader");
  const { data: tags, isError: tagsError, isPending: tagsPending } = useTags();
  const { data: articleTags, isError: articleTagsError, isPending: articleTagsPending } = useArticleTags(article.id);
  const { mutateAsync: tagArticle } = useTagArticle();
  const { mutateAsync: untagArticle } = useUntagArticle();
  const showToast = useUiStore((s) => s.showToast);
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const isPending = tagsPending || articleTagsPending;
  const isError = tagsError || articleTagsError;
  const assignedTagIds = new Set((articleTags ?? []).map((tag) => tag.id));

  const setTag = (tagId: string, checked: boolean) =>
    createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.articleToggleTag,
      async () => {
        if (inFlight.current.has(tagId)) return;
        inFlight.current.add(tagId);
        setPending(new Set(inFlight.current));
        try {
          if (checked) {
            await tagArticle({ articleId: article.id, tagId });
          } else {
            await untagArticle({ articleId: article.id, tagId });
          }
        } finally {
          inFlight.current.delete(tagId);
          setPending(new Set(inFlight.current));
        }
      },
      { showToast, getToastMessage: () => t("article_tags.assignment_failed") },
    )();

  return (
    <ContextMenu.Popup
      className={`${contextMenuStyles.popup} max-h-[var(--available-height)] max-w-72 overflow-y-auto`}
    >
      {isPending || isError || !tags?.length ? (
        <ContextMenu.Item disabled className={contextMenuStyles.item}>
          {t(isPending ? "article_tags.loading" : isError ? "article_tags.unavailable" : "article_tags.empty")}
        </ContextMenu.Item>
      ) : (
        tags.map((tag) => (
          <ContextMenu.CheckboxItem
            key={tag.id}
            className={`${contextMenuStyles.item} gap-2`}
            label={tag.name}
            checked={assignedTagIds.has(tag.id)}
            disabled={pending.has(tag.id)}
            onCheckedChange={(checked) => setTag(tag.id, checked)}
          >
            <span className="flex size-4 shrink-0 items-center justify-center">
              <ContextMenu.CheckboxItemIndicator>
                <Check aria-hidden="true" className="size-4" />
              </ContextMenu.CheckboxItemIndicator>
            </span>
            <span className="truncate" dir="auto" title={tag.name}>
              {tag.name}
            </span>
          </ContextMenu.CheckboxItem>
        ))
      )}
      <ContextMenu.Separator className={contextMenuStyles.separator} />
      <ContextMenu.Item
        data-action-id={CONTEXT_MENU_ACTION_IDS.articleCreateTag}
        className={contextMenuStyles.item}
        onClick={createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.articleCreateTag, onCreateNew, { showToast })}
      >
        {t("article_tags.create_new")}
      </ContextMenu.Item>
    </ContextMenu.Popup>
  );
}

export function ArticleTagMenu({ article, onCreateNew }: ArticleTagMenuProps) {
  const { t } = useTranslation("reader");

  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{t("article_tags.title")}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className={contextMenuStyles.positioner}>
          <ArticleTagMenuPopup article={article} onCreateNew={onCreateNew} />
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}

export function ArticleTagMenuProvider({ article, children }: { article: ArticleDto; children: ReactNode }) {
  const [handle] = useState(() => Menu.createHandle());
  const [tagCreateTarget, setTagCreateTarget] = useState<ArticleDto | null>(null);

  return (
    <ArticleTagMenuHandleContext.Provider value={handle}>
      {children}
      <Menu.Root handle={handle}>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="start" className={contextMenuStyles.positioner}>
            <ArticleTagMenuPopup
              article={article}
              onCreateNew={() => openReaderDialog(() => setTagCreateTarget(article))}
            />
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {tagCreateTarget ? (
        <ArticleTagCreateDialog article={tagCreateTarget} close={() => setTagCreateTarget(null)} />
      ) : null}
    </ArticleTagMenuHandleContext.Provider>
  );
}

type ArticleTagPickerMenuTriggerProps = {
  triggerLabel: string;
  compact?: boolean;
};

export function ArticleTagPickerMenuTrigger({ triggerLabel, compact = false }: ArticleTagPickerMenuTriggerProps) {
  const handle = useContext(ArticleTagMenuHandleContext);
  if (!handle) {
    throw new Error("ArticleTagPickerMenuTrigger must be used within ArticleTagMenuProvider");
  }

  return (
    <Menu.Trigger
      handle={handle}
      type="button"
      aria-label={triggerLabel}
      className={cn(
        controlChipVariants({ size: compact ? "pickerCompact" : "picker", interaction: "action" }),
        "justify-center rounded-md border text-foreground-soft select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        "border-border/45 bg-background/12 hover:border-border/60 hover:bg-surface-1/72 hover:text-foreground focus-visible:border-border/60 focus-visible:bg-surface-1/72 focus-visible:text-foreground data-popup-open:border-border/60 data-popup-open:bg-surface-1/72 data-popup-open:text-foreground",
      )}
    >
      <Plus aria-hidden="true" className="size-3" />
      {compact ? null : <span className="truncate">{triggerLabel}</span>}
    </Menu.Trigger>
  );
}
