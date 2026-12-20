import { cn } from "cn";
import type { ReactNode } from "react";

export type SectionHeadingProps = {
  children: ReactNode;
  className?: string;
  settingsControlId?: string;
};

export function SectionHeading({ children, className, settingsControlId }: SectionHeadingProps) {
  return (
    <h3
      data-settings-control={settingsControlId}
      tabIndex={settingsControlId ? -1 : undefined}
      className={cn(
        "mb-3 select-none font-sans text-(length:--font-size-sm) leading-[1.35] font-medium text-[color:var(--section-heading-color)]",
        className,
      )}
    >
      {children}
    </h3>
  );
}
