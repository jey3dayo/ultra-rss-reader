import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { getReleaseHistory } from "@/api/tauri-commands";
import { Button, LabelChip, NavRowButton, ScrollArea, Skeleton } from "@/design-system";
import { unwrapReadQueryResult } from "@/hooks/create-query";
import { parseDisplayReleaseNotes } from "@/lib/release-notes";
import { selectRelease, useReleaseNotesStore } from "@/stores/release-notes-store";
import { version as appVersion } from "../../../package.json";

type HistoryRowProps = {
  version: string;
  body?: string | null;
  onSelect: () => void;
};

function HistoryRow({ version, body, onSelect }: HistoryRowProps) {
  const { t } = useTranslation("common", { keyPrefix: "updater.release_notes_dialog" });
  const installed = version === appVersion;
  const blocks = body ? parseDisplayReleaseNotes(body).flatMap((section) => section.blocks) : [];
  const feature = blocks.find((block) => block.kind === "list");
  const summary = feature?.items[0]?.text ?? (blocks[0]?.kind === "text" ? blocks[0].text : undefined);
  const preview = summary?.split(/(?<=[。！？])/, 1)[0];
  return (
    <li className="group/release relative">
      <NavRowButton
        className="min-h-16 items-center gap-2 py-2.5 pl-9 pr-2"
        title={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-semibold tabular-nums">v{version}</span>{" "}
            {installed && (
              <LabelChip tone="success" size="compact" className="gap-1">
                <Check aria-hidden="true" className="size-3" />
                {t("installed_badge")}
              </LabelChip>
            )}
          </span>
        }
        description={preview}
        descriptionClassName="truncate leading-5 text-foreground-soft"
        trailing={
          <ChevronRight aria-hidden="true" className="size-4 text-foreground-muted group-hover:text-foreground" />
        }
        onClick={onSelect}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3 flex w-3 items-center justify-center before:absolute before:inset-y-0 before:w-px before:bg-border-strong group-first/release:before:top-1/2 group-last/release:before:bottom-1/2"
      >
        <span
          className={
            installed
              ? "relative size-2.5 rounded-full bg-state-success-foreground ring-4 ring-state-success-surface"
              : "relative size-2 rounded-full border-2 border-border-strong bg-surface-2"
          }
        />
      </span>
    </li>
  );
}

export function ReleaseHistory({ onSelect, children }: { onSelect: () => void; children?: ReactNode }) {
  const { t } = useTranslation("common", { keyPrefix: "updater.release_notes_dialog" });
  const page = useReleaseNotesStore((state) => state.historyPage);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["release-history", page],
    queryFn: () => getReleaseHistory(page).then(unwrapReadQueryResult),
    staleTime: 5 * 60 * 1000,
    retry: false,
    networkMode: "always",
  });
  const installed = data?.releases.find(({ version }) => version === appVersion);
  const others = data?.releases.filter(({ version }) => version !== appVersion);
  const releases = [installed ?? { version: appVersion, body: undefined }, ...(others ?? [])];
  return (
    <div className="grid min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto]">
      <ScrollArea
        key={page}
        keyboardScrollable
        className="mx-1"
        contentClassName="space-y-2 px-1.5 py-3 sm:px-3.5 sm:py-4"
      >
        <ul>
          {releases.map(({ version, body }) => (
            <HistoryRow
              key={version}
              version={version}
              body={body}
              onSelect={() => {
                onSelect();
                selectRelease(version, body);
              }}
            />
          ))}
        </ul>
        {isPending && (
          <div role="status" className="space-y-5 pl-9">
            <span className="sr-only">{t("history_loading")}</span>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        )}
        {isError && (
          <div
            role="alert"
            className="mx-1.5 flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-1 p-3"
          >
            {t("history_error")}
            <Button variant="outline" onClick={() => void refetch()}>
              {t("retry")}
            </Button>
          </div>
        )}
        {data?.releases.length === 0 && (
          <p role="status" className="mx-1.5 text-foreground-soft">
            {t("history_empty")}
          </p>
        )}
        {children && <div className="mx-1.5">{children}</div>}
      </ScrollArea>
      <div
        className={cn(
          "grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 pt-2 pb-3 sm:px-6",
          page === 1 && !data?.has_more && "invisible",
        )}
      >
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-end hover:bg-surface-3 data-disabled:pointer-events-none data-disabled:opacity-50"
          focusableWhenDisabled
          disabled={page === 1}
          onClick={() => useReleaseNotesStore.setState({ historyPage: page - 1 })}
        >
          <ChevronLeft aria-hidden="true" />
          <span className="max-sm:sr-only">{t("newer")}</span>
        </Button>
        <span aria-live="polite" className="text-xs font-medium text-foreground-soft tabular-nums">
          {t("page", { page })}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start hover:bg-surface-3 data-disabled:pointer-events-none data-disabled:opacity-50"
          focusableWhenDisabled
          disabled={!data?.has_more}
          onClick={() => useReleaseNotesStore.setState({ historyPage: page + 1 })}
        >
          <span className="max-sm:sr-only">{t("older")}</span>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
