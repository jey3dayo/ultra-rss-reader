import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { UpdaterPendingView } from "@/components/app-shell/updater-pending-view";
import { createSettingsDirtyStateRegistry } from "@/components/settings/hooks/settings-dirty-state-registry";
import { ReleaseNotesDialog } from "@/components/settings/release-notes-dialog";
import { AppToastView } from "@/design-system";
import { resetPendingUpdateForTests } from "@/hooks/updater/updater-pending-coordinator";
import { releaseNotesToastAction, showRestartToast } from "@/hooks/updater/updater-toasts";
import { runManualUpdateCheck } from "@/hooks/use-updater";
import { openReleaseNotes, useReleaseNotesStore } from "@/stores/release-notes-store";
import { useUiStore } from "@/stores/ui-store";
import { version as appVersion } from "../../../package.json";

function renderReleaseNotes() {
  return render(
    <>
      <button type="button" onClick={() => openReleaseNotes("1.2.3")}>
        Release notes
      </button>
      <ReleaseNotesDialog />
    </>,
    { wrapper: createWrapper() },
  );
}

function UpdateResult() {
  const toastMessage = useUiStore((state) => state.toastMessage);
  const clearToast = useUiStore((state) => state.clearToast);
  return toastMessage ? <AppToastView testId="update-result" toastMessage={toastMessage} onClose={clearToast} /> : null;
}

function renderUpdaterNotifications() {
  return render(
    <>
      <UpdateResult />
      <UpdaterPendingView />
      <ReleaseNotesDialog />
    </>,
    { wrapper: createWrapper() },
  );
}

const updateVersion = "123.45.6";
const maintenanceBusy = { type: "UserVisible", kind: "database_maintenance_busy", message: "Maintenance busy" };

