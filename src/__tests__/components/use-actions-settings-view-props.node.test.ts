import { describe, expect, it, vi } from "vite-plus/test";
import {
  ACTIONS_SETTINGS_TOOLBAR_ACTION_IDS,
  buildActionsSettingsViewModel,
  TOOLBAR_ACTION_IDS_WITH_SETTINGS,
} from "@/components/settings/lib/actions-settings-view-model";
import i18n from "@/lib/i18n";

const t = i18n.getFixedT("en", "settings");

describe("useActionsSettingsViewProps", () => {
  it("maps toolbar action preferences to service toggles", () => {
    const setPref = vi.fn();
    const props = buildActionsSettingsViewModel({
      t,
      prefs: { action_copy_link: "true" },
      setPref,
    });

    expect(props.services).toHaveLength(2);
    expect(props.services[0]).toEqual(
      expect.objectContaining({
        id: "action-copy-link",
        label: "Copy link",
        toggleAriaLabel: "Show in toolbar: Copy link",
        checked: true,
      }),
    );

    props.services[0]?.onCheckedChange(false);
    props.services[1]?.onCheckedChange(false);
    expect(setPref).toHaveBeenCalledWith("action_open_external_browser", "false");

    expect(setPref).toHaveBeenCalledWith("action_copy_link", "false");
  });

  it("keeps settings-visible actions aligned with toolbar visibility actions", () => {
    expect(ACTIONS_SETTINGS_TOOLBAR_ACTION_IDS).toEqual(["copy-link", "open-in-external-browser"]);
    expect(TOOLBAR_ACTION_IDS_WITH_SETTINGS.toSorted()).toEqual(ACTIONS_SETTINGS_TOOLBAR_ACTION_IDS.toSorted());
  });
});
