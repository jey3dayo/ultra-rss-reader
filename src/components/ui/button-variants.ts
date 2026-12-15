import { cva } from "class-variance-authority";
import { cn } from "cn";

import { MOTION_BUTTON_SURFACE_CLASS_NAME } from "@/constants";
import { fieldControlSizeVariants, iconControlSizeVariants } from "./control-size-variants";

const actionSpacing = "gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2";

const buttonVariants = cva(
  `${MOTION_BUTTON_SURFACE_CLASS_NAME} group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap outline-none select-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-focus-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-state-danger-border aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4`,
  {
    variants: {
      variant: {
        default:
          "border-border bg-surface-3 text-foreground shadow-elevation-1 hover:bg-surface-4 hover:text-foreground aria-expanded:bg-surface-4",
        outline:
          "border-border-strong bg-surface-1 text-foreground shadow-elevation-1 hover:bg-surface-2 hover:text-foreground aria-expanded:bg-surface-2",
        secondary:
          "border-border bg-surface-4 text-foreground-soft shadow-none hover:bg-surface-3 hover:text-foreground aria-expanded:bg-surface-3",
        ghost:
          "bg-transparent text-foreground-soft shadow-none hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent aria-expanded:text-foreground focus-visible:border-transparent",
        destructive:
          "border-state-danger-border bg-state-danger-surface text-state-danger-foreground shadow-none hover:border-state-danger-border hover:bg-state-danger-surface-hover focus-visible:border-state-danger-border focus-visible:ring-destructive",
        link: "border-transparent p-0 text-link shadow-none underline-offset-4 hover:text-link-hover hover:underline",
      },
      size: {
        default: cn(fieldControlSizeVariants(), actionSpacing),
        multiline: cn(
          actionSpacing,
          "min-h-8 min-w-0 max-w-full shrink whitespace-normal py-1 touch:min-h-11 [overflow-wrap:anywhere]",
        ),
        xs: "h-6 gap-1 rounded-md px-2 text-xs in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: cn(
          fieldControlSizeVariants({ size: "compact" }),
          "gap-1 rounded-md px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        ),
        lg: cn(
          fieldControlSizeVariants({ size: "wide" }),
          "gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        ),
        icon: iconControlSizeVariants({ size: "default" }),
        "icon-xs": cn(iconControlSizeVariants({ size: "xs" }), "rounded-md in-data-[slot=button-group]:rounded-md"),
        "icon-sm": cn(iconControlSizeVariants({ size: "sm" }), "rounded-md in-data-[slot=button-group]:rounded-md"),
        "icon-lg": iconControlSizeVariants({ size: "lg" }),
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export { buttonVariants };
