import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { FeedDto } from "@/api/tauri-commands";
import { DeleteTagDialogView } from "@/components/reader/delete-tag-dialog-view";
import { UnsubscribeDialog } from "@/components/reader/unsubscribe-feed-dialog";
import i18n from "@/lib/i18n";

describe("translated destructive confirmation descriptions", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
  });

  it("displays an ampersand in the tag name", () => {
    render(<DeleteTagDialogView open tagName="A & B" onOpenChange={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "A & B を削除しますか？このタグはすべての記事から外れます（記事は削除されません）。元に戻せません。",
    );
  });

  it("displays an ampersand in the subscription name", () => {
    const feed: FeedDto = {
      id: "feed-1",
      account_id: "account-1",
      folder_id: null,
      remote_id: null,
      title: "A & B",
      url: "https://example.com/feed.xml",
      site_url: "https://example.com",
      icon_url: null,
      unread_count: 0,
      reader_mode: "inherit",
      web_preview_mode: "inherit",
      created_at: null,
    };
    render(<UnsubscribeDialog open feed={feed} onOpenChange={vi.fn()} onConfirm={vi.fn()} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAccessibleDescription(/A & B の購読を解除しますか/);
    expect(dialog).toHaveAccessibleDescription(/この端末に保存した記事とスター、フィードタグの割り当てが削除されます/);
    expect(dialog).toHaveAccessibleDescription(/接続先の FreshRSS にこの購読がある場合は、そちらでも解除されます/);
  });
});
