import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Globe } from "lucide-react";
import { describe, expect, it, vi } from "vite-plus/test";
import {
  IconToolbarButton,
  IconToolbarMenuTrigger,
  IconToolbarSurfaceButton,
  IconToolbarToggle,
  TooltipProvider,
} from "@/design-system";
import { Menu } from "@/design-system/menu";

describe("IconToolbarControl", () => {
  it("renders a shared icon button with tooltip semantics and click handling", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <TooltipProvider>
        <IconToolbarButton label="Copy link" onClick={onClick}>
          <Globe className="size-4" />
        </IconToolbarButton>
      </TooltipProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Copy link" }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("keeps compact toolbar buttons on the shared pointer target contract", () => {
    render(
      <TooltipProvider>
        <IconToolbarButton label="Copy link" onClick={vi.fn()}>
          <Globe className="size-4" />
        </IconToolbarButton>
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: "Copy link" })).toHaveClass("size-8", "touch:size-11", "shrink-0");
    expect(screen.getByRole("button", { name: "Copy link" })).not.toHaveClass("md:size-8");
  });

  it("keeps tooltip semantics but does not activate aria-disabled icon buttons by click or keyboard", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <TooltipProvider>
        <IconToolbarButton label="Sync now" onClick={onClick} ariaDisabled>
          <Globe className="size-4" />
        </IconToolbarButton>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Sync now" });

    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();

    await user.hover(button);
    expect(await screen.findByText("Sync now")).toHaveClass("motion-popup-surface");

    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onClick).not.toHaveBeenCalled();
  });

  it("renders tooltips with the shared popup motion surface", async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <IconToolbarButton label="Copy link" onClick={vi.fn()}>
          <Globe className="size-4" />
        </IconToolbarButton>
      </TooltipProvider>,
    );

    await user.hover(screen.getByRole("button", { name: "Copy link" }));

    expect(await screen.findByText("Copy link")).toHaveClass("motion-popup-surface");
  });

  it("renders a shared icon toggle with accent pressed styling", () => {
    render(
      <TooltipProvider>
        <IconToolbarToggle label="Close browser window" pressed={true} pressedTone="accent" onPressedChange={vi.fn()}>
          <Globe className="size-4" />
        </IconToolbarToggle>
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: "Close browser window" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Close browser window" })).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:text-primary",
      "data-[pressed]:active:text-primary",
      "data-[pressed]:hover:bg-transparent",
      "data-[pressed]:focus-visible:bg-transparent",
      "active:text-foreground",
    );
  });

  it("uses neutral pressed styling by default for shared toggles", () => {
    render(
      <TooltipProvider>
        <IconToolbarToggle label="Toggle read" pressed={true} onPressedChange={vi.fn()}>
          <Globe className="size-4" />
        </IconToolbarToggle>
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: "Toggle read" })).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:text-foreground",
      "data-[pressed]:hover:bg-transparent",
      "data-[pressed]:focus-visible:bg-transparent",
    );
  });

  it("keeps starred pressed styling on the same active shell for shared toolbar toggles", () => {
    render(
      <TooltipProvider>
        <IconToolbarToggle label="Toggle star" pressed={true} pressedTone="starred" onPressedChange={vi.fn()}>
          <Globe className="size-4" />
        </IconToolbarToggle>
      </TooltipProvider>,
    );

    expect(screen.getByRole("button", { name: "Toggle star" })).toHaveClass(
      "data-[pressed]:bg-transparent",
      "data-[pressed]:text-[var(--semantic-tone-starred-content-foreground)]",
      "data-[pressed]:active:text-[var(--semantic-tone-starred-content-foreground)]",
      "data-[pressed]:hover:bg-transparent",
      "data-[pressed]:focus-visible:bg-transparent",
    );
  });

  it("allows a tooltip label that differs from the aria label", async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <IconToolbarButton label="Sync now" tooltipLabel="Refresh subscriptions" onClick={vi.fn()}>
          <Globe className="size-4" />
        </IconToolbarButton>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Sync now" });
    await user.hover(button);

    expect(await screen.findByText("Refresh subscriptions")).toBeInTheDocument();
  });

  it("passes toolbar tooltip placement through to the shared popup", async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <IconToolbarSurfaceButton label="Open in External Browser" onClick={vi.fn()} tooltipSide="left">
          <Globe className="size-4" />
        </IconToolbarSurfaceButton>
      </TooltipProvider>,
    );

    await user.hover(screen.getByRole("button", { name: "Open in External Browser" }));

    expect(await screen.findByText("Open in External Browser")).toHaveAttribute("data-app-tooltip-side", "left");
  });

  it("renders a shared icon menu trigger with tooltip semantics", async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <Menu.Root>
          <IconToolbarMenuTrigger label="Share">
            <Globe className="size-4" />
          </IconToolbarMenuTrigger>
          <Menu.Portal>
            <Menu.Positioner>
              <Menu.Popup>
                <Menu.Item>Copy link</Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </TooltipProvider>,
    );

    const menuTrigger = screen.getByRole("button", { name: "Share" });
    expect(menuTrigger).toHaveClass(
      "motion-interactive-surface",
      "inline-flex",
      "size-8",
      "touch:size-11",
      "rounded-md",
      "text-foreground-soft",
    );
    expect(menuTrigger).not.toHaveClass("md:size-8");
    expect(menuTrigger).not.toHaveClass("text-muted-foreground");

    await user.click(menuTrigger);

    expect(await screen.findByText("Copy link")).toBeInTheDocument();
  });

  it("renders a shared overlay surface button with the same icon treatment used by browser chrome", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <TooltipProvider>
        <IconToolbarSurfaceButton label="Close Web Preview" onClick={onClick}>
          <Globe className="size-4" />
        </IconToolbarSurfaceButton>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Close Web Preview" });
    const surface = button.closest("[data-overlay-shell='action']");

    expect(surface).toHaveClass("motion-pressable-surface", "rounded-lg", "size-8", "touch:size-11");
    expect(surface).not.toHaveClass("md:size-8");
    expect(button).toHaveClass(
      "motion-interactive-surface",
      "size-8",
      "touch:size-11",
      "rounded-lg",
      "text-inherit",
      "disabled:opacity-50",
      "disabled:text-foreground-muted",
    );
    expect(button).not.toHaveClass("md:size-8");

    await user.click(button);

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("supports a chrome variant for borderless browser chrome buttons with visible keyboard focus", async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <IconToolbarSurfaceButton label="Web back" onClick={vi.fn()} variant="chrome">
          <Globe className="size-4" />
        </IconToolbarSurfaceButton>
      </TooltipProvider>,
    );

    const button = screen.getByRole("button", { name: "Web back" });
    const surface = button.closest("[data-overlay-shell='action']");

    expect(surface).toHaveClass("bg-transparent", "shadow-none");
    expect(surface).not.toHaveClass("border");
    expect(surface).not.toHaveClass("border-transparent");
    expect(surface?.className).toContain("hover:bg-transparent");
    expect(surface?.className).toContain("has-[:active]:bg-transparent");
    expect(surface?.className).toContain("has-[:focus-visible]:ring-2");
    expect(surface?.className).toContain("has-[:focus-visible]:ring-focus-ring");

    await user.tab();
    expect(button).toHaveFocus();
  });
});
