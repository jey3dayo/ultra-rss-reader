import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { AccountConfigFormView } from "@/components/settings/add-account/account-config-form-view";
import { AddAccountFormView } from "@/components/settings/add-account/form-view";

describe("AddAccountFormView", () => {
  it("renders credential fields only when a credentials section is provided", () => {
    const { container, rerender } = render(
      <AddAccountFormView
        title="Add account"
        accountHeading="Account"
        accountType={{
          label: "Type",
          name: "account-type",
          value: "Local",
          options: [
            { value: "Local", label: "Local" },
            { value: "FreshRss", label: "FreshRSS" },
          ],
          onChange: () => {},
          disabled: false,
        }}
        accountName={{
          label: "Name",
          name: "account-name",
          value: "Local",
          placeholder: "Local",
          onChange: () => {},
          disabled: false,
        }}
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.queryByLabelText("Server URL")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-surface-card="section"]')).toHaveLength(1);

    rerender(
      <AddAccountFormView
        title="Add account"
        accountHeading="Account"
        accountType={{
          label: "Type",
          name: "account-type",
          value: "FreshRss",
          options: [
            { value: "Local", label: "Local" },
            { value: "FreshRss", label: "FreshRSS" },
          ],
          onChange: () => {},
          disabled: false,
        }}
        accountName={{
          label: "Name",
          name: "account-name",
          value: "Work RSS",
          placeholder: "FreshRss",
          onChange: () => {},
          disabled: false,
        }}
        credentialsSection={{
          heading: "FreshRSS",
          serverUrl: {
            label: "Server URL",
            name: "server-url",
            autoComplete: "url",
            value: "https://example.com",
            placeholder: "https://your-freshrss.com",
            onChange: () => {},
            disabled: false,
          },
          credential: {
            label: "Username",
            name: "username",
            autoComplete: "username",
            value: "alice",
            onChange: () => {},
            disabled: false,
          },
          password: {
            label: "Password",
            name: "password",
            value: "secret",
            type: "password",
            autoComplete: "current-password",
            onChange: () => {},
            disabled: false,
          },
        }}
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "Add account" })).toBeInTheDocument();
    expect(container.querySelector('[data-slot="scroll-area-content"]')).not.toHaveClass("max-w-[640px]");
    expect(screen.getByRole("combobox", { name: "Type" })).toHaveTextContent("FreshRSS");
    expect(screen.getByLabelText("Server URL")).toHaveValue("https://example.com");
    expect(screen.getByLabelText("Name")).toHaveClass("w-full");
    expect(screen.getByLabelText("Server URL")).toHaveClass("w-full");
    expect(screen.getByLabelText("Username")).toHaveClass("w-full");
    expect(screen.getByLabelText("Password")).toHaveClass("w-full");
    expect(screen.getByLabelText("Server URL")).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByLabelText("Username")).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByLabelText("Password")).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByText("Server URL")).toHaveClass("sm:w-40");
    expect(screen.getByLabelText("Username")).toHaveValue("alice");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Server URL")).toHaveAttribute("autocomplete", "url");
    expect(screen.getByLabelText("Username")).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
    for (const label of ["Server URL", "Username", "Password"]) {
      const input = screen.getByLabelText(label);
      expect(input).not.toHaveAttribute("data-1p-ignore");
      expect(input).not.toHaveAttribute("data-lpignore");
      expect(input).not.toHaveAttribute("data-form-type");
    }
    expect(container.querySelectorAll('[data-surface-card="section"]')).toHaveLength(2);
  });

  it("delegates field changes and form actions", async () => {
    const user = userEvent.setup();
    const onTypeChange = vi.fn();
    const onNameChange = vi.fn();
    const onSubmit = vi.fn();
    const onCancel = vi.fn();

    render(
      <AddAccountFormView
        title="Add account"
        accountHeading="Account"
        accountType={{
          label: "Type",
          name: "account-type",
          value: "Local",
          options: [
            { value: "Local", label: "Local" },
            { value: "FreshRss", label: "FreshRSS" },
          ],
          onChange: onTypeChange,
          disabled: false,
        }}
        accountName={{
          label: "Name",
          name: "account-name",
          value: "",
          placeholder: "Local",
          onChange: onNameChange,
          disabled: false,
        }}
        errorMessage="Server URL is required"
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onSubmit={onSubmit}
        onCancel={onCancel}
      />,
    );

    await user.click(screen.getByRole("combobox", { name: "Type" }));
    await user.click(await screen.findByRole("option", { name: "FreshRSS" }));
    await user.type(screen.getByLabelText("Name"), "Work RSS");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onTypeChange).toHaveBeenCalledWith("FreshRss");
    expect(onNameChange).toHaveBeenCalledWith("W");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    const errorAlert = screen.getByRole("alert");
    expect(errorAlert).toHaveTextContent("Server URL is required");
    expect(errorAlert).toHaveAttribute("aria-live", "assertive");
    expect(errorAlert).toHaveClass("border-state-danger-border", "bg-state-danger-surface");
  });

  it("associates field errors with their input row", () => {
    render(
      <AddAccountFormView
        title="Add account"
        accountHeading="Account"
        accountType={{
          label: "Type",
          name: "account-type",
          value: "FreshRss",
          options: [{ value: "FreshRss", label: "FreshRSS" }],
          onChange: () => {},
          disabled: false,
        }}
        accountName={{
          label: "Name",
          name: "account-name",
          value: "",
          placeholder: "FreshRSS",
          onChange: () => {},
          disabled: false,
        }}
        credentialsSection={{
          heading: "Server",
          serverUrl: {
            label: "Server URL",
            name: "server-url",
            value: "",
            placeholder: "https://freshrss.example.com",
            onChange: () => {},
            disabled: false,
            errorText: "Server URL is required",
          },
          credential: {
            label: "Username",
            name: "username",
            value: "",
            onChange: () => {},
            disabled: false,
          },
          password: {
            label: "Password",
            name: "password",
            value: "",
            onChange: () => {},
            disabled: false,
          },
        }}
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );

    const serverUrlInput = screen.getByLabelText("Server URL");
    const fieldError = screen.getByText("Server URL is required");

    expect(serverUrlInput).toHaveAttribute("aria-invalid", "true");
    expect(serverUrlInput).toHaveAttribute("aria-errormessage", fieldError.id);
    expect(fieldError).toHaveClass("text-state-danger-foreground");
  });

  it("uses native form submit semantics without browser navigation", () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <AddAccountFormView
        title="Add account"
        accountHeading="Account"
        accountType={{
          label: "Type",
          name: "account-type",
          value: "Local",
          options: [{ value: "Local", label: "Local" }],
          onChange: () => {},
          disabled: false,
        }}
        accountName={{
          label: "Name",
          name: "account-name",
          value: "Local",
          placeholder: "Local",
          onChange: () => {},
          disabled: false,
        }}
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );

    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    const submitEvent = new Event("submit", { bubbles: true, cancelable: true });
    const dispatchResult = form?.dispatchEvent(submitEvent);

    expect(dispatchResult).toBe(false);
    expect(submitEvent.defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("announces account setup errors from the config step", () => {
    render(
      <AccountConfigFormView
        title="Configure Account"
        backLabel="Back"
        backAriaLabel="Back to services"
        accountHeading="Account"
        accountName={{
          label: "Name",
          name: "account-name",
          value: "Work RSS",
          placeholder: "FreshRSS",
          onChange: () => {},
          disabled: false,
        }}
        errorMessage="Connection failed"
        cancelLabel="Cancel"
        submitLabel="Add"
        submittingLabel="Adding…"
        submitting={false}
        onBack={() => {}}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );

    const errorAlert = screen.getByRole("alert");
    expect(errorAlert).toHaveTextContent("Connection failed");
    expect(errorAlert).toHaveAttribute("aria-live", "assertive");
    expect(errorAlert).toHaveClass("border-state-danger-border", "bg-state-danger-surface", "motion-content-swap");
    expect(errorAlert).toHaveAttribute("data-motion-phase", "entering");
  });
});

