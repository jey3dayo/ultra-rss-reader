import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const storySource = readFileSync(
  join(process.cwd(), "src/components/subscriptions-index/subscription-tag-layout-comparison.stories.tsx"),
  "utf8",
);
const rowSource = readFileSync(
  join(process.cwd(), "src/components/subscriptions-index/subscriptions-list-row.tsx"),
  "utf8",
);
const tagsSource = readFileSync(
  join(process.cwd(), "src/components/subscriptions-index/subscription-tags.tsx"),
  "utf8",
);

describe("SubscriptionTagLayoutComparison contract", () => {
  it("renders the adaptive variant with the production row grid and tag chips", () => {
    expect(rowSource).toContain("export function SubscriptionRowGrid");
    expect(rowSource).toMatch(/<SubscriptionRowTagChips\b/);
    expect(tagsSource).toContain("export function SubscriptionRowTagChips");
    expect(storySource).toMatch(/<SubscriptionRowGrid\b/);
    expect(storySource).toMatch(/<SubscriptionRowTagChips\b/);
  });

  it("does not duplicate production boundary, column, or tag copy in the story", () => {
    expect(storySource).not.toMatch(/@\[40rem\]|@\[52rem\]|0\.85fr|14rem|10rem/);
    expect(storySource).not.toMatch(/残り\{\{count\}\}|すべてのタグ|フィードタグ: |タグ: /);
    expect(storySource).toContain('useTranslation("subscriptions")');
    expect(storySource).toContain('useTranslation("reader")');
  });
});
