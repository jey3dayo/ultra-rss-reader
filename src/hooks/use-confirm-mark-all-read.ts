import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { closeBrowserWebviewBeforeReaderMode } from "@/lib/browser/close-browser-webview-before-reader-mode";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

type MarkAllReadConfirmationScope = "feed" | "folder" | "visible";
type ConfirmMessageKey = "confirm_mark_feed_read" | "confirm_mark_folder_read" | "confirm_mark_read";

type ConfirmMarkAllReadOptions = {
  count: number;
  scope: MarkAllReadConfirmationScope;
  onConfirm: () => void;
};

function resolveConfirmMessageKey(scope: MarkAllReadConfirmationScope): ConfirmMessageKey {
  switch (scope) {
    case "feed":
      return "confirm_mark_feed_read";
    case "folder":
      return "confirm_mark_folder_read";
    case "visible":
      return "confirm_mark_read";
  }
}

export function useConfirmMarkAllRead() {
  const { t } = useTranslation("reader");
  const { t: tc } = useTranslation("common");
  const askBeforeMarkAll = usePreferencesStore((s) => resolvePreferenceValue(s.prefs, "ask_before_mark_all"));
  const browserUrl = useUiStore((s) => s.browserUrl);
  const closeBrowser = useUiStore((s) => s.closeBrowser);
  const setBrowserCloseInFlight = useUiStore((s) => s.setBrowserCloseInFlight);
  const owner = useUiStore((s) => s.selection);
  const showConfirm = useUiStore((s) => s.showConfirm);

  return useCallback(
    ({ count, scope, onConfirm }: ConfirmMarkAllReadOptions) => {
      if (!Number.isFinite(count) || count <= 0) return;
      const isCurrent = () => useUiStore.getState().selection === owner && !hasFeedTagFilter(owner);
      if (!isCurrent()) {
        if (hasFeedTagFilter(useUiStore.getState().selection))
          useUiStore.getState().showToast(t("feed_tags.bulk_disabled"));
        return;
      }
      if (askBeforeMarkAll !== "true") {
        onConfirm();
        return;
      }
      const confirm = () => {
        if (!isCurrent()) return;
        showConfirm(
          t(resolveConfirmMessageKey(scope), { count }),
          () => {
            if (isCurrent()) onConfirm();
          },
          {
            actionLabel: tc("mark_as_read_action"),
            actionAccessibleLabel: t("mark_read_count_accessible_label", { count }),
            variant: "warning",
          },
        );
      };
      if (!browserUrl) {
        confirm();
        return;
      }
      setBrowserCloseInFlight(true);
      void closeBrowserWebviewBeforeReaderMode().finally(() => {
        if (isCurrent()) {
          closeBrowser();
          confirm();
        } else {
          setBrowserCloseInFlight(false);
        }
      });
    },
    [owner, askBeforeMarkAll, browserUrl, closeBrowser, setBrowserCloseInFlight, showConfirm, t, tc],
  );
}
