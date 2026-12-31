import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { AddFeedDialog } from "@/components/reader/add-feed-dialog";
import { FeedEditDialog } from "@/components/reader/feed-edit-dialog";
import { AddAccountForm } from "@/components/settings/add-account/controller";
import { APP_STACKING_CLASS_NAMES } from "@/lib/window/window-chrome";

const sampleFolders = [
  { id: "folder-1", account_id: "acc-1", name: "Work", sort_order: 0 },
  { id: "folder-2", account_id: "acc-1", name: "Personal", sort_order: 1 },
];

describe("Form fields", () => {
  beforeEach(() => {
    setupTauriMocks((cmd, args) => {
      switch (cmd) {
        case "list_folders":
          return sampleFolders.filter((folder) => folder.account_id === args.accountId);
        case "discover_feeds":
          return [
            { url: "https://example.com/feed.xml", title: "Tech Blog" },
            { url: "https://example.com/atom.xml", title: "News Feed" },
          ];
        default:
          return undefined;
      }
    });
  });

  afterEach(() => {
    teardownTauriMocks();
  });

  it("add account form inputs expose name attributes after service selection", async () => {
    const user = userEvent.setup();
    render(<AddAccountForm />, { wrapper: createWrapper() });

    // Select FreshRSS from the service picker
    await user.click(screen.getByRole("button", { name: /FreshRSS/ }));

    expect(screen.getByLabelText("Name")).toHaveAttribute("name");
    expect(screen.getByLabelText("Server URL")).toHaveAttribute("name");
    expect(screen.getByLabelText("Username")).toHaveAttribute("name");
    expect(screen.getByLabelText("API password")).toHaveAttribute("name");
  });

  it("add account service picker shows available services", () => {
    render(<AddAccountForm />, { wrapper: createWrapper() });

    expect(screen.getByRole("button", { name: /Local Feeds/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /FreshRSS/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Feedly/ })).not.toBeInTheDocument();
  });

  it("add feed dialog input exposes a name attribute", () => {
    render(<AddFeedDialog open={true} onOpenChange={() => {}} accountId="acc-1" />, { wrapper: createWrapper() });

    expect(screen.getByLabelText("Feed")).toHaveAttribute("name");
  });

  it("add feed dialog folder select exposes an accessible name and selected folder label", async () => {
    const user = userEvent.setup();

    render(<AddFeedDialog open={true} onOpenChange={() => {}} accountId="acc-1" />, { wrapper: createWrapper() });

    const folderSelect = await screen.findByRole("combobox", { name: "Folder" });
    await user.click(folderSelect);
    expect(document.body.querySelector('[data-slot="select-popup"]')).toHaveClass(
      "motion-popup-surface",
      APP_STACKING_CLASS_NAMES.popup,
    );
    expect(document.body.querySelector('[data-slot="select-positioner"]')).toHaveClass(APP_STACKING_CLASS_NAMES.popup);
    await user.click(await screen.findByRole("option", { name: "Work" }));

    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "Folder" })).toHaveTextContent("Work");
    });
  });

  it("add feed dialog discovered feed radios expose accessible names", async () => {
    const user = userEvent.setup();

    render(<AddFeedDialog open={true} onOpenChange={() => {}} accountId="acc-1" />, {
      wrapper: createWrapper(),
    });

    await user.type(screen.getByLabelText("Feed"), "https://example.com");
    await user.click(screen.getByRole("button", { name: "Discover" }));

    await waitFor(() => {
      expect(document.body.querySelector('[role="radio"][aria-label="Tech Blog"]')).not.toBeNull();
      expect(document.body.querySelector('[role="radio"][aria-label="News Feed"]')).not.toBeNull();
    });
  });

  it("shows recovery guidance for an empty discovery and clears it when the URL changes", async () => {
    setupTauriMocks((cmd) => (cmd === "discover_feeds" ? [] : undefined));
    const user = userEvent.setup();
    render(<AddFeedDialog open={true} onOpenChange={() => {}} accountId="acc-1" />, { wrapper: createWrapper() });

    const input = screen.getByLabelText("Feed");
    await user.type(input, "https://example.com");
    await user.click(screen.getByRole("button", { name: "Discover" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "No feeds found. Enter a feed URL directly or try another page.",
      );
    });
    expect(screen.queryByText("Ready to add as feed URL")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add" })).toBeEnabled();

    await user.type(input, "/feed.xml");

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("add feed dialog rejects invalid manual URLs before discovery or submit", async () => {
    const user = userEvent.setup();

    render(<AddFeedDialog open={true} onOpenChange={() => {}} accountId="acc-1" />, {
      wrapper: createWrapper(),
    });

    const input = screen.getByLabelText("Feed");
    await user.type(input, "example.com");

    expect(input).toBeInvalid();
    expect(screen.getByRole("button", { name: "Discover" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  });

  it("feed edit dialog input exposes a name attribute", () => {
    render(<FeedEditDialog feed={sampleFeeds[0]} open={true} onOpenChange={() => {}} />, { wrapper: createWrapper() });

    expect(screen.getByDisplayValue(sampleFeeds[0].title)).toHaveAttribute("name");
  });

  it("feed edit dialog selects expose accessible names and selected labels", async () => {
    render(
      <FeedEditDialog
        feed={{ ...sampleFeeds[0], folder_id: "folder-1", reader_mode: "on", web_preview_mode: "on" }}
        open={true}
        onOpenChange={() => {}}
      />,
      { wrapper: createWrapper() },
    );

    expect(await screen.findByRole("combobox", { name: "Article display" })).toHaveTextContent("Web Preview");
    expect(await screen.findByRole("combobox", { name: "Folder" })).toHaveTextContent("Work");
  });

  it("feed edit dialog offers a default display mode option for inheriting the global setting", async () => {
    const user = userEvent.setup();

    render(
      <FeedEditDialog
        feed={{ ...sampleFeeds[0], reader_mode: "inherit", web_preview_mode: "inherit" }}
        open={true}
        onOpenChange={() => {}}
      />,
      {
        wrapper: createWrapper(),
      },
    );

    await user.click(await screen.findByRole("combobox", { name: "Article display" }));

    expect(await screen.findByRole("option", { name: "Use default" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Article text only" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Article text + Web Preview" })).toBeInTheDocument();
  });

  it("feed edit dialog offers a new folder option even when no folders exist yet", async () => {
    const user = userEvent.setup();

    teardownTauriMocks();
    setupTauriMocks((cmd) => {
      switch (cmd) {
        case "list_folders":
          return [];
        default:
          return undefined;
      }
    });

    render(<FeedEditDialog feed={sampleFeeds[0]} open={true} onOpenChange={() => {}} />, {
      wrapper: createWrapper(),
    });

    await user.click(await screen.findByRole("combobox", { name: "Folder" }));

    expect(await screen.findByRole("option", { name: "New folder…" })).toBeInTheDocument();
  });
});
