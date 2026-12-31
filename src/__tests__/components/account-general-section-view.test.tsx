import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vite-plus/test";
import { AccountGeneralSectionView } from "@/components/settings/account-detail/general-section-view";

describe("AccountGeneralSectionView", () => {
  it("renders the account name row and static account info", async () => {
    const user = userEvent.setup();
    const onStartEditingName = vi.fn();

    const { container } = render(
      <AccountGeneralSectionView
        heading="General"
        nameLabel="Description"
        nameValue="Personal FreshRSS"
        editNameTitle="Click to edit"
        isEditingName={false}
        nameDraft="Personal FreshRSS"
        infoRows={[
          { label: "Type", value: "FreshRSS" },
          { label: "Server", value: "https://freshrss.example.com", truncate: true },
        ]}
        onStartEditingName={onStartEditingName}
        onNameDraftChange={() => {}}
        onCommitName={() => {}}
        onCancelName={() => {}}
        saveLabel="Save"
        cancelLabel="Cancel"
        unsavedLabel="Unsaved changes"
        savedLabel="Saved"
        savingLabel="Saving…"
        onNameKeyDown={() => {}}
      />,
    );

    expect(screen.getByRole("heading", { level: 3, name: "General" })).toBeInTheDocument();
    expect(screen.getByText("Description")).toBeInTheDocument();
    const nameInput = screen.getByRole("textbox", { name: "Description" });
    expect(nameInput).toHaveValue("Personal FreshRSS");
    expect(nameInput).toHaveAttribute("readonly");
    expect(nameInput).toHaveClass("h-8", "touch:h-11");
    expect(screen.getByText("Type")).toHaveClass("sm:w-40");
    expect(screen.getByText("Type")).toHaveClass("sm:shrink-0");
    expect(screen.getByText("https://freshrss.example.com")).toBeInTheDocument();
    expect(container.querySelector('[data-surface-card="section"]')).toBeNull();

    await user.click(nameInput);

    expect(onStartEditingName).toHaveBeenCalledTimes(1);
  });

  it("renders a controlled input while editing and delegates input events", () => {
    const onNameDraftChange = vi.fn();
    const onCommitName = vi.fn();
    const onNameKeyDown = vi.fn();

    render(
      <AccountGeneralSectionView
        heading="General"
        nameLabel="Description"
        nameValue="Personal FreshRSS"
        editNameTitle="Click to edit"
        isEditingName={true}
        nameDraft="Personal FreshRSS"
        infoRows={[{ label: "Type", value: "FreshRSS" }]}
        errorMessage="Could not rename the account"
        onStartEditingName={() => {}}
        onNameDraftChange={onNameDraftChange}
        onCommitName={onCommitName}
        onCancelName={() => {}}
        saveLabel="Save"
        cancelLabel="Cancel"
        unsavedLabel="Unsaved changes"
        savedLabel="Saved"
        savingLabel="Saving…"
        onNameKeyDown={onNameKeyDown}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).not.toHaveAttribute("aria-live");
    expect(alert).toHaveClass("border-state-danger-border", "bg-state-danger-surface");
    expect(screen.getByText("Could not rename the account")).toHaveClass("text-sm", "leading-[1.5]");

    const input = screen.getByDisplayValue("Personal FreshRSS");
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    expect(input).toHaveClass("h-8", "touch:h-11");
    expect(input).toHaveClass("w-full");

    fireEvent.change(input, { target: { value: "Renamed account" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(onNameDraftChange).toHaveBeenCalledWith("Renamed account");
    expect(onNameKeyDown).toHaveBeenCalledTimes(1);
    expect(onCommitName).not.toHaveBeenCalled();
  });
});
