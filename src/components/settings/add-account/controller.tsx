import { cn } from "cn";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { MOTION_CONTENT_SWAP_CLASS_NAME, MOTION_DATA_PHASE_ATTRIBUTE, MOTION_PHASE_ENTERING } from "@/constants/motion";
import type { AddAccountProviderKind } from "@/lib/account/add-account-form";
import { useUiStore } from "@/stores/ui-store";
import { AccountConfigForm, type AccountConfigFormProps } from "./account-config-form";
import { ServicePicker } from "./service-picker";
import { buildServicePickerCategories } from "./service-picker-categories";

type Step = { type: "pick" } | { type: "config"; kind: AddAccountProviderKind };

export type AddAccountFormProps = {
  initialKind?: AddAccountProviderKind;
  debugState?: AccountConfigFormProps["debugState"];
  guardLeave?: AccountConfigFormProps["guardLeave"];
};

export function AddAccountForm({ initialKind, debugState, guardLeave }: AddAccountFormProps = {}) {
  const { t } = useTranslation("settings");
  const [step, setStep] = useState<Step>(() =>
    initialKind ? { type: "config", kind: initialKind } : { type: "pick" },
  );

  const handleSelect = useCallback((kind: AddAccountProviderKind) => {
    setStep({ type: "config", kind });
  }, []);

  const handleBack = useCallback(() => {
    const ui = useUiStore.getState();
    if (ui.settingsFirstRunIntent?.phase === "create") useUiStore.setState({ settingsFirstRunIntent: null });
    setStep({ type: "pick" });
  }, []);

  if (step.type === "config") {
    return (
      <div
        key={`config:${step.kind}`}
        {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
        className={cn("flex min-h-0 flex-1 flex-col", MOTION_CONTENT_SWAP_CLASS_NAME)}
      >
        <AccountConfigForm kind={step.kind} onBack={handleBack} debugState={debugState} guardLeave={guardLeave} />
      </div>
    );
  }

  return (
    <div
      key="pick"
      {...{ [MOTION_DATA_PHASE_ATTRIBUTE]: MOTION_PHASE_ENTERING }}
      className={cn("flex min-h-0 flex-1 flex-col", MOTION_CONTENT_SWAP_CLASS_NAME)}
    >
      <SettingsContentLayout title={t("account.heading")} contentTestId="add-account-service-picker-layout">
        <ServicePicker categories={buildServicePickerCategories(t)} onSelect={handleSelect} />
      </SettingsContentLayout>
    </div>
  );
}
