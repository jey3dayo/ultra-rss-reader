import { ExternalLink } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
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
import {
  closeReleaseNotes,
  getReleaseNotesUrl,
  openReleaseNotesOnGitHub,
  useReleaseNotesStore,
} from "@/stores/release-notes-store";

export function ReleaseNotesDialog({ getFallbackFocus }: { getFallbackFocus?: () => HTMLElement | null }) {
  const { t } = useTranslation("common");
  const open = useReleaseNotesStore((state) => state.open);
  const request = useReleaseNotesStore((state) => state.request);
  const content = useReleaseNotesStore((state) => state.content);
  const githubOpenFailed = useReleaseNotesStore((state) => state.githubOpenFailed);
  const closeButton = useRef<HTMLButtonElement>(null);
  if (!request) return null;

  const githubUrl = getReleaseNotesUrl(request.version, content.status);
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
        <DialogHeader>
          <DialogTitle className="break-words">
            {t("updater.release_notes_dialog.title", { version: request.version })}
          </DialogTitle>
        </DialogHeader>
        <ScrollArea keyboardScrollable contentClassName="space-y-4 pr-2">
          {content.status === "ready" ? (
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
          {githubOpenFailed && (
            <p role="alert" className="[overflow-wrap:anywhere]">
              {t("updater.release_notes_open_failed", { url: githubUrl })}
            </p>
          )}
        </ScrollArea>
        <DialogFooter>
          <Button variant="ghost" onClick={() => void openReleaseNotesOnGitHub(githubUrl)}>
            <ExternalLink aria-hidden="true" />
            {t("updater.release_notes_dialog.open_github")}
          </Button>
          <Button ref={closeButton} variant="outline" onClick={closeReleaseNotes}>
            {t("close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
