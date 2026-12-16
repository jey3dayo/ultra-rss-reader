import type { TFunction } from "i18next";
import { useEffect, useEffectEvent, useState } from "react";
import type { SettingsCategory } from "@/lib/settings/settings-category.types";
import type { SettingsControlFocusRequest } from "@/lib/settings/settings-search-catalog";
import { useUiStore } from "@/stores/ui-store";

type UseSettingsSearchNavigationParams = {
  t: TFunction<"settings">;
  activeCategory: SettingsCategory;
  locked: boolean;
  guardLeave: (leave: () => void) => void;
};

export function useSettingsSearchNavigation({
  t,
  activeCategory,
  locked,
  guardLeave,
}: UseSettingsSearchNavigationParams) {
  const [focusRequest, setFocusRequest] = useState<SettingsControlFocusRequest | null>(() => {
    const request = useUiStore.getState().settingsSearchRequest;
    return request?.initial === true ? request : null;
  });
  const handleRequest = useEffectEvent((next: SettingsControlFocusRequest) => {
    if (next.initial) return;
    const { setSettingsCategory, showToast } = useUiStore.getState();
    if (locked) {
      showToast({ message: t("search_locked"), severity: "warning" });
      return;
    }
    const { category } = next;
    if (category === activeCategory) {
      setFocusRequest(next);
      return;
    }
    guardLeave(() => {
      setSettingsCategory(category);
      setFocusRequest(next);
    });
  });

  useEffect(() => {
    const request = useUiStore.getState().settingsSearchRequest;
    if (request?.initial === true) useUiStore.setState({ settingsSearchRequest: null });

    return useUiStore.subscribe((state) => {
      const { settingsSearchRequest: next } = state;
      if (!state.settingsOpen || state.commandPaletteOpen || next === null) return;
      useUiStore.setState({ settingsSearchRequest: null });
      handleRequest(next);
    });
  }, []);

  const onFocusResult = (request: SettingsControlFocusRequest, focused: boolean) => {
    setFocusRequest((current) => (current === request ? null : current));
    if (!focused) {
      useUiStore.getState().showToast({ message: t("search_target_unavailable"), severity: "warning" });
    }
  };

  return { focusRequest, onFocusResult };
}
