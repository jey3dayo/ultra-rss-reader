import type { TFunction } from "i18next";
import { type ReactNode, type RefObject, useId } from "react";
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
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SurfaceCard,
  TagChip,
} from "@/design-system";
import { useFeedTags } from "@/hooks/use-feed-tags";
import type { FeedDialogSelectOption } from "./feed-dialog-form.types";
import type { FeedEditDialogUrlField, FeedEditTagSelectionDraft } from "./feed-edit-dialog.types";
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
  unsubscribeDescription: string;
};

type FeedEditTagRowProps = {
  accountId: string;
  feedId: string;
  disabled: boolean;
  pending: boolean;
  /** Dialog-local draft selection; null/undefined shows the saved assignments. */
  tagSelection?: FeedEditTagSelectionDraft | null;
  onSelectedTagIdsChange: (selection: FeedEditTagSelectionDraft | null) => void;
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
  siteDomainRow?: ReactNode;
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

function getFeedEditLabelHint(
  t: TFunction<"reader">,
  query: Pick<ReturnType<typeof useFeedTags>, "data" | "isError" | "isPending">,
  pending: boolean,
) {
  if (pending) return t("feed_tags.saving_selection");
  if (query.isError) return query.data === undefined ? null : t("feed_tags.cached");
  if (query.isPending) return null;
  return query.data?.length ? null : t("feed_tags.manage_settings");
}

function useFeedEditTagSelection({
  accountId,
  feedId,
  disabled,
  pending,
  tagSelection,
  onSelectedTagIdsChange,
}: FeedEditTagRowProps) {
  const { t } = useTranslation("reader");
  const query = useFeedTags(accountId);
  const tags = query.data ?? [];
  const assignedIds = tags.filter(({ feed_ids }) => feed_ids.includes(feedId)).map(({ id }) => id);
  const rawBaselineIds = tagSelection?.baseline ?? assignedIds;
  const baselineIds = query.data ? rawBaselineIds.filter((id) => tags.some((tag) => tag.id === id)) : rawBaselineIds;
  const selectedSet = new Set(tagSelection?.selected ?? assignedIds);
  const assigned = tags.filter(({ id }) => selectedSet.has(id));
  const selected = assigned.map(({ id }) => id);
  const status = t(
    query.isError
      ? "feed_tags.unavailable"
      : query.isPending
        ? "feed_tags.loading"
        : tags.length
          ? "feed_tags.unassigned"
          : "feed_tags.empty",
  );
  const unavailable = query.isError || !tags.length;
  const hint = getFeedEditLabelHint(t, query, pending);
  const retry = query.isError
    ? { disabled: disabled || pending || query.isFetching, run: () => void query.refetch() }
    : null;

  const change = (value: string[]) => {
    if (disabled || pending || query.isError) return;
    const baseline = new Set(baselineIds);
    const next = new Set(value);
    const matchesSaved = baseline.size === next.size && [...baseline].every((id) => next.has(id));
    onSelectedTagIdsChange(matchesSaved ? null : { baseline: baselineIds, selected: value });
  };

  return { assigned, change, hint, retry, selected, status, tags, unavailable };
}

function FeedEditTagRow(props: FeedEditTagRowProps) {
  const { t } = useTranslation("reader");
  const labelId = useId();
  const hintId = useId();
  const valueId = useId();
  const { assigned, change, hint, retry, selected, status, tags, unavailable } = useFeedEditTagSelection(props);
  const { disabled, pending } = props;

  return (
    <LabeledControlRow
      label={t("feed_tags.title")}
      labelId={labelId}
      className={`${FEED_EDIT_ROW_CLASS_NAME} sm:items-start lg:items-start`}
      labelClassName="sm:pt-2"
    >
      <div className="min-w-0 sm:ml-auto sm:w-[17rem]">
        <Select multiple value={selected} onValueChange={change} disabled={disabled || unavailable}>
          <SelectTrigger
            aria-labelledby={labelId}
            aria-describedby={`${valueId} ${hintId}`}
            aria-busy={pending || undefined}
            className={`${FEED_EDIT_SELECT_CLASS_NAME} h-auto min-h-8 whitespace-normal py-1.5 text-left`}
          >
            {assigned.length ? (
              <span id={valueId} className="flex min-w-0 flex-wrap gap-1">
                {assigned.map((tag) => (
                  <TagChip key={tag.id} label={tag.name} className="max-w-full pr-2.5" />
                ))}
              </span>
            ) : (
              <span id={valueId} className="min-w-0 break-words text-foreground-soft">
                {status}
              </span>
            )}
          </SelectTrigger>
          <SelectPopup className={FEED_EDIT_SELECT_POPUP_CLASS_NAME}>
            {tags.map(({ id, name }) => (
              <SelectItem key={id} value={id} disabled={pending}>
                <span className="break-all" dir="auto">
                  {name}
                </span>
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <p id={hintId} role="status" className="mt-1 text-xs text-foreground-soft">
          {hint}
        </p>
        {retry ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="mt-1"
            disabled={retry.disabled}
            onClick={retry.run}
          >
            {t("feed_tags.retry")}
          </Button>
        ) : null}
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
  siteDomainRow,
  onSubmit,
  onRequestUnsubscribe,
}: FeedEditDialogViewProps) {
  // A save failure is shown inside this dialog, so it must stay open until the save settles.
  const handleOpenChange = (next: boolean) => {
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
      submitDisabled={tagRow?.pending}
      cancelDisabled={loading}
      size="wide"
      contentClassName="sm:max-w-[34rem]"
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

      {siteDomainRow}

      <SaveErrorAlert messages={saveErrorMessages} summaryLines={saveSummaryLines} />

      {urlFields.some(({ value }) => value?.trim()) ? (
        <div data-testid="feed-information" className="mt-3 grid gap-2 border-t border-border/60 pt-3">
          {urlFields
            .filter(({ value }) => value?.trim())
            .map(({ key, ...field }) => (
              <FeedUrlRow key={key} {...field} />
            ))}
        </div>
      ) : null}

      <LabeledControlRow
        label={labels.unsubscribe}
        description={labels.unsubscribeDescription}
        className={`${FEED_EDIT_ROW_CLASS_NAME} ${FEED_EDIT_UNSUBSCRIBE_ROW_CLASS_NAME} mt-3 border-t border-border/70 pt-3`}
      >
        {({ descriptionId }) => (
          <DeleteButton
            type="button"
            aria-describedby={descriptionId}
            disabled={loading || tagRow?.pending}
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
