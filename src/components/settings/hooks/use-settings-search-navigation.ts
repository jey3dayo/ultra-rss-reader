import type { TFunction } from "i18next";
import { useEffectEvent, useLayoutEffect, useState } from "react";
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
  const handleRequest = useEffectEvent((next: SettingsControlFocusRequest, isOpening: () => boolean) => {
    if (next.initial) return;
    const { setSettingsCategory, showToast } = useUiStore.getState();
    if (locked) {
      showToast({ message: t("search_locked"), severity: "warning" });
      return;
    }
    const { category } = next;
    const focus = () => setFocusRequest(isOpening() ? { ...next, initial: true } : next);
    if (category === activeCategory) {
      focus();
      return;
    }
    guardLeave(() => {
      setSettingsCategory(category);
      focus();
    });
  });

  useLayoutEffect(() => {
    let opening = true;
    const consumeReadyRequest = () => {
      const { settingsOpen, commandPaletteOpen, settingsSearchRequest: next } = useUiStore.getState();
      if (!settingsOpen || commandPaletteOpen || next === null) return;
      useUiStore.setState({ settingsSearchRequest: null });
      handleRequest(next, () => opening);
    };

    const unsubscribe = useUiStore.subscribe(consumeReadyRequest);
    consumeReadyRequest();
    opening = false;
    return unsubscribe;
  }, []);

  const onFocusResult = (request: SettingsControlFocusRequest, focused: boolean) => {
    setFocusRequest((current) => (current === request ? null : current));
    if (!focused) {
      useUiStore.getState().showToast({ message: t("search_target_unavailable"), severity: "warning" });
    }
  };

  return { focusRequest, onFocusResult };
}
