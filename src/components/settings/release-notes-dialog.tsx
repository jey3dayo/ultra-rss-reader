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
      <div role="status" className="space-y-2 text-foreground-soft">
        <p>{t(key)}</p>
        {content.status === "loading" && <IndeterminateProgress />}
      </div>
    );
  }
  return content.sections.map(({ line, heading, blocks }) => (
    <section key={line} className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <h3 className="font-semibold">{heading.kind === "custom" ? heading.text : t(heading.kind)}</h3>
      {blocks.map((block) =>
        block.kind === "list" ? (
          <ul key={block.line} className="list-disc space-y-1 pl-5 leading-relaxed">
            {block.items.map((item) => (
              <li key={item.line}>{item.text}</li>
            ))}
          </ul>
        ) : (
          <p key={block.line} className="leading-relaxed">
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

  const githubUrl = getReleaseNotesUrl(request.version, status, showHistory);
  const noteTitle = t("updater.release_notes_dialog.title", { version: request.version });
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && closeReleaseNotes()}>
      <DialogContent
        className="max-h-[min(38rem,calc(100dvh-2rem))] grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-4 sm:max-w-xl sm:p-6"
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
        <DialogHeader className="items-start text-left">
          {view !== "history" && status !== "unavailable" && (
            <Button
              ref={historyButton}
              variant="ghost"
              size="sm"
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
                  <ChevronLeft aria-hidden="true" />
                  {t("updater.release_notes_dialog.history")}
                </>
              )}
            </Button>
          )}
          <DialogTitle
            className="flex min-w-0 items-center gap-2 font-semibold leading-snug [overflow-wrap:anywhere]"
            aria-live="polite"
          >
            {showHistory && <History aria-hidden="true" className="h-5 w-6 shrink-0 text-foreground-soft" />}
            {showHistory ? t("updater.release_notes_dialog.history") : noteTitle}
          </DialogTitle>
        </DialogHeader>
        <ScrollArea
          key={showHistory ? "history" : request.version}
          keyboardScrollable
          className={showHistory ? "-mx-2" : undefined}
          contentClassName={showHistory ? "space-y-4" : "space-y-4 pr-2"}
        >
          {showHistory ? (
            <ReleaseHistory onSelect={() => (historyButton.current ?? closeButton.current)?.focus()} />
          ) : (
            <ReleaseNoteContent />
          )}
          {githubUrl && githubOpenFailed && (
            <p role="alert" className="[overflow-wrap:anywhere]">
              {t("updater.release_notes_open_failed", { url: githubUrl })}
            </p>
          )}
        </ScrollArea>
        <DialogFooter className="-mx-4 -mb-4 flex-row flex-wrap items-center justify-end px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6">
          {githubUrl && (
            <Button className="mr-auto px-1" variant="ghost" onClick={() => void openReleaseNotesOnGitHub(githubUrl)}>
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
