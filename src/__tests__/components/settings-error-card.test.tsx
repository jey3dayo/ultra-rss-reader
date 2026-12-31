import { render, screen } from "@testing-library/react";
import { expect, it } from "vite-plus/test";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";

it("preserves implicit and explicit alert announcements", () => {
  const { rerender } = render(<SettingsErrorCard message="Save failed" />);
  expect(screen.getByRole("alert")).not.toHaveAttribute("aria-live");

  rerender(<SettingsErrorCard message="Save failed" ariaLive="assertive" />);
  expect(screen.getByRole("alert")).toHaveAttribute("aria-live", "assertive");
});
