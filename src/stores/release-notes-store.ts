import { Result } from "@praha/byethrow";
import { create } from "zustand";
import { getReleaseNotes, openExternalUrl } from "@/api/tauri-commands";
import { RELEASE_NOTES_URL } from "@/constants/browser";
import { getRestorableActiveElement } from "@/lib/dom/focus-restore";
import { isMicrosoftStoreBuild, parseDisplayReleaseNotes } from "@/lib/release-notes";
import { version as appVersion } from "../../package.json";

type ReleaseNotesContent =
  | { status: "loading" | "empty" | "network_error" | "load_error" | "unavailable" }
  | { status: "ready"; sections: ReturnType<typeof parseDisplayReleaseNotes> };

type ReleaseNotesRequest = { version: string; trigger: HTMLElement | null };

let latestGitHubOpenRequestId = 0;

export const useReleaseNotesStore = create<{
  open: boolean;
  request: ReleaseNotesRequest | null;
  content: ReleaseNotesContent;
  githubOpenFailed: boolean;
  historyPage: number;
  view: "note" | "history" | "historyWithBack";
}>(() => ({
  open: false,
  request: null,
  content: { status: "loading" },
  githubOpenFailed: false,
  historyPage: 1,
  view: "note",
}));

function setContent(request: ReleaseNotesRequest, content: ReleaseNotesContent): void {
  const current = useReleaseNotesStore.getState();
  if (current.open && current.request === request) useReleaseNotesStore.setState({ content });
}

function parseContent(body: string | null): ReleaseNotesContent {
  const sections = parseDisplayReleaseNotes(body ?? "");
  return sections.length > 0 ? { status: "ready", sections } : { status: "empty" };
}

async function loadReleaseNotes(request: ReleaseNotesRequest): Promise<void> {
  Result.pipe(
    await getReleaseNotes(request.version),
    Result.inspect(({ body }) => {
      setContent(request, parseContent(body));
    }),
    Result.inspectError((error) => {
      setContent(request, { status: error.type === "Retryable" ? "network_error" : "load_error" });
    }),
  );
}

export function openReleaseNotes(version = appVersion, view: "note" | "history" = "note"): void {
  const activeElement = getRestorableActiveElement();
  const trigger = activeElement?.tagName === "BODY" ? null : activeElement;
  if (view === "history" && typeof window !== "undefined" && window.__TAURI_INTERNALS__ != null) {
    useReleaseNotesStore.setState({
      ...useReleaseNotesStore.getInitialState(),
      open: true,
      request: { version, trigger },
      view,
    });
    return;
  }
  showVersion(version, trigger, 1);
}

export function toggleReleaseHistory(): void {
  latestGitHubOpenRequestId++;
  useReleaseNotesStore.setState(({ view }) => ({
    view: view === "note" ? "historyWithBack" : "note",
    githubOpenFailed: false,
  }));
}

export function selectRelease(version: string, body?: string | null): void {
  const { request, historyPage } = useReleaseNotesStore.getState();
  if (request) showVersion(version, request.trigger, historyPage, body);
}

function showVersion(version: string, trigger: HTMLElement | null, historyPage: number, body?: string | null): void {
  const request = { version, trigger };
  const available = typeof window !== "undefined" && window.__TAURI_INTERNALS__ != null;
  useReleaseNotesStore.setState({
    open: true,
    request,
    view: "note",
    historyPage,
    content: body === undefined ? { status: available ? "loading" : "unavailable" } : parseContent(body),
    githubOpenFailed: false,
  });
  if (available && body === undefined) void loadReleaseNotes(request);
}

export function closeReleaseNotes(): void {
  useReleaseNotesStore.setState({ open: false });
}

export function getReleaseNotesUrl(version: string, status: ReleaseNotesContent["status"], showHistory: boolean) {
  if (isMicrosoftStoreBuild()) return undefined;
  return showHistory || status === "empty"
    ? RELEASE_NOTES_URL
    : `${RELEASE_NOTES_URL}/tag/v${encodeURIComponent(version)}`;
}

export async function openReleaseNotesOnGitHub(url: string): Promise<void> {
  const { request } = useReleaseNotesStore.getState();
  const openRequestId = ++latestGitHubOpenRequestId;
  useReleaseNotesStore.setState({ githubOpenFailed: false });
  Result.pipe(
    await openExternalUrl(url),
    Result.inspectError(() => {
      const current = useReleaseNotesStore.getState();
      if (current.open && current.request === request && openRequestId === latestGitHubOpenRequestId) {
        useReleaseNotesStore.setState({ githubOpenFailed: true });
      }
    }),
  );
}
