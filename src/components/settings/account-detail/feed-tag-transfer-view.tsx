import { cn } from "cn";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagImportPreview } from "@/api/schemas";
import type { useFeedTagTransfer } from "@/components/settings/hooks/account-detail/use-feed-tag-transfer";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SettingsInfoPopover, SurfaceCard } from "@/design-system";

type Props = ReturnType<typeof useFeedTagTransfer> & { accountPicker?: ReactNode; actionsClassName?: string };

function summarize(rows: FeedTagImportPreview["rows"]) {
  const tags = { add: 0, existing: 0, conflict: 0 };
  const links = { add: 0, existing: 0, unmatched: 0, conflict: 0 };
  for (const row of rows) {
    tags[row.status]++;
    links.add += row.links.add;
    links.existing += row.links.existing;
    links.unmatched += row.links.unmatched;
    links.conflict += row.links.conflict;
  }
  return { tags, links };
}

function Review({ preview, pending, disabled, onApply, onCancel }: Props) {
  const { t } = useTranslation("settings");
  if (!preview) return null;
  const { tags, links } = summarize(preview.rows);
  const canAdd = tags.add + links.add > 0;
  return (
    <SurfaceCard variant="info" padding="compact" className="flex flex-col gap-2 text-sm">
      <div role="status" className="flex flex-col gap-1">
        <p className="font-medium">{t("feed_tag_file.preview")}</p>
        <p>{t("feed_tag_file.tag_counts", tags)}</p>
        <p>{t("feed_tag_file.link_counts", links)}</p>
      </div>
      {preview.rows.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-foreground-soft">{t("feed_tag_file.details")}</summary>
          <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
            {preview.rows.map((row) => (
              <li key={row.name} className="wrap-anywhere">
                <span className="font-medium">{row.name}</span>
                {" · "}
                {t(`feed_tag_file.${row.status}`)}
                <p className="text-foreground-soft">{t("feed_tag_file.link_counts", row.links)}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="text-foreground-soft">{canAdd ? t("feed_tag_file.add_only") : t("feed_tag_file.no_changes")}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <SettingsLoadingActionButton
          size="standalone"
          onClick={onApply}
          loading={pending === "apply"}
          loadingLabel={t("feed_tag_file.applying")}
          disabled={disabled || !canAdd}
          focusableWhenDisabled
        >
          {t("feed_tag_file.apply")}
        </SettingsLoadingActionButton>
        <SettingsActionButton size="standalone" onClick={onCancel} disabled={!!pending}>
          {t("dirty_state.cancel")}
        </SettingsActionButton>
      </div>
    </SurfaceCard>
  );
}

export function FeedTagTransferView(props: Props) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      heading={t("feed_tag_file.heading")}
      headingAccessory={
        <SettingsInfoPopover
          title={t("feed_tag_file.heading")}
          content={t("feed_tag_file.note")}
          ariaLabel={t("feed_tag_file.info_aria_label")}
        />
      }
      note={t("feed_tag_file.summary")}
      surface="flat"
      contentClassName="flex flex-col gap-3 pt-1"
    >
      <FeedTagTransferContent {...props} />
    </SettingsSection>
  );
}

export function FeedTagTransferContent(props: Props) {
  const { t } = useTranslation("settings");
  const fileInput = useRef<HTMLInputElement>(null);
  const { disabled, pending, preview, message, error, onSelect, onExport, accountPicker, actionsClassName } = props;
  const locked = disabled || !!pending;
  const selectButton = useRef<HTMLButtonElement>(null);
  const hadReview = useRef(false);
  useLayoutEffect(() => {
    const button = selectButton.current;
    if (hadReview.current && !preview && button && button.ownerDocument.activeElement === button.ownerDocument.body) {
      button.focus({ preventScroll: true });
    }
    hadReview.current = !!preview;
  }, [preview]);
  return (
    <>
      {accountPicker}
      <div className={cn("flex flex-col gap-2 sm:flex-row sm:flex-wrap", actionsClassName)}>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          aria-label={t("feed_tag_file.select")}
          hidden
          disabled={locked}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file && !locked) onSelect(file);
          }}
        />
        <SettingsLoadingActionButton
          size="standalone"
          onClick={onExport}
          loading={pending === "export"}
          loadingLabel={t("feed_tag_file.exporting")}
          disabled={locked || !!preview}
          focusableWhenDisabled
        >
          {t("feed_tag_file.export")}
        </SettingsLoadingActionButton>
        <SettingsLoadingActionButton
          size="standalone"
          ref={selectButton}
          onClick={() => fileInput.current?.click()}
          loading={pending === "preview"}
          loadingLabel={t("feed_tag_file.checking")}
          disabled={locked}
          focusableWhenDisabled
        >
          {t("feed_tag_file.select")}
        </SettingsLoadingActionButton>
      </div>
      {preview ? <Review {...props} /> : null}
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      {error ? (
        <SurfaceCard variant="info" tone="danger" padding="compact" role="alert">
          {error}
        </SurfaceCard>
      ) : null}
    </>
  );
}
