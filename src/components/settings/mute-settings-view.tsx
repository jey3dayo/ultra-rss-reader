import { cn } from "cn";
import { AlertTriangle, Trash2 } from "lucide-react";
import type { FormEvent } from "react";
import type { MuteKeywordScope } from "@/api/schemas";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsEditorGrid } from "@/components/settings/shared/settings-editor-grid";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_CONTROL_SURFACE_CLASS,
  SETTINGS_DIVIDER_CLASS,
  SETTINGS_LIST_ROW_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import { MOTION_CONTENT_SWAP_CLASS_NAME, MOTION_DATA_PHASE_ATTRIBUTE, MOTION_PHASE_ENTERING } from "@/constants/motion";
import {
  ActionSelectControl,
  ConfirmDialogView,
  GradientSwitch,
  Input,
  LabeledControlRow,
  SettingsInfoPopover,
  SurfaceCard,
} from "@/design-system";
import { handleMuteKeywordScopeSelectValue } from "./mute-keyword-scope-select";

type MuteSettingsScopeOption = {
  value: MuteKeywordScope;
  label: string;
};

type MuteSettingsKeywordRow = {
  id: string;
  keyword: string;
  scope: MuteKeywordScope;
};

export type MuteSettingsViewProps = {
  title: string;
  addHeading: string;
  intro: string;
  keywordLabel: string;
  keywordHint: string;
  keywordHelp: string;
  keywordInfoAriaLabel: string;
  keywordValue: string;
  keywordPlaceholder: string;
  scopeAriaLabel: string;
  scopeValue: MuteKeywordScope;
  scopeOptions: MuteSettingsScopeOption[];
  addLabel: string;
  addPendingLabel?: string;
  onKeywordChange: (value: string) => void;
  onScopeChange: (value: MuteKeywordScope) => void;
  onAdd: () => void;
  addDisabled: boolean;
  addPending?: boolean;
  addErrorMessage?: string | null;
  savedHeading: string;
  emptyState: string;
  hasSavedList?: boolean;
  loadingMessage?: string;
  loadRecovery?: { message: string; retryLabel: string; retrying: boolean; onRetry: () => void };
  rules: MuteSettingsKeywordRow[];
  ruleScopeErrorMessage?: string | null;
  savedScopeAriaLabel: (keyword: string) => string;
  onRuleScopeChange: (ruleId: string, scope: MuteKeywordScope) => void;
  deleteLabel: string;
  onRequestDelete: (ruleId: string) => void;
  autoMarkReadHeading: string;
  autoMarkReadLabel: string;
  autoMarkReadChecked: boolean;
  autoMarkReadDisabled: boolean;
  autoMarkReadHint: string;
  autoMarkReadSummary: string;
  autoMarkReadInfoAriaLabel: string;
  autoMarkReadErrorMessage?: string | null;
  onAutoMarkReadChange: (checked: boolean) => void;
  confirmOpen: boolean;
  confirmMessage: string;
  confirmActionLabel: string;
  confirmPending?: boolean;
  confirmErrorMessage?: string | null;
  cancelLabel: string;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
};

function MuteSettingsErrorAlert({ message, className }: { message?: string | null; className?: string }) {
  if (!message) {
    return null;
  }

  return (
    <SurfaceCard variant="info" tone="danger" padding="compact" role="alert" className={className}>
      <p className="text-sm leading-[1.5]">{message}</p>
    </SurfaceCard>
  );
}

