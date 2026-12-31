import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { describe, expect, it, vi } from "vite-plus/test";
import { PreferenceSaveFailureBanner } from "@/components/settings/preference-save-failure-banner";

describe("PreferenceSaveFailureBanner", () => {
  it("announces the failure as an alert with its message", () => {
    render(<PreferenceSaveFailureBanner message="Couldn't save" retryLabel="Retry" onRetry={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save");
  });

  it("uses the content pane inset and reserves the same scrollbar gutter as the content", () => {
    render(<PreferenceSaveFailureBanner message="Couldn't save" retryLabel="Retry" onRetry={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    const alert = screen.getByRole("alert");
    const frame = alert.parentElement;

    expect(frame).toHaveClass(
      "px-5",
      "sm:px-6",
      "overflow-hidden",
      "[scrollbar-gutter:stable_both-edges]",
      "pt-4",
      "pb-4",
    );
    expect(alert).not.toHaveClass("mx-5", "sm:mx-6", "sm:mx-8");
  });

  it("reports the retry through onRetry", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<PreferenceSaveFailureBanner message="Couldn't save" retryLabel="Retry" onRetry={onRetry} />, {
      wrapper: createWrapper(),
    });

    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
