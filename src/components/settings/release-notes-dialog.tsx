import { ExternalLink } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ReleaseHistory } from "@/components/settings/release-history";
import { RELEASE_NOTES_URL } from "@/constants/browser";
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

export function ReleaseNotesDialog({ getFallbackFocus }: { getFallbackFocus?: () => HTMLElement | null }) {
  const { t } = useTranslation("common");
  const open = useReleaseNotesStore((state) => state.open);
  const request = useReleaseNotesStore((state) => state.request);
  const content = useReleaseNotesStore((state) => state.content);
  const githubOpenFailed = useReleaseNotesStore((state) => state.githubOpenFailed);
  const view = useReleaseNotesStore((state) => state.view);
  const showHistory = view !== "note";
  const historyButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  if (!request) return null;

  const githubUrl = isMicrosoftStoreBuild()
    ? undefined
    : showHistory
      ? RELEASE_NOTES_URL
      : getReleaseNotesUrl(request.version, content.status);
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && closeReleaseNotes()}>
      <DialogContent
        className="max-h-[min(38rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-xl"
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
        <DialogHeader className="flex-row flex-wrap items-center justify-between">
          <DialogTitle className="min-w-0 leading-snug [overflow-wrap:anywhere]" aria-live="polite">
            {showHistory
              ? t("updater.release_notes_dialog.history")
              : t("updater.release_notes_dialog.title", { version: request.version })}
          </DialogTitle>
          {view !== "history" && content.status !== "unavailable" && (
            <Button ref={historyButton} variant="outline" onClick={toggleReleaseHistory}>
              {showHistory ? t("back") : t("updater.release_notes_dialog.history")}
            </Button>
          )}
        </DialogHeader>
        <ScrollArea
          key={showHistory ? "history" : request.version}
          keyboardScrollable
          contentClassName="space-y-4 pr-2"
        >
          {showHistory ? (
            <ReleaseHistory onSelect={() => (historyButton.current ?? closeButton.current)?.focus()} />
          ) : content.status === "ready" ? (
            content.sections.map(({ line, heading, blocks }) => (
              <section key={line} className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
                <h3 className="font-semibold">
                  {heading.kind === "custom" ? heading.text : t(`updater.release_notes_dialog.${heading.kind}`)}
                </h3>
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
            ))
          ) : (
            <div role="status" className="space-y-2 text-foreground-soft">
              <p>{t(`updater.release_notes_dialog.${content.status}`)}</p>
              {content.status === "loading" && <IndeterminateProgress />}
            </div>
          )}
          {githubUrl && githubOpenFailed && (
            <p role="alert" className="[overflow-wrap:anywhere]">
              {t("updater.release_notes_open_failed", { url: githubUrl })}
            </p>
          )}
        </ScrollArea>
        <DialogFooter>
          {githubUrl && (
            <Button variant="ghost" onClick={() => void openReleaseNotesOnGitHub(githubUrl)}>
              <ExternalLink aria-hidden="true" />
              {t("updater.release_notes_dialog.open_github")}
            </Button>
          )}
          <Button ref={closeButton} variant="outline" onClick={closeReleaseNotes}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
