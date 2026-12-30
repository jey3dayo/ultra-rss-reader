import { cn } from "cn";
import { iconControlSizeVariants } from "@/components/ui/control-size-variants";

export const ghostUtilityActionInteractionClassName = cn(
  "bg-transparent shadow-none hover:bg-transparent focus-visible:bg-transparent active:translate-y-0",
);

export const iconToolbarButtonClassName = cn(
  "motion-interactive-surface motion-pressable-surface inline-flex shrink-0 items-center justify-center rounded-md text-foreground-soft outline-none select-none transition-none hover:text-foreground active:text-foreground aria-expanded:bg-transparent aria-expanded:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-focus-ring disabled:pointer-events-none disabled:opacity-50 disabled:text-foreground-soft [&_svg]:pointer-events-none [&_svg]:shrink-0",
  iconControlSizeVariants(),
  ghostUtilityActionInteractionClassName,
);
