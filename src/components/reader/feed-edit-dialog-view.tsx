import { type ReactNode, type RefCallback, type RefObject, useId } from "react";
import { useTranslation } from "react-i18next";
import { MOTION_CONTENT_SWAP_CLASS_NAME } from "@/constants/motion";
import {
  Button,
  DeleteButton,
  FeedUrlRow,
  FormDialogShell,
  LabeledControlRow,
  LabeledInputRow,
  LabeledSelectRow,
  SurfaceCard,
  TagChip,
} from "@/design-system";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { useI18nResourceNamespace } from "@/lib/i18n/use-i18n-resource-namespace";
import type { FeedDialogSelectOption } from "./feed-dialog-form.types";
import type { FeedEditDialogUrlField } from "./feed-edit-dialog.types";
import { FolderSelectView, type FolderSelectViewProps } from "./folder-select-view";

type FeedEditDialogViewLabels = {
  title: string;
  titleField: string;
  displayMode: string;
  cancel: string;
  save: string;
  saving: string;
  unsubscribe: string;
  unsubscribeAction: string;
  feedInformation: string;
  unsubscribeDescription: string;
};

type FeedEditTagRowProps = {
  accountId: string;
  feedId: string;
  disabled: boolean;
  buttonRef: RefCallback<HTMLButtonElement>;
  edit: () => void;
};

type FeedEditDialogViewProps = {
  open: boolean;
  title: string;
  loading: boolean;
  displayMode: string;
  displayModeOptions: FeedDialogSelectOption[];
  /** Editable feed URL row, present only for local feeds whose URL can be replaced. */
  feedUrlField?: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  };
  urlFields: FeedEditDialogUrlField[];
  titleErrorMessage?: string;
  saveErrorMessages?: readonly string[];
  saveSummaryLines?: readonly string[];
  onOpenChange: (open: boolean) => void;
  onTitleChange: (value: string) => void;
  onDisplayModeChange: (value: string) => void;
  folderSelectProps?: FolderSelectViewProps;
  labels: FeedEditDialogViewLabels;
  inputRef?: RefObject<HTMLInputElement | null>;
  tagRow?: FeedEditTagRowProps;
  tagPane?: ReactNode;
  onLeaveTagPane?: () => void;
  onSubmit: () => void;
  onRequestUnsubscribe: () => void;
};

const FEED_EDIT_ROW_CLASS_NAME =
  "min-h-10 border-b-0 py-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-center sm:gap-x-5 lg:grid-cols-[8.5rem_minmax(0,1fr)] lg:items-center lg:gap-x-5";
const FEED_EDIT_UNSUBSCRIBE_ROW_CLASS_NAME = "sm:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto]";
const FEED_EDIT_CONTROL_CLASS_NAME = "sm:ml-auto sm:max-w-[17rem] lg:max-w-[17rem]";
const FEED_EDIT_INPUT_CLASS_NAME = "bg-surface-1/78 shadow-none";
const FEED_EDIT_SELECT_CLASS_NAME =
  "w-full bg-surface-1/78 shadow-none sm:w-[17rem] sm:justify-self-end lg:w-[17rem] lg:justify-self-end";
const FEED_EDIT_SELECT_POPUP_CLASS_NAME = "w-[var(--anchor-width)]";

function SaveErrorAlert({
  messages,
  summaryLines = [],
}: {
  messages: readonly string[];
  summaryLines?: readonly string[];
}) {
  if (messages.length === 0) {
    return null;
  }

  return (
    <SurfaceCard variant="info" tone="danger" padding="compact" role="alert" className="mt-3">
      {summaryLines.map((line, index) => (
        <p key={line} className={index === 0 ? "text-sm font-medium leading-[1.5]" : "text-sm leading-[1.5]"}>
          {line}
        </p>
      ))}
      {messages.map((message) => (
        <p key={message} className="text-sm leading-[1.5]">
          {message}
        </p>
      ))}
    </SurfaceCard>
  );
}

function FeedEditTagRow({ accountId, feedId, disabled, buttonRef, edit }: FeedEditTagRowProps) {
  const { t } = useTranslation("reader");
  const summaryId = useId();
  const query = useFeedTags(accountId);
  const ready = useI18nResourceNamespace("subscriptions");
  const assigned = query.data?.filter((tag) => tag.feed_ids.includes(feedId));
  const status = t(query.isError ? "feed_tags.unavailable" : assigned ? "feed_tags.unassigned" : "feed_tags.loading");
  return (
    <LabeledControlRow label={t("feed_tags.title")} className={FEED_EDIT_ROW_CLASS_NAME}>
      <div className="flex min-w-0 items-center gap-2 sm:justify-end">
        {assigned?.length ? (
          <ul id={summaryId} className="flex min-w-0 flex-wrap gap-1 sm:justify-end">
            {assigned.map((tag) => (
              <li key={tag.id} className="min-w-0 max-w-full">
                <TagChip label={tag.name} className="max-w-full pr-2.5" />
              </li>
            ))}
          </ul>
        ) : (
          <span id={summaryId} className="text-xs text-foreground-soft">
            {status}
          </span>
        )}
        <Button
          ref={buttonRef}
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={t("feed_tags.edit")}
          aria-describedby={summaryId}
          disabled={disabled || !ready}
          onClick={edit}
        >
          {t("edit_ellipsis")}
        </Button>
      </div>
    </LabeledControlRow>
  );
}

