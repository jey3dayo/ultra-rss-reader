import { Trans, useTranslation } from "react-i18next";
import { DestructiveConfirmDialogView, type DestructiveConfirmDialogViewProps } from "@/design-system";
import enCommon from "@/locales/en/common.json";

type DeleteTagDialogViewProps = {
  open: boolean;
  modal?: boolean;
  portalContainer?: DestructiveConfirmDialogViewProps["portalContainer"];
  tagName: string;
  loading?: boolean;
  confirmDisabled?: boolean;
  confirmDisabledReason?: string;
  errorMessage?: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
};

export function DeleteTagDialogView({
  open,
  modal = true,
  portalContainer,
  tagName,
  loading = false,
  confirmDisabled = false,
  confirmDisabledReason,
  errorMessage,
  onOpenChange,
  onConfirm,
}: DeleteTagDialogViewProps) {
  const { t } = useTranslation("reader");
  const { t: tc } = useTranslation("common");

  return (
    <DestructiveConfirmDialogView
      open={open}
      modal={modal}
      portalContainer={portalContainer}
      title={t("delete_tag")}
      description={
        <Trans i18nKey="confirm_delete_tag" ns="reader" values={{ name: tagName }}>
          Are you sure you want to delete <strong>{tagName}</strong>? This {enCommon.terms.tag} will be removed from all
          articles. This cannot be undone.
        </Trans>
      }
      cancelLabel={tc("cancel")}
      confirmLabel={tc("delete")}
      confirmAccessibleLabel={t("delete_tag_accessible_label", {
        name: tagName,
      })}
      confirmDisabled={confirmDisabled}
      confirmDisabledReason={confirmDisabledReason}
      errorMessage={errorMessage}
      pending={loading}
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
    />
  );
}
