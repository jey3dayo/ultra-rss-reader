import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { resolveAccountDescription } from "@/components/settings/accounts-nav-model";
import { type AccountNavItem, AccountsNavView } from "@/components/settings/accounts-nav-view";

describe("AccountsNavView", () => {
  it("resolves account descriptions for multiple accounts", () => {
    expect(
      resolveAccountDescription(
        {
          id: "acc-1",
          name: "FreshRSS",
          kind: "freshrss",
          username: "alice",
          serverUrl: "https://freshrss.example.com/api/greader.php",
          isActive: false,
        },
        true,
      ),
    ).toBe("alice");
    expect(
      resolveAccountDescription(
        {
          id: "acc-2",
          name: "debug",
          kind: "freshrss",
          username: "debug",
          serverUrl: "https://feeds.example.com/api/greader.php",
          isActive: false,
        },
        true,
      ),
    ).toBe("feeds.example.com");
    expect(
      resolveAccountDescription(
        {
          id: "acc-3",
          name: "Archive",
          kind: "local",
          isActive: false,
        },
        true,
      ),
    ).toBeNull();
  });

  it("does not resolve account descriptions for a single account", () => {
    expect(
      resolveAccountDescription(
        {
          id: "acc-1",
          name: "FreshRSS",
          kind: "freshrss",
          username: "alice",
          serverUrl: "https://freshrss.example.com/api/greader.php",
          isActive: true,
        },
        false,
      ),
    ).toBeNull();
  });

  it("resolves server host descriptions without exposing unsafe raw URL details", () => {
    expect(
      resolveAccountDescription(
        {
          id: "acc-trimmed",
          name: "debug",
          kind: "freshrss",
          username: "debug",
          serverUrl: " \nhttps://feeds.example.com/api/greader.php\t ",
          isActive: false,
        },
        true,
      ),
    ).toBe("feeds.example.com");
    expect(
      resolveAccountDescription(
        {
          id: "acc-userinfo",
          name: "debug",
          kind: "freshrss",
          username: "debug",
          serverUrl: "https://alice:secret@feeds.example.com/api/greader.php",
          isActive: false,
        },
        true,
      ),
    ).toBe("feeds.example.com");
    expect(
      resolveAccountDescription(
        {
          id: "acc-malformed",
          name: "debug",
          kind: "freshrss",
          username: "debug",
          serverUrl: "not a\nurl",
          isActive: false,
        },
        true,
      ),
    ).toBeNull();
  });

  it("hides account descriptions when there is only one account", () => {
    render(
      <AccountsNavView
        accounts={[
          {
            id: "acc-1",
            name: "FreshRSS",
            kind: "freshrss",
            username: "alice",
            serverUrl: "https://freshrss.example.com/api/greader.php",
            isActive: true,
          },
        ]}
        addAccountLabel="Add account…"
        isAddAccountActive={false}
        onSelectAccount={vi.fn()}
        onAddAccount={vi.fn()}
      />,
    );

    const accountButton = screen.getByRole("button", { name: /^FreshRSS$/i });

    expect(within(accountButton).queryByText("alice", { exact: true })).not.toBeInTheDocument();
    expect(
      within(accountButton).queryByText("freshrss.example.com", {
        exact: true,
      }),
    ).not.toBeInTheDocument();
  });

  it("shows account descriptions only when multiple accounts need disambiguation", () => {
    const onSelectAccount = vi.fn();
    const onAddAccount = vi.fn();
    const accounts: AccountNavItem[] = [
      { id: "acc-1", name: "Local", kind: "local", isActive: true },
      {
        id: "acc-2",
        name: "FreshRSS",
        kind: "FrEsHrSs",
        username: "alice",
        serverUrl: "https://freshrss.example.com/api/greader.php",
        isActive: false,
      },
      {
        id: "acc-3",
        name: "debug",
        kind: "unknown",
        username: "debug",
        serverUrl: "https://feeds.example.com/api/greader.php",
        isActive: false,
      },
      { id: "acc-4", name: "Archive", kind: "unknown", isActive: false },
    ];

    render(
      <AccountsNavView
        accounts={accounts}
        addAccountLabel="Add account…"
        isAddAccountActive={false}
        onSelectAccount={onSelectAccount}
        onAddAccount={onAddAccount}
      />,
    );

    const localButton = screen.getByRole("button", { name: /^Local$/i });
    const freshRssButton = screen.getByRole("button", {
      name: /^FreshRSS alice$/i,
    });
    const debugButton = screen.getByRole("button", {
      name: /^debug feeds\.example\.com$/i,
    });
    const archiveButton = screen.getByRole("button", { name: /^Archive$/i });
    const addAccountButton = screen.getByRole("button", {
      name: "Add account…",
    });

    expect(within(localButton).getAllByText("Local", { exact: true })).toHaveLength(1);
    expect(within(freshRssButton).getByText("alice", { exact: true })).toHaveClass(
      "text-[var(--sidebar-foreground-tertiary)]",
    );
    expect(within(freshRssButton).queryByText("FrEsHrSs", { exact: true })).not.toBeInTheDocument();
    expect(within(debugButton).getByText("feeds.example.com", { exact: true })).toHaveClass(
      "text-[var(--sidebar-foreground-tertiary)]",
    );
    expect(within(localButton).queryByText("Local", { exact: true })).toBeInTheDocument();
    expect(within(archiveButton).queryByText("Account", { exact: true })).not.toBeInTheDocument();
    expect(localButton).toHaveClass("rounded-md");
    expect(localButton).toHaveClass("text-(length:--font-size-sm)");
    expect(localButton).toHaveClass("focus-visible:ring-2", "focus-visible:ring-focus-ring");
    expect(freshRssButton).toHaveClass("rounded-md");
    expect(debugButton).toHaveClass("rounded-md");
    expect(addAccountButton).toHaveClass("rounded-md");
    expect(addAccountButton).toHaveClass("shrink-0");
    expect(localButton).toHaveAttribute("aria-current", "page");
    expect(localButton).not.toHaveAttribute("aria-pressed");
    expect(freshRssButton).not.toHaveAttribute("aria-current");
    expect(freshRssButton).not.toHaveAttribute("aria-pressed");
    expect(addAccountButton).not.toHaveAttribute("aria-current");
    expect(addAccountButton).not.toHaveAttribute("aria-pressed");
    expect(localButton.querySelector("span")?.className).toContain("size-7");
    expect(freshRssButton.querySelector("span")?.className).toContain("size-7");
    expect(debugButton.querySelector("span")?.className).toContain("bg-surface-1/72");
    expect(within(freshRssButton).getByText("alice")).toHaveClass("text-[var(--sidebar-foreground-tertiary)]");
    expect(localButton).toHaveClass(
      "before:left-0",
      "before:w-0.5",
      "before:bg-border-strong/70",
      "before:opacity-70",
      "shadow-none",
    );
    expect(localButton).toHaveClass("bg-[image:var(--sidebar-selection-gradient)]");
    expect(addAccountButton.parentElement).toHaveClass("flex");
    expect(addAccountButton.parentElement).toHaveClass("flex-wrap");
    expect(addAccountButton.parentElement).toHaveClass("overflow-visible");

    fireEvent.click(freshRssButton);
    fireEvent.click(addAccountButton);

    expect(onSelectAccount).toHaveBeenCalledWith("acc-2");
    expect(onAddAccount).toHaveBeenCalledOnce();
  });

  it("does not report account selection or add account while disabled", () => {
    const onSelectAccount = vi.fn();
    const onAddAccount = vi.fn();

    render(
      <AccountsNavView
        accounts={[
          { id: "acc-1", name: "Local", kind: "local", isActive: true },
          {
            id: "acc-2",
            name: "FreshRSS",
            kind: "freshrss",
            username: "alice",
            serverUrl: "https://freshrss.example.com/api/greader.php",
            isActive: false,
          },
        ]}
        addAccountLabel="Add account…"
        isAddAccountActive={false}
        onSelectAccount={onSelectAccount}
        onAddAccount={onAddAccount}
        disabled
      />,
    );

    const freshRssButton = screen.getByRole("button", {
      name: /^FreshRSS alice$/i,
    });
    const addAccountButton = screen.getByRole("button", {
      name: "Add account…",
    });

    expect(freshRssButton).toBeDisabled();
    expect(addAccountButton).toBeDisabled();

    fireEvent.click(freshRssButton);
    fireEvent.click(addAccountButton);

    expect(onSelectAccount).not.toHaveBeenCalled();
    expect(onAddAccount).not.toHaveBeenCalled();
  });

  it("toggles an account's sync from a switch that does not select the row", () => {
    const onSelectAccount = vi.fn();
    const onToggleAccountSync = vi.fn();
    render(
      <AccountsNavView
        accounts={[
          { id: "acc-1", name: "FreshRSS", kind: "freshrss", isActive: false, syncEnabled: true },
          { id: "acc-local", name: "Local", kind: "local", isActive: false, syncEnabled: false },
        ]}
        addAccountLabel="Add account…"
        isAddAccountActive={false}
        onSelectAccount={onSelectAccount}
        onAddAccount={vi.fn()}
        syncToggleLabel="Sync"
        onToggleAccountSync={onToggleAccountSync}
      />,
    );

    const toggle = screen.getByRole("switch", { name: "FreshRSS Sync" });
    const localToggle = screen.getByRole("switch", { name: "Local Sync" });
    expect(toggle).toBeChecked();
    expect(localToggle).not.toBeChecked();
    expect(screen.getAllByRole("switch")).toHaveLength(2);

    fireEvent.click(localToggle);

    expect(onToggleAccountSync).toHaveBeenCalledWith("acc-local", true);
    expect(onSelectAccount).not.toHaveBeenCalled();
  });

  it("disables the sync toggle for a quarantined account with an accessible reason while keeping navigation", () => {
    const onSelectAccount = vi.fn();
    const onToggleAccountSync = vi.fn();
    const disabledReason = "Sync settings can't be changed for quarantined accounts.";
    render(
      <AccountsNavView
        accounts={[
          {
            id: "acc-broken",
            name: "Broken",
            kind: "unknown",
            isActive: false,
            syncEnabled: true,
            quarantined: true,
          },
          { id: "acc-ok", name: "Healthy", kind: "FreshRss", isActive: false, syncEnabled: true },
        ]}
        addAccountLabel="Add account…"
        isAddAccountActive={false}
        onSelectAccount={onSelectAccount}
        onAddAccount={vi.fn()}
        syncToggleLabel="Sync"
        syncToggleDisabledReason={disabledReason}
        onToggleAccountSync={onToggleAccountSync}
      />,
    );

    const brokenToggle = screen.getByRole("switch", { name: "Broken Sync" });
    const healthyToggle = screen.getByRole("switch", { name: "Healthy Sync" });
    expect(brokenToggle).toHaveAttribute("aria-disabled", "true");
    expect(brokenToggle).toHaveAccessibleDescription(disabledReason);
    expect(healthyToggle).not.toHaveAttribute("aria-disabled");

    fireEvent.click(brokenToggle);
    fireEvent.click(healthyToggle);
    expect(onToggleAccountSync).toHaveBeenCalledTimes(1);
    expect(onToggleAccountSync).toHaveBeenCalledWith("acc-ok", false);

    fireEvent.click(screen.getByRole("button", { name: /^Broken$/i }));
    expect(onSelectAccount).toHaveBeenCalledWith("acc-broken");
  });
});
