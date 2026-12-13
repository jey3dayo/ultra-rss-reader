import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vitest";
import { ReleaseNotesDialog } from "@/components/settings/release-notes-dialog";
import { AppToastView } from "@/design-system";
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

describe("ReleaseNotesDialog", () => {
  beforeEach(() => {
    useReleaseNotesStore.setState(useReleaseNotesStore.getInitialState());
    useUiStore.setState(useUiStore.getInitialState());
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

    await act(async () => response.resolve({ body: "## 🐛 Bug Fixes\n- <strong>Literal text</strong>" }));
    expect(within(dialog).getByRole("heading", { name: "Fixes" })).toBeVisible();
    expect(within(dialog).getByRole("listitem")).toHaveTextContent("<strong>Literal text</strong>");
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
    act(useUiStore.getState().clearToast);
    expect(trigger).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: `Release notes for v${appVersion}` })).toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: "Reader" })).toHaveFocus());
  });

  it.each([{ updateVersion: null }, { updateVersion: "123.45.6" }])(
    "opens the matching version from the manual update result ($updateVersion)",
    async ({ updateVersion }) => {
      const download = createDeferred<unknown>();
      setupTauriMocks((cmd, args) => {
        switch (cmd) {
          case "check_for_update":
            return updateVersion
              ? { version: updateVersion, body: "", channel: "stable", prerelease: false, source: "github-latest-json" }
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
