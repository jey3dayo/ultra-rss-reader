import { cn } from "cn";
import { Bookmark } from "lucide-react";

type FeedTagIconProps = {
  color?: string | null;
  className?: string;
  "data-testid"?: string;
};

export function FeedTagIcon({ color, className, "data-testid": testId }: FeedTagIconProps) {
  return (
    <Bookmark
      aria-hidden="true"
      className={cn("shrink-0", className)}
      color={color ?? undefined}
      data-testid={testId}
    />
  );
}
