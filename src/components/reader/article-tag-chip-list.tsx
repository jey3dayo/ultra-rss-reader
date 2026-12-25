import type { ReactNode } from "react";
import { FeedTagIcon, TagChip } from "@/design-system";
import type { TagViewItem } from "@/lib/tags.types";

type ArticleTagChipListProps = {
  label: string;
  assignedTags: readonly TagViewItem[];
  action?: ReactNode;
};

export function ArticleTagChipList({ label, assignedTags, action }: ArticleTagChipListProps) {
  if (assignedTags.length === 0 && !action) return null;

  return (
    <section
      aria-label={label}
      className="mt-4 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-border/20 pt-3"
    >
      <h2 className="system-micro flex items-center gap-1 shrink-0 leading-5 text-foreground-soft">
        <FeedTagIcon className="size-3.5" />
        {label}
      </h2>
      {assignedTags.length > 0 ? (
        <ul className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1.5">
          {assignedTags.map((tag) => (
            <li key={tag.id} className="min-w-0 max-w-full">
              <TagChip label={tag.name} color={tag.color} className="max-w-full bg-background/10 pr-2.5" />
            </li>
          ))}
        </ul>
      ) : null}
      {action}
    </section>
  );
}
