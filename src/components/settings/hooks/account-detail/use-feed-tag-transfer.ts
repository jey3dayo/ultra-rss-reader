import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagImportPreview } from "@/api/schemas";
import { MAX_FEED_TAG_FILE_BYTES } from "@/api/schemas/commands/feed-tag";
import { exportFeedTags, importFeedTags, previewFeedTagImport } from "@/api/tauri-commands";
import { invalidateQueryKeysLogOnly, queryKeys } from "@/lib/query/query-invalidation";
import { useRegisterSettingsDirtyState } from "../use-settings-dirty-state-registry";

type Pending = "preview" | "apply" | "export";
type Review = { preview: FeedTagImportPreview; json: string };
type State = {
  pending?: Pending;
  review?: Review;
  message?: string;
  error?: string;
};

export function useFeedTagTransfer(accountId: string, disabled: boolean) {
  const { t } = useTranslation("settings");
  const client = useQueryClient();
  const [state, setState] = useState<State>({});
  const available = useRef(false);
  const busy = useRef(false);
  useLayoutEffect(() => {
    available.current = true;
    return () => {
      available.current = false;
    };
  }, []);
  useRegisterSettingsDirtyState({
    owner: "tag",
    dirty: false,
    pending: !!state.pending,
    blockingReason: state.pending ? "tag-save-pending" : null,
  });

  async function run(pending: Pending, task: () => Promise<State>) {
    if (busy.current || disabled || !available.current) return;
    busy.current = true;
    setState({ pending, review: pending === "apply" ? state.review : undefined });
    try {
      const next = await task();
      if (available.current) setState(next);
    } catch {
      if (available.current) setState({ error: t(`feed_tag_file.${pending}_failed`) });
    } finally {
      busy.current = false;
    }
  }

  function onExport() {
    void run("export", async () => {
      const stats = Result.unwrap(await exportFeedTags(accountId));
      if (!stats) return {};
      const message = t("feed_tag_file.exported", stats);
      return { message: stats.omitted ? message + t("feed_tag_file.omitted", stats) : message };
    });
  }

  function onSelect(file: File) {
    void run("preview", async () => {
      if (file.size > MAX_FEED_TAG_FILE_BYTES) return { error: t("feed_tag_file.too_large") };
      const json = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!available.current) return {};
      const preview = Result.unwrap(await previewFeedTagImport(accountId, json));
      return { review: { preview, json } };
    });
  }

  function onApply() {
    const review = state.review;
    if (!review) return;
    void run("apply", async () => {
      const applied = Result.unwrap(await importFeedTags(accountId, review.json, review.preview.revision));
      if (!applied) return { error: t("feed_tag_file.stale") };
      const refreshed = await invalidateQueryKeysLogOnly(client, [queryKeys.feedTags.root, queryKeys.feedTagged.root], {
        throwOnError: true,
      });
      return refreshed ? { message: t("feed_tag_file.imported") } : { error: t("feed_tag_file.refresh_failed") };
    });
  }

  return {
    disabled,
    pending: state.pending,
    preview: state.review?.preview,
    message: state.message,
    error: state.error,
    onExport,
    onSelect,
    onApply,
    onCancel: () => {
      if (!busy.current) setState({});
    },
  };
}
