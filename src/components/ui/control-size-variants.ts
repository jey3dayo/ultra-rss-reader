import { cva } from "class-variance-authority";

// `touch:` restores the touch-sized target on coarse pointers and in the mobile layout (see global.css).
const iconControlSizeVariants = cva("touch:size-11", {
  variants: {
    size: {
      xs: "size-6 [&_svg:not([class*='size-'])]:size-3",
      sm: "size-7 [&_svg:not([class*='size-'])]:size-3.5",
      default: "size-8 [&_svg:not([class*='size-'])]:size-4",
      lg: "size-9 [&_svg:not([class*='size-'])]:size-4.5",
    },
  },
  defaultVariants: {
    size: "default",
  },
});

// Text fields, selects, and the buttons that share a row with them use the same heights.
const fieldControlSizeVariants = cva("touch:h-11", {
  variants: {
    size: {
      compact: "h-7",
      default: "h-8",
      wide: "h-9",
    },
  },
  defaultVariants: {
    size: "default",
  },
});

export { fieldControlSizeVariants, iconControlSizeVariants };
