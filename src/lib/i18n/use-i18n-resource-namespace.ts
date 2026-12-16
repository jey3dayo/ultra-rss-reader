import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { hasI18nResourceNamespace, type i18nResourceNamespaces, loadI18nResourceNamespace } from "@/lib/i18n-resources";

type I18nResourceNamespace = (typeof i18nResourceNamespaces)[number];

export function useI18nResourceNamespace(namespace: I18nResourceNamespace | null): boolean {
  const { i18n } = useTranslation();
  const subscribe = useCallback(
    (notify: () => void) => {
      i18n.store.on("added", notify);
      i18n.store.on("removed", notify);
      return () => {
        i18n.store.off("added", notify);
        i18n.store.off("removed", notify);
      };
    },
    [i18n],
  );
  const getSnapshot = useCallback(
    () => namespace === null || hasI18nResourceNamespace(i18n, namespace),
    [i18n, namespace],
  );
  const ready = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (namespace === null || ready) return;
    void loadI18nResourceNamespace(i18n, namespace).catch(() => {
      console.error("Could not load translations for namespace:", namespace);
    });
  }, [i18n, namespace, ready]);

  return ready;
}