describe("AccountConfigFormView", () => {
  it("renders the shared page heading and keeps the back button outside the form", () => {
    const { container } = render(
      <AccountConfigFormView
        title="FreshRSS"
        backLabel="Back"
        backAriaLabel="Back to services"
        accountHeading="Account"
        accountName={{
          label: "Name",
          name: "account-name",
          value: "Work RSS",
          placeholder: "FreshRSS",
          onChange: () => {},
          disabled: false,
        }}
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onBack={() => {}}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("heading", { level: 2, name: "FreshRSS" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 3, name: "FreshRSS" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to services" }).closest("form")).toBeNull();
    const scrollContent = container.querySelector('[data-slot="scroll-area-content"]');
    expect(scrollContent).toHaveClass("w-full", "px-5", "sm:px-6");
    expect(scrollContent).not.toHaveClass("max-w-[640px]", "mx-auto");
  });

  it("uses native form submit semantics without browser navigation", () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <AccountConfigFormView
        title="Configure Account"
        backLabel="Back"
        backAriaLabel="Back to services"
        accountHeading="Account"
        accountName={{
          label: "Name",
          name: "account-name",
          value: "Work RSS",
          placeholder: "FreshRSS",
          onChange: () => {},
          disabled: false,
        }}
        credentialsSection={{
          heading: "FreshRSS",
          serverUrl: {
            label: "Server URL",
            name: "server-url",
            value: "https://example.com",
            placeholder: "https://your-freshrss.com",
            onChange: () => {},
            disabled: false,
          },
          credential: {
            label: "Username",
            name: "username",
            value: "alice",
            onChange: () => {},
            disabled: false,
          },
          password: {
            label: "Password",
            name: "password",
            value: "secret",
            type: "password",
            onChange: () => {},
            disabled: false,
          },
        }}
        submitLabel="Add"
        submittingLabel="Adding…"
        cancelLabel="Cancel"
        submitting={false}
        onBack={() => {}}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );

    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    const submitEvent = new Event("submit", { bubbles: true, cancelable: true });
    const dispatchResult = form?.dispatchEvent(submitEvent);

    expect(dispatchResult).toBe(false);
    expect(submitEvent.defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
