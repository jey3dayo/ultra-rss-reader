import { Copy, ExternalLink } from "lucide-react";
import type { ActionsSettingsViewProps } from "../actions-settings-view";
import { type ActionsSettingsServiceId, buildActionsSettingsViewModel } from "../lib/actions-settings-view-model";
import type { SettingsPreferenceViewPropsParams } from "../settings-preference";

const ACTIONS_SETTINGS_SERVICE_ICONS: Record<ActionsSettingsServiceId, React.ReactNode> = {
  "action-open-external-browser": <ExternalLink className="size-5" />,
  "action-copy-link": <Copy className="size-5" />,
};

export function useActionsSettingsViewProps(params: SettingsPreferenceViewPropsParams): ActionsSettingsViewProps {
  const viewModel = buildActionsSettingsViewModel(params);

  return {
    ...viewModel,
    services: viewModel.services.map((service) => ({
      ...service,
      icon: ACTIONS_SETTINGS_SERVICE_ICONS[service.id],
    })),
  };
}
