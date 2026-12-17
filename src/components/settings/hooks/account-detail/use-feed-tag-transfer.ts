import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppError, FeedTagImportPreview } from "@/api/schemas";
import { MAX_FEED_TAG_FILE_BYTES } from "@/api/schemas/commands/feed-tag";
import { exportFeedTags, importFeedTags, previewFeedTagImport } from "@/api/tauri-commands";
import { feedTagEdited } from "@/hooks/use-feed-tag-sync";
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
  const { t } = useTranslation(["settings", "common"]);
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
    owner: "feed-tag-transfer",
    dirty: false,
    pending: !!state.pending,
    blockingReason: state.pending ? "feed-tag-transfer-pending" : null,
  });

  function transferResult<T>(operation: Pending, result: Result.Result<T, AppError>) {
    return Result.pipe(
      result,
      Result.inspectError(({ type, kind }) => {
        console.error("Subscription tag transfer failed", { operation, type, kind });
      }),
      Result.mapError(({ kind }: AppError): string => {
        if (kind === "database_locked") return t("common:errors.database_locked");
        if (kind === "invalid_feed_tag_transfer_target") return t("feed_tag_file.invalid_target");
        if (kind === "invalid_feed_tag_file_extension") return t("feed_tag_file.invalid_extension");
        return t(`feed_tag_file.${operation}_failed`);
      }),
    );
  }

  async function run(pending: Pending, task: () => Promise<State>) {
    if (busy.current || disabled || !available.current) return;
    busy.current = true;
    setState({ pending, review: pending === "apply" ? state.review : undefined });
    try {
      const next = await task();
      if (available.current) setState(next);
    } catch {
      console.error("Subscription tag transfer failed", { operation: pending, type: "exception" });
      if (available.current) setState({ error: t(`feed_tag_file.${pending}_failed`) });
    } finally {
      busy.current = false;
    }
  }

  function onExport() {
    void run("export", async () => {
      const result = transferResult("export", await exportFeedTags(accountId));
      if (Result.isFailure(result)) return { error: result.error };
      if (!result.value) return {};
      const { tags, links, omitted } = result.value;
      const message = t("feed_tag_file.exported", {
        tags: t("feed_tag_file.tag_count", { count: tags }),
        links: t("feed_tag_file.assignment_count", { count: links }),
      });
      return { message: omitted ? message + t("feed_tag_file.omitted", { count: omitted }) : message };
    });
  }

  function onSelect(file: File) {
    void run("preview", async () => {
      if (file.size > MAX_FEED_TAG_FILE_BYTES) return { error: t("feed_tag_file.too_large") };
      const json = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!json || !available.current) return { error: t("feed_tag_file.preview_failed") };
      const result = transferResult("preview", await previewFeedTagImport(accountId, json));
      if (Result.isFailure(result)) return { error: result.error };
      return { review: { preview: result.value, json } };
    });
  }

  function onApply() {
    const review = state.review;
    if (!review) return;
    void run("apply", async () => {
      const result = transferResult("apply", await importFeedTags(accountId, review.json, review.preview.revision));
      if (Result.isFailure(result)) return { error: result.error };
      if (!result.value) return { error: t("feed_tag_file.stale") };
      feedTagEdited(client, accountId);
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
