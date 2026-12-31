import { cn } from "cn";
import type { ReactNode } from "react";

type SettingsEditorGridColumn = {
  key: string;
  content: ReactNode;
};

type SettingsEditorGridProps = {
  columns: SettingsEditorGridColumn[];
  containerTestId?: string;
  gridTestId?: string;
  columnTestId?: string;
};

export function SettingsEditorGrid({ columns, containerTestId, gridTestId, columnTestId }: SettingsEditorGridProps) {
  const populatedColumns = columns.filter((column) => column.content !== null && column.content !== undefined);

  if (populatedColumns.length === 0) {
    return null;
  }

  const usesTwoColumns = populatedColumns.length > 1;

  return (
    <div data-testid={containerTestId} className="@container">
      <div
        data-testid={gridTestId}
        className={cn("grid items-start gap-4", usesTwoColumns && "@min-[45rem]:grid-cols-2")}
      >
        {populatedColumns.map((column) => (
          <div key={column.key} data-testid={columnTestId} className="grid min-w-0 gap-4">
            {column.content}
          </div>
        ))}
      </div>
    </div>
  );
}
