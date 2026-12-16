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
  const request = useUiStore((state) => state.settingsSearchRequest);
  const [focusRequest, setFocusRequest] = useState<SettingsControlFocusRequest | null>(() =>
    request?.initial === true ? request : null,
  );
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
    if (request === null) return;
    useUiStore.setState((state) => (state.settingsSearchRequest === request ? { settingsSearchRequest: null } : state));
    handleRequest(request);
  }, [request]);

  const onFocusResult = (request: SettingsControlFocusRequest, focused: boolean) => {
    setFocusRequest((current) => (current === request ? null : current));
    if (!focused) {
      useUiStore.getState().showToast({ message: t("search_target_unavailable"), severity: "warning" });
    }
  };

  return { focusRequest, onFocusResult };
}
