import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { getReleaseHistory } from "@/api/tauri-commands";
import { Button, IndeterminateProgress } from "@/design-system";
import { unwrapReadQueryResult } from "@/hooks/create-query";
import { selectRelease, useReleaseNotesStore } from "@/stores/release-notes-store";
import { version as appVersion } from "../../../package.json";

export function ReleaseHistory({ onSelect }: { onSelect: () => void }) {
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
  const showNotes = (version: string, body?: string | null) => {
    onSelect();
    selectRelease(version, body);
  };
  return (
    <div className="space-y-3">
      <Button variant="outline" onClick={() => showNotes(appVersion, installed?.body)}>
        {t("installed", { version: appVersion })}
      </Button>
      {isPending && (
        <div role="status">
          {t("history_loading")}
          <IndeterminateProgress />
        </div>
      )}
      {isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          {t("history_error")}
          <Button variant="outline" onClick={() => void refetch()}>
            {t("retry")}
          </Button>
        </div>
      )}
      {data?.releases.length === 0 && <p role="status">{t("history_empty")}</p>}
      <ul className="space-y-1">
        {others?.map(({ version, body }) => (
          <li key={version}>
            <Button
              variant="ghost"
              className="w-full justify-start tabular-nums"
              onClick={() => showNotes(version, body)}
            >
              <span className="truncate">v{version}</span>
            </Button>
          </li>
        ))}
      </ul>
      {(page > 1 || data?.has_more) && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            variant="outline"
            disabled={page === 1}
            onClick={() => useReleaseNotesStore.setState({ historyPage: page - 1 })}
          >
            {t("newer")}
          </Button>
          <Button
            variant="outline"
            disabled={!data?.has_more}
            onClick={() => useReleaseNotesStore.setState({ historyPage: page + 1 })}
          >
            {t("older")}
          </Button>
        </div>
      )}
    </div>
  );
}
