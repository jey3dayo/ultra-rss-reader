import { Trans, useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import enCommon from "@/locales/en/common.json";
import { UnsubscribeFeedDialogView } from "./unsubscribe-feed-dialog-view";

type UnsubscribeDialogProps = {
  feed: FeedDto;
  open: boolean;
  pending?: boolean;
  confirmDisabled?: boolean;
  confirmDisabledReason?: string;
  retryLabel?: string;
  retryPending?: boolean;
  onRetry?: () => void;
  errorMessage?: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
};

export function UnsubscribeDialog({
  feed,
  open,
  pending,
  confirmDisabled,
  confirmDisabledReason,
  retryLabel,
  retryPending,
  onRetry,
  errorMessage,
  onOpenChange,
  onConfirm,
}: UnsubscribeDialogProps) {
  const { t } = useTranslation("reader");
  const { t: tc } = useTranslation("common");

  return (
    <UnsubscribeFeedDialogView
      open={open}
      title={t("unsubscribe")}
      description={
        <Trans i18nKey="confirm_unsubscribe" ns="reader" values={{ title: feed.title }}>
          Unsubscribe from <strong>{feed.title}</strong>? This removes the articles, stars, and {enCommon.terms.label}{" "}
          assignments saved for this feed on this device. If this subscription exists on the connected FreshRSS server,
          it will also be removed there. This cannot be undone.
        </Trans>
      }
      cancelLabel={tc("cancel")}
      confirmLabel={t("unsubscribe")}
      confirmAccessibleLabel={t("unsubscribe_feed_accessible_label", {
        defaultValue: 'Unsubscribe from "{{title}}". This cannot be undone.',
        title: feed.title,
      })}
      confirmDisabled={confirmDisabled}
      confirmDisabledReason={confirmDisabledReason}
      retryLabel={retryLabel}
      retryPending={retryPending}
      onRetry={onRetry}
      errorMessage={errorMessage}
      pending={pending}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
    />
  );
}