export function MuteSettingsView({
  title,
  addHeading,
  intro,
  keywordLabel,
  keywordHint,
  keywordHelp,
  keywordInfoAriaLabel,
  keywordValue,
  keywordPlaceholder,
  scopeAriaLabel,
  scopeValue,
  scopeOptions,
  addLabel,
  addPendingLabel,
  onKeywordChange,
  onScopeChange,
  onAdd,
  addDisabled,
  addPending = false,
  addErrorMessage,
  savedHeading,
  emptyState,
  hasSavedList = true,
  loadingMessage,
  loadRecovery,
  rules,
  ruleScopeErrorMessage,
  savedScopeAriaLabel,
  onRuleScopeChange,
  deleteLabel,
  onRequestDelete,
  autoMarkReadHeading,
  autoMarkReadLabel,
  autoMarkReadChecked,
  autoMarkReadDisabled,
  autoMarkReadHint,
  autoMarkReadSummary,
  autoMarkReadInfoAriaLabel,
  autoMarkReadErrorMessage,
  onAutoMarkReadChange,
  confirmOpen,
  confirmMessage,
  confirmActionLabel,
  confirmPending = false,
  confirmErrorMessage,
  cancelLabel,
  onConfirmDelete,
  onCancelDelete,
}: MuteSettingsViewProps) {
  const handleAddSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!addDisabled && !addPending) {
      onAdd();
    }
  };

  return (
    <>
      <SettingsContentLayout title={title} outerTestId="mute-settings-root">
        <SettingsEditorGrid
          containerTestId="mute-settings-grid-container"
          gridTestId="mute-settings-grid"
          columnTestId="mute-settings-column"
          columns={[
            {
              key: "primary",
              content: (
                <>
                  <SettingsSection
                    heading={addHeading}
                    note={intro}
                    surface="flat"
                    className={SETTINGS_SECTION_PADDING_CLASS}
                  >
                    <form data-testid="mute-settings-add-row" onSubmit={handleAddSubmit} className="space-y-2.5">
                      <LabeledControlRow
                        label={keywordLabel}
                        htmlFor="mute-keyword"
                        description={keywordHint}
                        labelAccessory={
                          <SettingsInfoPopover
                            title={keywordLabel}
                            content={keywordHelp}
                            ariaLabel={keywordInfoAriaLabel}
                          />
                        }
                        className="min-h-0 border-b-0 py-0 lg:grid-cols-1 lg:gap-y-1.5"
                        labelClassName="text-(length:--font-size-xs)"
                      >
                        {({ descriptionId }) => (
                          <Input
                            id="mute-keyword"
                            name="mute_keyword"
                            value={keywordValue}
                            onChange={(event) => onKeywordChange(event.currentTarget.value)}
                            placeholder={keywordPlaceholder}
                            aria-describedby={descriptionId}
                            className={SETTINGS_CONTROL_SURFACE_CLASS}
                          />
                        )}
                      </LabeledControlRow>
                      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
                        <ActionSelectControl
                          label={scopeAriaLabel}
                          name="mute_keyword_scope"
                          value={scopeValue}
                          options={scopeOptions}
                          onValueChange={(value) =>
                            handleMuteKeywordScopeSelectValue(value, onScopeChange, {
                              source: "add-row",
                            })
                          }
                          triggerClassName={cn("w-full min-w-0", SETTINGS_CONTROL_SURFACE_CLASS)}
                        />
                        <SettingsLoadingActionButton
                          type="submit"
                          size="standalone"
                          disabled={addDisabled}
                          loading={addPending}
                          loadingLabel={addPendingLabel}
                        >
                          {addLabel}
                        </SettingsLoadingActionButton>
                      </div>
                      <MuteSettingsErrorAlert message={addErrorMessage} />
                    </form>
                  </SettingsSection>

                  <SettingsSection
                    heading={autoMarkReadHeading}
                    surface="flat"
                    className={SETTINGS_SECTION_PADDING_CLASS}
                  >
                    <LabeledControlRow
                      label={autoMarkReadLabel}
                      description={autoMarkReadSummary}
                      labelAccessory={
                        <SettingsInfoPopover
                          title={autoMarkReadLabel}
                          content={autoMarkReadHint}
                          ariaLabel={autoMarkReadInfoAriaLabel}
                        />
                      }
                    >
                      <GradientSwitch
                        checked={autoMarkReadChecked}
                        disabled={autoMarkReadDisabled}
                        aria-label={autoMarkReadLabel}
                        onCheckedChange={onAutoMarkReadChange}
                      />
                    </LabeledControlRow>
                    <MuteSettingsErrorAlert message={autoMarkReadErrorMessage} className="mt-2.5" />
                  </SettingsSection>
                </>
              ),
            },
            {
              key: "saved",
              content: (
                <SettingsSection
                  heading={savedHeading}
                  surface="flat"
                  className={cn(SETTINGS_SECTION_PADDING_CLASS, "min-w-0")}
                  headingClassName="mb-2"
                >
                  <MuteSettingsErrorAlert message={ruleScopeErrorMessage} className="mb-2" />
                  {loadRecovery && (
                    <div className="flex flex-wrap items-center gap-2">
                      {loadRecovery.retrying ? (
                        <p role="status" className="min-w-0 flex-auto py-2 text-sm text-foreground-soft">
                          {loadRecovery.message}
                        </p>
                      ) : (
                        <MuteSettingsErrorAlert message={loadRecovery.message} className="min-w-0 flex-auto" />
                      )}
                      <SettingsLoadingActionButton
                        type="button"
                        size="standalone"
                        loading={loadRecovery.retrying}
                        focusableWhenDisabled
                        onClick={loadRecovery.onRetry}
                      >
                        {loadRecovery.retryLabel}
                      </SettingsLoadingActionButton>
                    </div>
                  )}
                  {loadingMessage && (
                    <p role="status" className="py-2 text-sm text-foreground-soft">
                      {loadingMessage}
                    </p>
                  )}
                  {hasSavedList && rules.length === 0 && (
                    <p
                      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
                      className={cn(
                        MOTION_CONTENT_SWAP_CLASS_NAME,
                        "border-b py-2 text-sm text-foreground-soft",
                        SETTINGS_DIVIDER_CLASS,
                      )}
                    >
                      {emptyState}
                    </p>
                  )}
                  {rules.length > 0 && (
                    <div>
                      {rules.map((rule) => (
                        <div
                          key={rule.id}
                          data-testid={`mute-settings-row-${rule.id}`}
                          className={cn(
                            "motion-contextual-surface flex flex-wrap items-center justify-between gap-3 border-b last:border-b-0",
                            SETTINGS_LIST_ROW_CLASS,
                            SETTINGS_DIVIDER_CLASS,
                          )}
                        >
                          <span
                            className="min-w-0 grow shrink basis-auto truncate text-(length:--font-size-sm) leading-[1.35] text-[color:var(--form-row-label)]"
                            dir="auto"
                            title={rule.keyword}
                          >
                            {rule.keyword}
                          </span>
                          <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                            <ActionSelectControl
                              label={rule.keyword}
                              ariaLabel={savedScopeAriaLabel(rule.keyword)}
                              value={rule.scope}
                              options={scopeOptions}
                              onValueChange={(value) =>
                                handleMuteKeywordScopeSelectValue(value, (scope) => onRuleScopeChange(rule.id, scope), {
                                  source: "saved-rule",
                                  ruleId: rule.id,
                                })
                              }
                              triggerClassName={cn("w-[9.5rem] max-w-full min-w-0", SETTINGS_CONTROL_SURFACE_CLASS)}
                            />
                            <SettingsActionButton
                              type="button"
                              size="icon"
                              tone="danger"
                              aria-label={deleteLabel}
                              onClick={() => onRequestDelete(rule.id)}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </SettingsActionButton>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </SettingsSection>
              ),
            },
          ]}
        />
      </SettingsContentLayout>

      <ConfirmDialogView
        open={confirmOpen}
        title={confirmActionLabel}
        message={confirmMessage}
        actionLabel={confirmActionLabel}
        cancelLabel={cancelLabel}
        icon={AlertTriangle}
        confirmDisabled={confirmPending}
        cancelDisabled={confirmPending}
        errorMessage={confirmErrorMessage}
        onOpenChange={(open) => !open && onCancelDelete()}
        onConfirm={onConfirmDelete}
        onCancel={onCancelDelete}
      />
    </>
  );
}
