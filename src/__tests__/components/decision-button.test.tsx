import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FormEvent } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { DecisionButton, denseDecisionButtonClassName } from "@/design-system";

describe("DecisionButton", () => {
  it("maps keep and delete intents to distinct styles", () => {
    render(
      <>
        <DecisionButton intent="keep">Keep</DecisionButton>
        <DecisionButton intent="delete">Delete</DecisionButton>
      </>,
    );

    expect(screen.getByRole("button", { name: "Keep" })).toHaveClass(
      "border-state-success-border",
      "bg-state-success-surface",
      "text-state-success-foreground",
      "h-8",
      "touch:h-11",
      "text-sm",
      "px-3",
    );
    expect(screen.getByRole("button", { name: "Delete" })).toHaveClass(
      "border-state-danger-border",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
      "h-8",
      "touch:h-11",
      "text-sm",
      "px-3",
    );
  });

  it("keeps disabled state on all intents", () => {
    render(
      <DecisionButton intent="delete" disabled aria-busy="true">
        Delete disabled
      </DecisionButton>,
    );

    const button = screen.getByRole("button", { name: "Delete disabled" });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });

  it("keeps the dense decision width on the shared spacing scale", () => {
    render(
      <DecisionButton intent="neutral" className={denseDecisionButtonClassName}>
        Decide
      </DecisionButton>,
    );

    const button = screen.getByRole("button", { name: "Decide" });
    expect(button).toHaveClass("min-w-30", "sm:min-w-34");
    expect(button.className).not.toContain("min-w-[");
  });

  it("defaults to a non-submit button inside forms", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    });

    render(
      <form onSubmit={onSubmit}>
        <DecisionButton intent="keep">Keep</DecisionButton>
      </form>,
    );

    const button = screen.getByRole("button", { name: "Keep" });
    expect(button).toHaveAttribute("type", "button");

    await user.click(button);

    expect(onSubmit).not.toHaveBeenCalled();
  });
});
