import { cn } from "cn";
import { Check } from "lucide-react";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { LoadingActionContent } from "@/design-system";
import { SettingsActionButton } from "./shared/settings-action-button";

type SettingsLoadingActionButtonProps = Omit<ComponentProps<typeof SettingsActionButton>, "children"> & {
  loading?: boolean;
  loadingDelayMs?: number;
  loadingLabel?: ReactNode;
  disabledWhenLoading?: boolean;
  spinner?: ReactNode;
  success?: boolean;
  successLabel?: ReactNode;
  children: ReactNode;
};

function DelayedLoadingContent({
  delayMs,
  loadingLabel,
  spinner,
  children,
}: ComponentProps<typeof LoadingActionContent> & { delayMs: number }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!delayMs) return;
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  return (
    <span className="inline-grid place-items-center">
      <span aria-hidden={visible} className={cn("col-start-1 row-start-1", visible && "invisible")}>
        {children}
      </span>
      <span
        aria-hidden={!visible}
        className={cn(
          "col-start-1 row-start-1 inline-flex items-center gap-2",
          !visible && "invisible [&_svg]:animate-none",
        )}
      >
        <LoadingActionContent loading loadingLabel={loadingLabel} spinner={spinner}>
          {children}
        </LoadingActionContent>
      </span>
    </span>
  );
}

export function SettingsLoadingActionButton({
  children,
  loading = false,
  loadingDelayMs = 0,
  loadingLabel,
  disabledWhenLoading = true,
  disabled,
  spinner,
  success = false,
  successLabel,
  className,
  tone,
  ...props
}: SettingsLoadingActionButtonProps) {
  const showSuccess = success && !loading && !disabled;

  const label = showSuccess ? (
    <span className="inline-flex items-center gap-2">
      <Check className="size-3.5 shrink-0" aria-hidden="true" />
      {successLabel ?? children}
    </span>
  ) : (
    children
  );

  return (
    <>
      <SettingsActionButton
        {...props}
        className={cn("gap-2", className)}
        tone={showSuccess ? "success" : tone}
        disabled={disabled || (loading && disabledWhenLoading)}
        aria-busy={loading || undefined}
      >
        {loadingDelayMs > 0 ? (
          <DelayedLoadingContent
            key={loading ? loadingDelayMs : 0}
            delayMs={loading ? loadingDelayMs : 0}
            loadingLabel={loadingLabel}
            spinner={spinner}
          >
            {label}
          </DelayedLoadingContent>
        ) : (
          <LoadingActionContent loading={loading} loadingLabel={loadingLabel} spinner={spinner}>
            {label}
          </LoadingActionContent>
        )}
      </SettingsActionButton>
      {successLabel !== undefined ? (
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {showSuccess ? successLabel : null}
        </span>
      ) : null}
    </>
  );
}