export function FeedEditDialogView({
  open,
  title,
  loading,
  displayMode,
  displayModeOptions,
  feedUrlField,
  urlFields,
  titleErrorMessage,
  saveErrorMessages = [],
  saveSummaryLines,
  onOpenChange,
  onTitleChange,
  onDisplayModeChange,
  folderSelectProps,
  labels,
  inputRef,
  tagRow,
  tagPane,
  onLeaveTagPane,
  onSubmit,
  onRequestUnsubscribe,
}: FeedEditDialogViewProps) {
  // A save failure is shown inside this dialog, so it must stay open until the save settles.
  const handleOpenChange = (next: boolean) => {
    if (!next && tagPane) {
      onLeaveTagPane?.();
      return;
    }
    if (!next && loading) {
      return;
    }
    onOpenChange(next);
  };

  return (
    <FormDialogShell
      open={open}
      title={labels.title}
      cancelLabel={labels.cancel}
      submitLabel={labels.save}
      submittingLabel={labels.saving}
      loading={loading}
      cancelDisabled={loading}
      size="wide"
      contentClassName={tagPane ? "max-h-[90dvh] gap-4 p-5 sm:max-w-lg" : "sm:max-w-[34rem]"}
      alternateContent={tagPane}
      bodyClassName="space-y-0 py-3"
      onOpenChange={handleOpenChange}
      onSubmit={onSubmit}
    >
      <LabeledInputRow
        label={labels.titleField}
        inputRef={inputRef}
        name="feed-title"
        type="text"
        value={title}
        onChange={onTitleChange}
        rowClassName={FEED_EDIT_ROW_CLASS_NAME}
        controlClassName={FEED_EDIT_CONTROL_CLASS_NAME}
        inputClassName={FEED_EDIT_INPUT_CLASS_NAME}
        disabled={loading}
        errorText={titleErrorMessage}
      />

      {feedUrlField ? (
        <LabeledInputRow
          label={feedUrlField.label}
          name="feed-url"
          type="text"
          value={feedUrlField.value}
          onChange={feedUrlField.onChange}
          rowClassName={FEED_EDIT_ROW_CLASS_NAME}
          controlClassName={FEED_EDIT_CONTROL_CLASS_NAME}
          inputClassName={FEED_EDIT_INPUT_CLASS_NAME}
          disabled={loading}
        />
      ) : null}

      <LabeledSelectRow
        label={labels.displayMode}
        name="feed-display-mode"
        value={displayMode}
        options={displayModeOptions}
        onChange={onDisplayModeChange}
        disabled={loading}
        rowClassName={FEED_EDIT_ROW_CLASS_NAME}
        triggerClassName={FEED_EDIT_SELECT_CLASS_NAME}
        popupClassName={FEED_EDIT_SELECT_POPUP_CLASS_NAME}
      />

      {folderSelectProps ? (
        <div
          data-testid="feed-dialog-folder-section"
          data-motion-phase="entering"
          className={MOTION_CONTENT_SWAP_CLASS_NAME}
        >
          <FolderSelectView {...folderSelectProps} layout="inline" compact />
        </div>
      ) : null}

      {tagRow ? <FeedEditTagRow {...tagRow} /> : null}

      <SaveErrorAlert messages={saveErrorMessages} summaryLines={saveSummaryLines} />

      <details data-testid="feed-information" className="mt-3 border-t border-border/60 pt-2">
        <summary className="cursor-pointer select-none py-1 text-xs font-medium text-foreground-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring">
          {labels.feedInformation}
        </summary>
        <div className="grid gap-2 pt-1">
          {urlFields.map(({ key, ...field }) => (
            <FeedUrlRow key={key} {...field} />
          ))}
        </div>
      </details>

      <LabeledControlRow
        label={labels.unsubscribe}
        description={labels.unsubscribeDescription}
        className={`${FEED_EDIT_ROW_CLASS_NAME} ${FEED_EDIT_UNSUBSCRIBE_ROW_CLASS_NAME} mt-3 border-t border-border/70 pt-3`}
      >
        {({ descriptionId }) => (
          <DeleteButton
            type="button"
            aria-describedby={descriptionId}
            disabled={loading}
            onClick={onRequestUnsubscribe}
            className="sm:ml-auto sm:flex sm:justify-center"
          >
            {labels.unsubscribeAction}
          </DeleteButton>
        )}
      </LabeledControlRow>
    </FormDialogShell>
  );
}
