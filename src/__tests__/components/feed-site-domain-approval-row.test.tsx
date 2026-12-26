import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, describe, expect, it } from "vitest";
import type { FeedSiteDomainApprovalDto } from "@/api/tauri-commands";
import { FeedSiteDomainApprovalRow } from "@/components/reader/feed-site-domain-approval-row";
import i18n from "@/lib/i18n";

afterEach(async () => {
  teardownTauriMocks();
  await i18n.changeLanguage("en");
});

function renderRow(disabled = false) {
  const { wrapper } = createQueryWrapper();
  return render(<FeedSiteDomainApprovalRow feedId="feed-1" enabled disabled={disabled} />, { wrapper });
}

describe("FeedSiteDomainApprovalRow", () => {
  it("publishes and revokes the confirmed domain through explicit actions", async () => {
    await i18n.changeLanguage("en");
    const user = userEvent.setup();
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    let approval: FeedSiteDomainApprovalDto = {
      feed_id: "feed-1",
      candidate_domain: "www.example.com",
      published: false,
      public_site_domain: null,
      source_kind: "unknown",
    };
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "get_feed_site_domain_approval") return approval;
      if (cmd === "set_feed_site_domain_approval") {
        approval = args.approved
          ? {
              ...approval,
              published: true,
              public_site_domain: "www.example.com",
              source_kind: "publisher",
            }
          : {
              ...approval,
              published: false,
              public_site_domain: null,
              source_kind: "unknown",
            };
        return approval;
      }
      return undefined;
    });

    renderRow();

    expect(await screen.findByText("Domain to publish: www.example.com")).toBeInTheDocument();
    expect(screen.getByText("Not published")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Publish to MCP" }));

    expect(await screen.findByText("Published: www.example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Stop publishing" }));

    await waitFor(() => expect(screen.getByText("Not published")).toBeInTheDocument());
    expect(calls).toContainEqual({
      cmd: "set_feed_site_domain_approval",
      args: { feedId: "feed-1", approved: true },
    });
    expect(calls).toContainEqual({
      cmd: "set_feed_site_domain_approval",
      args: { feedId: "feed-1", approved: false },
    });
  });

  it("shows Japanese copy and hides publishing for transform-service feeds", async () => {
    await i18n.changeLanguage("ja");
    setupTauriMocks((cmd) => {
      if (cmd === "get_feed_site_domain_approval") {
        return {
          feed_id: "feed-1",
          candidate_domain: null,
          published: false,
          public_site_domain: null,
          source_kind: "transform",
        } satisfies FeedSiteDomainApprovalDto;
      }
      return undefined;
    });

    renderRow();

    expect(await screen.findByText("変換サービス経由の購読はドメインを公開できません。")).toBeInTheDocument();
    expect(screen.getByText("MCP へのドメイン公開")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "MCP に公開" })).not.toBeInTheDocument();
  });

  it("shows an unavailable message when no publishable domain exists and keeps actions disabled", async () => {
    await i18n.changeLanguage("en");
    setupTauriMocks((cmd) => {
      if (cmd === "get_feed_site_domain_approval") {
        return {
          feed_id: "feed-1",
          candidate_domain: null,
          published: false,
          public_site_domain: null,
          source_kind: "unknown",
        } satisfies FeedSiteDomainApprovalDto;
      }
      return undefined;
    });

    renderRow();

    expect(await screen.findByText("This subscription has no publishable site domain.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish to MCP" })).not.toBeInTheDocument();
  });
});
