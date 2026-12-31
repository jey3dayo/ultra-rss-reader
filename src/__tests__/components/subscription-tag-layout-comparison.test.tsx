import { screen, within } from "@testing-library/react";
import { renderStory } from "@tests/helpers/render-story";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import comparisonMeta, {
  LightBoundary,
  LightCompact,
} from "@/components/subscriptions-index/subscription-tag-layout-comparison.stories";
import i18n from "@/lib/i18n";

describe("SubscriptionTagLayoutComparison", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
  });

  it.each([
    ["boundary", LightBoundary],
    ["compact", LightCompact],
  ] as const)("renders the adaptive variant with production tag copy at %s width", async (_width, story) => {
    renderStory(comparisonMeta, { args: { ...story.args, focusVariant: "adaptive" } });

    const panel = screen.getByTestId("tag-layout-panel-adaptive");
    const row = within(panel).getByRole("button", {
      name: /^長い購読名.*フィードタグ: @huge, テクノロジー, デザイン, あとで読む/,
    });

    expect(row).not.toHaveAccessibleName(/\+2/);
    expect(row).not.toHaveAccessibleName(/残り2件|2 more/);
    expect(row).not.toHaveAccessibleName(/@huge.*@huge/);
    expect(row).not.toHaveAccessibleName(/テクノロジー.*テクノロジー/);
    expect(row).not.toHaveAccessibleName(/デザイン.*デザイン/);
    expect(row).not.toHaveAccessibleName(/あとで読む.*あとで読む/);

    const tags = within(row).getByTestId("subscription-row-tags");
    expect(tags.querySelectorAll(".group\\/tag-chip")).toHaveLength(2);
    expect(within(tags).getByTitle("@huge")).toHaveTextContent("@huge");
    expect(within(tags).getByTitle("テクノロジー")).toHaveTextContent("テクノロジー");
    expect(within(tags).getByTitle("@huge, テクノロジー, デザイン, あとで読む")).toHaveTextContent("+2");
    expect(within(tags).getByText("フィードタグ: @huge, テクノロジー, デザイン, あとで読む")).toBeInTheDocument();
  });

  it("renders both status chips for a kept row once in the accessible name", async () => {
    renderStory(comparisonMeta, { args: { ...LightBoundary.args, focusVariant: "adaptive" } });

    const panel = screen.getByTestId("tag-layout-panel-adaptive");
    const row = within(panel).getByRole("button", {
      name: /^Long subscription title.*長期未更新見直し対象外 フィードタグ: @huge, テクノロジー, デザイン/,
    });
    expect(row).not.toHaveAccessibleName(/残り1件|1 more/);
    expect(row).not.toHaveAccessibleName(/長期未更新.*長期未更新/);
    expect(row).not.toHaveAccessibleName(/見直し対象外.*見直し対象外/);
    expect(row.querySelectorAll("[data-label-chip]")).toHaveLength(2);
    expect(within(row).getByText("長期未更新")).toBeInTheDocument();
    expect(within(row).getByText("見直し対象外")).toBeInTheDocument();
  });

  it("keeps the status chip and long tag name readable without exposing the remaining count twice", async () => {
    renderStory(comparisonMeta, { args: { ...LightBoundary.args, focusVariant: "adaptive" } });

    const panel = screen.getByTestId("tag-layout-panel-adaptive");
    const row = within(panel).getByRole("button", {
      name: /^Zenn \/ Qiita 技術記事まとめ 休眠 フィードタグ: LongUnbrokenSubscriptionTagNameForNarrowLayoutCheck, 開発/,
    });
    expect(row).not.toHaveAccessibleName(/\+/);
    expect(row).not.toHaveAccessibleName(
      /LongUnbrokenSubscriptionTagNameForNarrowLayoutCheck.*LongUnbrokenSubscriptionTagNameForNarrowLayoutCheck/,
    );

    const tags = within(row).getByTestId("subscription-row-tags");
    expect(within(tags).getByTitle("LongUnbrokenSubscriptionTagNameForNarrowLayoutCheck")).toBeInTheDocument();
    expect(within(tags).getByTitle("開発")).toBeInTheDocument();
    expect(within(tags).queryByTestId("subscription-row-tags-more")).not.toBeInTheDocument();
  });
});
