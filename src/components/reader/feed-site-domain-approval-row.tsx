import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button, LabeledControlRow } from "@/design-system";
import { useFeedSiteDomainApproval, useSetFeedSiteDomainApproval } from "@/hooks/use-feed-site-domain-approval";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";

type FeedSiteDomainApprovalRowProps = {
  feedId: string;
  enabled: boolean;
  disabled: boolean;
};

const ROW_CLASS_NAME =
  "min-h-10 border-b-0 py-1.5 sm:grid-cols-[8.5rem_minmax(0,1fr)] sm:items-start sm:gap-x-5 lg:grid-cols-[8.5rem_minmax(0,1fr)] lg:items-start lg:gap-x-5";

export function FeedSiteDomainApprovalRow({ feedId, enabled, disabled }: FeedSiteDomainApprovalRowProps) {
  const { t } = useTranslation("reader");
  const labelId = useId();
  const query = useFeedSiteDomainApproval(feedId, enabled);
  const mutation = useSetFeedSiteDomainApproval();
  const data = query.data;
  const pending = mutation.isPending;
  const controlDisabled = disabled || pending || query.isPending || query.isFetching || data === undefined;

  let body: ReactNode;
  if (query.isPending) {
    body = (
      <p role="status" className="text-xs text-foreground-soft">
        {t("site_domain_approval_loading")}
      </p>
    );
  } else if (query.isError) {
    body = (
      <p role="alert" className="text-xs text-state-danger-foreground">
        {t("site_domain_approval_load_failed", {
          message: localizeUserVisibleAppErrorMessage(query.error),
        })}
      </p>
    );
  } else if (data === undefined) {
    body = null;
  } else if (data.candidate_domain === null) {
    body = (
      <p className="text-xs text-foreground-soft">
        {t(data.source_kind === "transform" ? "site_domain_approval_transform" : "site_domain_approval_unavailable")}
      </p>
    );
  } else {
    body = (
      <div className="min-w-0 space-y-1.5 sm:ml-auto sm:w-[17rem]">
        <p className="break-all text-xs leading-5 text-foreground">
          {t("site_domain_approval_candidate", { domain: data.candidate_domain })}
        </p>
        <p role="status" className="text-xs text-foreground-soft">
          {data.published
            ? t("site_domain_approval_published", {
                domain: data.public_site_domain ?? data.candidate_domain,
              })
            : t("site_domain_approval_not_published")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={controlDisabled}
          onClick={() => {
            if (controlDisabled) return;
            mutation.mutate({ feedId, approved: !data.published, candidateDomain: data.candidate_domain });
          }}
        >
          {data.published ? t("site_domain_approval_revoke") : t("site_domain_approval_approve")}
        </Button>
        {mutation.isError ? (
          <p role="alert" className="text-xs text-state-danger-foreground">
            {t("site_domain_approval_failed", {
              message: localizeUserVisibleAppErrorMessage(mutation.error),
            })}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <LabeledControlRow
      label={t("site_domain_approval_title")}
      labelId={labelId}
      description={t("site_domain_approval_description")}
      className={ROW_CLASS_NAME}
    >
      {() => body}
    </LabeledControlRow>
  );
}