describe("ReleaseNotesDialog", () => {
  beforeEach(() => {
    useReleaseNotesStore.setState(useReleaseNotesStore.getInitialState());
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(resetPendingUpdateForTests);

  it("loads history on demand, reuses the listed notes and preserves the settings trigger", async () => {
    const requests: string[] = [];
    setupTauriMocks((cmd, args) => {
      if (cmd === "get_release_notes") {
        requests.push(String(args?.version));
        return { body: "- Current" };
      }
      if (cmd === "get_release_history") {
        requests.push(`page-${args?.page}`);
        return args?.page === 1
          ? { releases: [{ version: "1.2.2", body: null }], has_more: true }
          : { releases: [{ version: "1.2.1", body: "- <b>Older</b>" }], has_more: false };
      }
      return null;
    });
    const user = userEvent.setup();
    renderReleaseNotes();
    const trigger = screen.getByRole("button", { name: "Release notes" });
    await user.click(trigger);
    expect(await screen.findByText("Current")).toBeVisible();
    expect(requests).toEqual(["1.2.3"]);
    await user.click(screen.getByRole("button", { name: "Back to version history" }));
    expect(screen.getByRole("button", { name: "Release notes for v1.2.3" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Release notes for v1.2.3" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Back to version history" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("button", { name: "v1.2.2" }));
    expect(await screen.findByText("No release notes have been published for this version.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Back to version history" }));
    const olderReleases = await screen.findByRole("button", { name: "Older releases" });
    olderReleases.focus();
    await user.keyboard("{Enter}");
    const older = await screen.findByRole("button", { name: "v1.2.1 <b>Older</b>" });
    expect(olderReleases).toHaveFocus();
    expect(olderReleases).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(older.querySelector("b")).toBeNull();
    await user.click(older);
    expect(await screen.findByText("<b>Older</b>")).toBeVisible();
    expect(screen.getByRole("button", { name: "Back to version history" })).toHaveFocus();
    expect(requests).toEqual(["1.2.3", "page-1", "page-2"]);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("keeps one header rhythm and a symmetric back button hit area", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "get_release_notes") return { body: "- Current" };
      if (cmd === "get_release_history") return { releases: [{ version: "1.2.3", body: null }], has_more: false };
      return null;
    });
    const user = userEvent.setup();
    renderReleaseNotes();
    await user.click(screen.getByRole("button", { name: "Release notes" }));
    const dialog = await screen.findByRole("dialog", { name: "Release notes for v1.2.3" });
    const header = dialog.querySelector('[data-slot="dialog-header"]');
    const backButton = within(dialog).getByRole("button", { name: "Back to version history" });

    expect(header).toHaveClass("gap-1", "py-4", "sm:py-4.5");
    expect(header).not.toHaveClass("pt-2.5", "pb-3.5");
    expect(backButton).toHaveClass("px-2.5", "py-2");
    expect(backButton).not.toHaveClass("-ml-2");
    expect(within(dialog).getByRole("heading", { name: "Release notes for v1.2.3" })).toHaveClass("pl-2.5");
  });

  it("uses purchaser-facing notes for Store builds both directly and from history", async () => {
    vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
    const warning = "This version changes the database format. You cannot downgrade after updating.";
    setupTauriMocks((cmd) => {
      if (cmd === "get_release_notes") return { body: `${warning}\n- Feed tags （#1115, #1116, #1117, #1139）` };
      if (cmd === "get_release_history") {
        return {
          releases: [
            {
              version: appVersion,
              body: `${warning}\n## Features\n- Feed tags sync with clients, e.g. Node.js apps. (#1115)`,
            },
            {
              version: "1.2.2",
              body: "- [Earlier changes](https://github.com/jey3dayo/ultra-rss-reader/releases) (#1005)",
            },
          ],
          has_more: false,
        };
      }
      return null;
    });
    const user = userEvent.setup();
    renderReleaseNotes();
    await user.click(screen.getByRole("button", { name: "Release notes" }));
    expect(await screen.findByText("Feed tags")).toBeVisible();
    expect(screen.getByText(warning)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open on GitHub" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Back to version history" }));
    expect(screen.queryByRole("button", { name: "Open on GitHub" })).toBeNull();
    const previous = await screen.findByRole("button", { name: "v1.2.2 Earlier changes" });
    expect(
      screen.getByRole("button", { name: `v${appVersion} Installed Feed tags sync with clients, e.g. Node.js apps.` }),
    ).toBeVisible();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/GitHub|#1005|#1115/i);
    await user.click(previous);
    expect(await screen.findByText("Earlier changes")).toBeVisible();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/GitHub|#1005/i);
    expect(screen.queryByRole("button", { name: "Open on GitHub" })).toBeNull();
  });

  it.each([
    { type: "Retryable", message: "Couldn't connect. Check your internet connection." },
    { type: "UserVisible", message: "Couldn't load release notes. Try again later." },
  ])("keeps Store $type failures within the app", async ({ type, message }) => {
    vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
    setupTauriMocks((cmd) => {
      if (cmd === "get_release_notes") throw { type, message: "GitHub release request failed" };
      return null;
    });
    const user = userEvent.setup();
    renderReleaseNotes();
    await user.click(screen.getByRole("button", { name: "Release notes" }));
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/github/i);
    expect(screen.getByRole("button", { name: "Back to version history" })).toBeEnabled();
  });

  it("keeps the installed version accessible when history fails and allows retry", async () => {
    let failed = false;
    setupTauriMocks((cmd) => {
      if (cmd === "get_release_notes") return { body: "- Current" };
      if (cmd !== "get_release_history") return null;
      if (failed) return { releases: [], has_more: false };
      failed = true;
      throw { type: "UserVisible", message: "GitHub release request returned 403" };
    });
    const user = userEvent.setup();
    renderReleaseNotes();
    await user.click(screen.getByRole("button", { name: "Release notes" }));
    await user.click(screen.getByRole("button", { name: "Back to version history" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load version history");
    expect(screen.getByRole("button", { name: `v${appVersion} Installed` })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No stable releases on this page.")).toBeVisible();
  });

  it("shows loading immediately and renders the version's release body as text", async () => {
    const response = createDeferred<unknown>();
    setupTauriMocks((cmd) => (cmd === "get_release_notes" ? response.promise : null));
    const user = userEvent.setup();
    renderReleaseNotes();

    await user.click(screen.getByRole("button", { name: "Release notes" }));
    const dialog = screen.getByRole("dialog", { name: "Release notes for v1.2.3" });
    expect(within(dialog).getByRole("status")).toHaveTextContent("Loading release notes");
    expect(within(dialog).getByRole("button", { name: "Open on GitHub" })).toBeEnabled();

    await act(async () => response.resolve({ body: "## 🐛 Bug Fixes\n- <strong>Literal text</strong> (#1030)" }));
    expect(within(dialog).getByRole("heading", { name: "Fixes" })).toBeVisible();
    expect(within(dialog).getByRole("listitem")).toHaveTextContent("<strong>Literal text</strong> (#1030)");
    expect(dialog.querySelector("strong")).toBeNull();
    expect(within(dialog).queryByRole("status")).toBeNull();
  });

  it.each([
    { response: { body: null }, feedback: "No release notes have been published for this version." },
    {
      error: { type: "Retryable", message: "Network error: connection failed" },
      feedback: "Couldn't connect to GitHub. Check your internet connection.",
    },
    {
      error: { type: "UserVisible", message: "GitHub release request returned 503" },
      feedback: "Couldn't load release notes from GitHub.",
    },
  ])("keeps the GitHub action accessible when the dialog says $feedback", async ({ response, error, feedback }) => {
    setupTauriMocks((cmd) => {
      if (cmd !== "get_release_notes") return null;
      if (error) throw error;
      return response;
    });
    const user = userEvent.setup();
    renderReleaseNotes();

    await user.click(screen.getByRole("button", { name: "Release notes" }));
    const dialog = screen.getByRole("dialog", { name: "Release notes for v1.2.3" });
    expect(await within(dialog).findByText(feedback)).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "Open on GitHub" })).toBeEnabled();
  });

  it("ignores an earlier request that completes after another version is opened", async () => {
    const slow = createDeferred<unknown>();
    setupTauriMocks((cmd, args) => {
      if (cmd !== "get_release_notes") return null;
      return args?.version === "1.2.3" ? slow.promise : { body: "- Newer result" };
    });
    render(<ReleaseNotesDialog />, { wrapper: createWrapper() });

    act(() => openReleaseNotes("1.2.3"));
    act(() => openReleaseNotes("1.2.4"));
    expect(await screen.findByText("Newer result")).toBeVisible();
    await act(async () => slow.resolve({ body: "- Earlier result" }));
    expect(screen.getByRole("dialog", { name: "Release notes for v1.2.4" })).toHaveTextContent("Newer result");
    expect(screen.queryByText("Earlier result")).toBeNull();
  });

  it("ignores a GitHub opener failure that arrives after a newer click succeeds", async () => {
    const firstOpen = createDeferred<unknown>();
    const secondOpen = createDeferred<unknown>();
    const opens = [firstOpen, secondOpen];
    setupTauriMocks((cmd) => {
      if (cmd === "plugin:opener|open_url") return opens.shift()?.promise;
      if (cmd === "get_release_notes") return { body: "- An update" };
      return null;
    });
    const user = userEvent.setup();
    renderReleaseNotes();

    await user.click(screen.getByRole("button", { name: "Release notes" }));
    const dialog = screen.getByRole("dialog", { name: "Release notes for v1.2.3" });
    const openOnGitHub = within(dialog).getByRole("button", { name: "Open on GitHub" });
    await user.click(openOnGitHub);
    await user.click(openOnGitHub);
    expect(opens).toHaveLength(0);

    await act(async () => secondOpen.resolve(null));
    await act(async () => firstOpen.reject(new Error("First opener failed after the second succeeded")));

    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("restores focus to the reader when the up-to-date toast has been removed", async () => {
    setupTauriMocks((cmd) => (cmd === "get_release_notes" ? { body: "- An update" } : null));
    const user = userEvent.setup();
    let reader: HTMLButtonElement | null = null;
    render(
      <>
        <button
          type="button"
          ref={(element) => {
            reader = element;
          }}
        >
          Reader
        </button>
        <UpdateResult />
        <ReleaseNotesDialog getFallbackFocus={() => reader} />
      </>,
      { wrapper: createWrapper() },
    );

    await act(runManualUpdateCheck);
    const trigger = within(screen.getByTestId("update-result")).getByRole("button", { name: "View changes" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: `Release notes for v${appVersion}` });
    const closeButton = within(dialog).getByRole("button", { name: "Close" });
    await waitFor(() => expect(closeButton).toHaveFocus());
    act(useUiStore.getState().clearToast);
    expect(trigger).not.toBeInTheDocument();
    expect(closeButton).toHaveFocus();

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: `Release notes for v${appVersion}` })).toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: "Reader" })).toHaveFocus());
  });

  it.each([true, false])("restores focus when the toast is still mounted (exiting: %s)", async (ending) => {
    setupTauriMocks((cmd) => (cmd === "get_release_notes" ? { body: "- An update" } : null));
    const user = userEvent.setup();
    const toastMessage = { message: "You're up to date", actions: [releaseNotesToastAction(appVersion)] };
    let reader: HTMLButtonElement | null = null;
    const view = (toastEnding: boolean) => (
      <>
        <button
          type="button"
          ref={(element) => {
            reader = element;
          }}
        >
          Reader
        </button>
        <AppToastView toastMessage={toastMessage} onClose={() => undefined} ending={toastEnding} />
        <ReleaseNotesDialog getFallbackFocus={() => reader} />
      </>
    );
    const { rerender } = render(view(false), { wrapper: createWrapper() });
    const toast = screen.getByTestId("app-toast");
    const trigger = within(toast).getByRole("button", { name: "View changes" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: `Release notes for v${appVersion}` });
    const close = within(dialog).getByRole("button", { name: "Close" });
    await waitFor(() => expect(close).toHaveFocus());

    rerender(view(ending));
    expect(trigger).toBeInTheDocument();
    if (ending) {
      expect(toast).toHaveAttribute("inert");
      expect(toast).toHaveAttribute("aria-hidden", "true");
    }
    await user.keyboard("{Escape}");

    await waitFor(() => expect(ending ? screen.getByRole("button", { name: "Reader" }) : trigger).toHaveFocus());
  });

  it("keeps both pending download actions quiet and retains the close button", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "check_for_update") {
        return {
          version: updateVersion,
          body: "",
          channel: "stable",
          prerelease: false,
          source: "github-latest-json",
          candidate_id: "3",
          requires_confirmation: false,
          prepared: false,
        };
      }
      if (cmd === "download_update") throw maintenanceBusy;
      return cmd === "get_release_notes" ? { body: "- An update" } : null;
    });
    const user = userEvent.setup();
    useUiStore
      .getState()
      .applySyncProgress({ session_id: 1, kind: "manual_all", stage: "started", total: 0, completed: 0 });
    renderUpdaterNotifications();

    await act(runManualUpdateCheck);
    const pending = within(await screen.findByTestId("updater-pending"));
    expect(pending.getByRole("button", { name: "Cancel" })).not.toHaveAttribute("data-action-role");
    expect(pending.getByRole("button", { name: "Close" })).toBeVisible();
    const viewChanges = pending.getByRole("button", { name: "View changes" });
    expect(viewChanges).not.toHaveAttribute("data-action-role");

    await user.click(viewChanges);
    expect(screen.getByRole("dialog", { name: `Release notes for v${updateVersion}` })).toBeVisible();
  });

  it("restores the version's release notes action after canceling a deferred restart", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "restart_app") throw maintenanceBusy;
      return cmd === "get_release_notes" ? { body: "- An update" } : null;
    });
    const user = userEvent.setup();
    useUiStore
      .getState()
      .applySyncProgress({ session_id: 1, kind: "manual_all", stage: "started", total: 0, completed: 0 });
    showRestartToast(updateVersion, true);
    renderUpdaterNotifications();

    await user.click(within(screen.getByTestId("update-result")).getByRole("button", { name: "Restart now" }));
    const pending = within(await screen.findByTestId("updater-pending"));
    await user.click(await pending.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("updater-pending")).toBeNull();

    await user.click(within(screen.getByTestId("update-result")).getByRole("button", { name: "View changes" }));
    expect(screen.getByRole("dialog", { name: `Release notes for v${updateVersion}` })).toBeVisible();
  });

  it("keeps the restart decision pair and a quiet release notes link while settings are dirty", async () => {
    setupTauriMocks((cmd) => (cmd === "get_release_notes" ? { body: "- An update" } : null));
    const user = userEvent.setup();
    const registry = createSettingsDirtyStateRegistry();
    registry.setEntry({ owner: "account", dirty: true, pending: false, blockingReason: null });
    try {
      useUiStore.setState({ settingsOpen: true });
      showRestartToast(updateVersion, true);
      renderUpdaterNotifications();

      await user.click(within(screen.getByTestId("update-result")).getByRole("button", { name: "Restart now" }));
      const toast = within(screen.getByTestId("update-result"));
      expect(toast.getByText("Finish or save the current change before restarting.")).toBeVisible();
      const pair = within(toast.getByTestId("update-result-action-pair"));
      expect(pair.getByRole("button", { name: "Restart" })).toHaveAttribute("data-action-role", "primary");
      expect(pair.getByRole("button", { name: "Later" })).toHaveAttribute("data-action-role", "secondary");
      expect(pair.getAllByRole("button")).toHaveLength(2);

      const viewChanges = toast.getByRole("button", { name: "View changes" });
      expect(viewChanges).not.toHaveAttribute("data-action-role");
      await user.click(viewChanges);
      expect(screen.getByRole("dialog", { name: `Release notes for v${updateVersion}` })).toBeVisible();
    } finally {
      registry.deleteEntry("account");
    }
  });

  it.each([{ updateVersion: null }, { updateVersion: "123.45.6" }])(
    "opens the matching version from the manual update result ($updateVersion)",
    async ({ updateVersion }) => {
      const download = createDeferred<unknown>();
      setupTauriMocks((cmd, args) => {
        switch (cmd) {
          case "check_for_update":
            return updateVersion
              ? {
                  version: updateVersion,
                  body: "",
                  channel: "stable",
                  prerelease: false,
                  source: "github-latest-json",
                  candidate_id: "3",
                  requires_confirmation: false,
                  prepared: false,
                }
              : null;
          case "download_update":
            return download.promise;
          case "get_release_notes":
            return { body: `- Notes loaded for ${args?.version}` };
          default:
            return null;
        }
      });
      const user = userEvent.setup();
      render(
        <>
          <UpdateResult />
          <ReleaseNotesDialog />
        </>,
        { wrapper: createWrapper() },
      );

      await act(runManualUpdateCheck);
      await user.click(within(screen.getByTestId("update-result")).getByRole("button", { name: "View changes" }));
      const version = updateVersion ?? appVersion;
      const dialog = screen.getByRole("dialog", { name: `Release notes for v${version}` });
      expect(await within(dialog).findByText(`Notes loaded for ${version}`)).toBeVisible();
      if (updateVersion) {
        await act(async () => download.resolve(null));
        expect(dialog).toHaveTextContent(`Notes loaded for ${version}`);
        await user.keyboard("{Escape}");
        expect(within(screen.getByTestId("update-result")).getByRole("button", { name: "View changes" })).toBeVisible();
      }
    },
  );
});
