import { cn } from "cn";
import { ChevronLeft, ChevronRight, ExternalLink, History } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ReleaseHistory } from "@/components/settings/release-history";
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IndeterminateProgress,
  ScrollArea,
} from "@/design-system";
import { isMicrosoftStoreBuild } from "@/lib/release-notes";
import {
  closeReleaseNotes,
  getReleaseNotesUrl,
  openReleaseNotesOnGitHub,
  toggleReleaseHistory,
  useReleaseNotesStore,
} from "@/stores/release-notes-store";

function ReleaseNoteContent() {
  const { t } = useTranslation("common", { keyPrefix: "updater.release_notes_dialog" });
  const content = useReleaseNotesStore((state) => state.content);
  if (content.status !== "ready") {
    const key =
      isMicrosoftStoreBuild() && (content.status === "network_error" || content.status === "load_error")
        ? (`store_${content.status}` as const)
        : content.status;
    return (
      <div role="status" className="space-y-3 py-1 text-sm leading-relaxed text-foreground-soft">
        <p>{t(key)}</p>
        {content.status === "loading" && <IndeterminateProgress />}
      </div>
    );
  }
  return content.sections.map(({ line, heading, blocks }) => (
    <section key={line} className="min-w-0 space-y-2.5 [overflow-wrap:anywhere]">
      <h3 className="text-(length:--font-size-sm) leading-snug font-semibold tracking-[0.01em] text-foreground-soft">
        {heading.kind === "custom" ? heading.text : t(heading.kind)}
      </h3>
      {blocks.map((block) =>
        block.kind === "list" ? (
          <ul
            key={block.line}
            className="list-disc space-y-2 pl-4.5 text-sm leading-[1.65] text-foreground marker:text-foreground-muted"
          >
            {block.items.map((item) => (
              <li key={item.line}>{item.text}</li>
            ))}
          </ul>
        ) : (
          <p key={block.line} className="text-sm leading-[1.65] text-foreground">
            {block.text}
          </p>
        ),
      )}
    </section>
  ));
}

export function ReleaseNotesDialog({ getFallbackFocus }: { getFallbackFocus?: () => HTMLElement | null }) {
  const { t } = useTranslation("common");
  const open = useReleaseNotesStore((state) => state.open);
  const request = useReleaseNotesStore((state) => state.request);
  const status = useReleaseNotesStore((state) => state.content.status);
  const githubOpenFailed = useReleaseNotesStore((state) => state.githubOpenFailed);
  const view = useReleaseNotesStore((state) => state.view);
  const showHistory = view !== "note";
  const historyButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  if (!request) return null;

  const hasBackAction = view !== "history" && status !== "unavailable";
  const githubUrl = getReleaseNotesUrl(request.version, status, showHistory);
  const githubError = githubUrl && githubOpenFailed && (
    <p
      role="alert"
      className="rounded-md border border-state-danger-border bg-state-danger-surface px-3 py-2 text-sm leading-relaxed text-state-danger-foreground [overflow-wrap:anywhere]"
    >
      {t("updater.release_notes_open_failed", { url: githubUrl })}
    </p>
  );
  const noteTitle = t("updater.release_notes_dialog.title", { version: request.version });
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && closeReleaseNotes()}>
      <DialogContent
        className={cn(
          "max-h-[min(38rem,calc(100dvh-2rem))] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-xl",
          showHistory && "h-full",
        )}
        initialFocus={closeButton}
        finalFocus={() => {
          const { trigger } = request;
          if (trigger?.isConnected && !trigger.closest('[inert], [aria-hidden="true"], [hidden], :disabled')) {
            return trigger;
          }
          return getFallbackFocus?.() ?? true;
        }}
        showCloseButton={false}
      >
        <DialogHeader
          className={cn(
            "items-start border-b border-border/70 px-4 text-left sm:px-6",
            hasBackAction ? "gap-0.5 pt-2.5 pb-3.5 sm:gap-1.5 sm:pt-3.5 sm:pb-4" : "gap-1 py-4 sm:py-4.5",
          )}
        >
          {hasBackAction && (
            <Button
              ref={historyButton}
              variant="ghost"
              size="sm"
              className="-ml-2 px-2"
              aria-label={showHistory ? undefined : t("updater.release_notes_dialog.back_to_history")}
              onClick={toggleReleaseHistory}
            >
              {showHistory ? (
                <>
                  {noteTitle}
                  <ChevronRight aria-hidden="true" />
                </>
              ) : (
                <>
                  <ChevronLeft aria-hidden="true" className="-ml-1" />
                  {t("updater.release_notes_dialog.history")}
                </>
              )}
            </Button>
          )}
          <DialogTitle
            className="flex min-w-0 items-center gap-2 text-base leading-snug font-semibold tracking-[-0.015em] tabular-nums [overflow-wrap:anywhere] sm:text-[1.125rem]"
            aria-live="polite"
          >
            {showHistory && <History aria-hidden="true" className="h-5 w-6 shrink-0 text-foreground-soft" />}
            {showHistory ? t("updater.release_notes_dialog.history") : noteTitle}
          </DialogTitle>
        </DialogHeader>
        {showHistory ? (
          <ReleaseHistory onSelect={() => (historyButton.current ?? closeButton.current)?.focus()}>
            {githubError}
          </ReleaseHistory>
        ) : (
          <ScrollArea
            key={request.version}
            keyboardScrollable
            className="mx-1"
            contentClassName="space-y-5 px-3 py-4 sm:px-5 sm:py-5"
          >
            <ReleaseNoteContent />
            {githubError}
          </ScrollArea>
        )}
        <DialogFooter className="mx-0 mb-0 shrink-0 flex-row flex-wrap items-center justify-end gap-2 border-t border-border/70 bg-surface-1/72 px-4 py-3 sm:px-6">
          {githubUrl && (
            <Button
              className="-ml-2 mr-auto px-2"
              variant="ghost"
              onClick={() => void openReleaseNotesOnGitHub(githubUrl)}
            >
              <ExternalLink aria-hidden="true" />
              {t("updater.release_notes_dialog.open_github")}
            </Button>
          )}
          <Button ref={closeButton} className="min-w-20" variant="outline" onClick={closeReleaseNotes}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
