import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { sampleAccounts } from "@tests/helpers/fixtures";
import type { RefObject } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { AccountSwitcherMenu } from "@/components/reader/account-switcher-menu";

function createAccountItemRefs(): RefObject<Array<HTMLButtonElement | null>> {
  const current: Array<HTMLButtonElement | null> = [];
  return { current };
}

describe("AccountSwitcherMenu", () => {
  it("renders the selected account with the emphasized sidebar pattern and delegates clicks", async () => {
    const user = userEvent.setup();
    const onSelectAccount = vi.fn();
    const onClose = vi.fn();
    const itemRefs = createAccountItemRefs();

    render(
      <AccountSwitcherMenu
        accounts={sampleAccounts}
        accountStatusLabels={{ "acc-1": "Local only" }}
        selectedAccountId="acc-1"
        menuId="account-switcher-menu"
        menuLabel="Accounts"
        itemRefs={itemRefs}
        onSelectAccount={onSelectAccount}
        onClose={onClose}
      />,
    );

    const menu = screen.getByRole("menu", { name: "Accounts" });
    const localButton = screen.getByRole("menuitemradio", { name: /Local/i });
    const freshRssButton = screen.getByRole("menuitemradio", { name: /FreshRSS/i });

    expect(menu).toHaveClass("rounded-xl");
    expect(menu).toHaveClass("motion-popup-surface");
    expect(menu).toHaveClass("border-border/75");
    expect(menu).toHaveClass("bg-popover");
    expect(menu).toHaveClass("text-popover-foreground");
    expect(menu).toHaveClass("shadow-elevation-2");
    expect(menu).toHaveAttribute("data-open", "");
    expect(menu).toHaveAttribute("data-side", "bottom");
    expect(localButton).toHaveClass("bg-[var(--sidebar-hover-surface)]");
    expect(localButton).toHaveClass("text-sidebar-foreground");
    expect(localButton).toHaveClass("shadow-none");
    expect(localButton).toHaveClass("focus-visible:ring-0");
    expect(localButton).toHaveAttribute("aria-checked", "true");
    expect(freshRssButton).not.toHaveClass("bg-[var(--sidebar-hover-surface)]");
    expect(freshRssButton).toHaveClass("hover:bg-[var(--sidebar-hover-surface)]");
    expect(freshRssButton).toHaveClass("text-sidebar-foreground/88");
    expect(screen.getByText("Local only")).toHaveClass("text-foreground-soft");
    expect(screen.queryByText("local")).toBeNull();
    expect(screen.queryByText("freshrss")).toBeNull();
    expect(screen.getByText("Local only")).toBeInTheDocument();

    await user.click(freshRssButton);

    expect(onSelectAccount).toHaveBeenCalledWith("acc-2");
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it("returns focus to the selected sidebar target with ArrowRight", async () => {
    const onSelectAccount = vi.fn();
    const onClose = vi.fn();
    const itemRefs = createAccountItemRefs();

    render(
      <>
        <button type="button" data-sidebar-selected-target="true" data-feed-id="feed-1">
          Tech Blog
        </button>
        <AccountSwitcherMenu
          accounts={sampleAccounts}
          selectedAccountId="acc-1"
          menuId="account-switcher-menu"
          menuLabel="Accounts"
          itemRefs={itemRefs}
          onSelectAccount={onSelectAccount}
          onClose={onClose}
        />
      </>,
    );

    const localButton = screen.getByRole("menuitemradio", { name: /Local/i });
    localButton.focus();

    fireEvent.keyDown(localButton, { key: "ArrowRight" });

    expect(onClose).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Tech Blog" })).toHaveFocus();
    });
  });
});
