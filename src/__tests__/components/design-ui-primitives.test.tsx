import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { render, screen } from "@testing-library/react";
import { extractSortedUniqueRegistryMatches, sortedRegistryValues } from "@tests/helpers/design-registry";
import { compile } from "tailwindcss";
import { describe, expect, it, vi } from "vite-plus/test";
import { CommandDialog } from "@/components/ui/command";
import {
  MOTION_BROWSER_LOADING_BAR_CLASS_NAME,
  MOTION_BUTTON_SURFACE_CLASS_NAME,
  MOTION_CLASS_NAMES,
  MOTION_CONTEXTUAL_SURFACE_CLASS_NAME,
  MOTION_DATA_ATTRIBUTES,
  MOTION_DISCLOSURE_TRIGGER_CLASS_NAME,
  MOTION_GLOBAL_CSS_CONTRACT_SELECTORS,
  MOTION_KEYFRAMES_NAMES,
  MOTION_POPUP_DIALOG_CLASS_NAME,
  MOTION_POPUP_OVERLAY_CLASS_NAME,
} from "@/constants";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/design-system";

const globalCss = readFileSync(join(process.cwd(), "src/styles/global.css"), "utf8");
const motionCss = readFileSync(join(process.cwd(), "src/styles/motion.css"), "utf8");
const reducedMotionCss = motionCss.slice(motionCss.lastIndexOf("@media (prefers-reduced-motion: reduce)"));

const expectGlobalCssToContain = (...snippets: readonly string[]) => {
  for (const snippet of snippets) {
    expect(globalCss).toContain(snippet);
  }
};

const expectMotionCssToContain = (...snippets: readonly string[]) => {
  for (const snippet of snippets) {
    expect(motionCss).toContain(snippet);
  }
};

const themeTransitionCandidates = [
  "transition-transform",
  "transition-colors",
  "transition-[transform,width,height]",
  "duration-200",
  "duration-150",
  "duration-(--motion-duration-contextual)",
  "ease-standard",
  "before:transition-opacity",
  "before:duration-150",
  "motion-reduce:transition-none",
] as const;

let compiledTransitionUtilitiesCss: string | null = null;

async function getCompiledTransitionUtilitiesCss(): Promise<string> {
  if (compiledTransitionUtilitiesCss !== null) {
    return compiledTransitionUtilitiesCss;
  }

  const tailwindDir = join(process.cwd(), "node_modules/tailwindcss");
  const compiler = await compile(
    `@import "tailwindcss";
@theme inline {
  --ease-standard: var(--motion-ease-standard);
  --ease-emphasized: var(--motion-ease-emphasized);
}`,
    {
      base: tailwindDir,
      loadStylesheet: async (id, base) => {
        const filePath =
          id === "tailwindcss"
            ? join(tailwindDir, "index.css")
            : id.startsWith("tailwindcss/")
              ? join(tailwindDir, id.slice("tailwindcss/".length))
              : join(base, id);
        const content = readFileSync(filePath, "utf8");
        return { path: filePath, base: dirname(filePath), content };
      },
    },
  );
  compiledTransitionUtilitiesCss = compiler.build([...themeTransitionCandidates]);
  return compiledTransitionUtilitiesCss;
}

function inlineReducedMotionMedia(css: string): string {
  const marker = "@media (prefers-reduced-motion: reduce)";
  let output = "";
  let cursor = 0;

  while (true) {
    const index = css.indexOf(marker, cursor);
    if (index === -1) {
      output += css.slice(cursor);
      return output;
    }
    output += css.slice(cursor, index);
    const open = css.indexOf("{", index + marker.length);
    let depth = 1;
    let end = open + 1;
    while (end < css.length && depth > 0) {
      if (css[end] === "{") {
        depth += 1;
      } else if (css[end] === "}") {
        depth -= 1;
      }
      end += 1;
    }
    output += css.slice(open + 1, end - 1);
    cursor = end;
  }
}

const motionTokenDeclarations = Array.from(
  globalCss.matchAll(/--motion-(?:duration|ease)-[a-z-]+:\s*[^;]+;/g),
  (match) => match[0],
).join("\n");

async function appendThemeTransitionStyles(options?: { reducedMotion?: boolean }) {
  const utilitiesCss = await getCompiledTransitionUtilitiesCss();
  const tokenStyle = document.createElement("style");
  tokenStyle.textContent = `:root { ${motionTokenDeclarations} }`;
  const utilityStyle = document.createElement("style");
  utilityStyle.textContent = options?.reducedMotion ? inlineReducedMotionMedia(utilitiesCss) : utilitiesCss;
  const motionStyle = document.createElement("style");
  motionStyle.textContent = options?.reducedMotion ? inlineReducedMotionMedia(motionCss) : motionCss;
  document.head.append(tokenStyle, utilityStyle, motionStyle);
  return [tokenStyle, utilityStyle, motionStyle] as const;
}

const expectGlobalCssToContainMotionContract = () => {
  expect(extractSortedUniqueRegistryMatches(motionCss, /\.((?:motion|t)-[A-Za-z0-9_-]+|is-animating)\b/g)).toEqual(
    sortedRegistryValues(MOTION_CLASS_NAMES),
  );
  expect(extractSortedUniqueRegistryMatches(motionCss, /@keyframes ([A-Za-z0-9_-]+)/g)).toEqual(
    sortedRegistryValues(MOTION_KEYFRAMES_NAMES),
  );
  expect(extractSortedUniqueRegistryMatches(motionCss, /\[(data-[A-Za-z0-9_-]+)/g)).toEqual(
    sortedRegistryValues(MOTION_DATA_ATTRIBUTES),
  );

  for (const className of MOTION_CLASS_NAMES) {
    expectMotionCssToContain(`.${className}`);
  }

  for (const keyframesName of MOTION_KEYFRAMES_NAMES) {
    expectMotionCssToContain(`@keyframes ${keyframesName}`);
  }

  for (const dataAttribute of MOTION_DATA_ATTRIBUTES) {
    expectMotionCssToContain(`[${dataAttribute}`);
  }

  for (const selector of MOTION_GLOBAL_CSS_CONTRACT_SELECTORS) {
    expectMotionCssToContain(selector);
  }
};

describe("Design-themed UI primitives", () => {
  it("uses the shared theme duration for theme wipes and fallback paint transitions and keeps reduced motion immediate", () => {
    expectGlobalCssToContain("--motion-duration-theme: 180ms;");
    expectGlobalCssToContain("--motion-duration-theme-wipe: 500ms;");
    expectMotionCssToContain("animation: vertical-wipe var(--motion-duration-theme-wipe) ease-in-out forwards;");
    expectMotionCssToContain(
      "html.vertical-wipe-transition::view-transition-new(root),\n  .motion-browser-theme-wipe-overlay {\n    animation: none;",
    );
    expectMotionCssToContain(
      ":root.theme-transitioning body,",
      ":root.theme-transitioning body *,",
      "background-color var(--motion-duration-theme) var(--motion-ease-standard),",
      "border-color var(--motion-duration-theme) var(--motion-ease-standard),",
      "color var(--motion-duration-theme) var(--motion-ease-standard),",
      "fill var(--motion-duration-theme) var(--motion-ease-standard),",
      "stroke var(--motion-duration-theme) var(--motion-ease-standard),",
      "text-decoration-color var(--motion-duration-theme) var(--motion-ease-standard),",
      "outline-color var(--motion-duration-theme) var(--motion-ease-standard),",
      "var(--motion-theme-extra-transitions, --motion-theme-noop 0s linear);",
      "transition-duration: 0ms;",
    );
    expect(motionCss).not.toContain(':not([class*="transition"])');
    expect(reducedMotionCss).toContain(":root.theme-transitioning body *,");
    expect(reducedMotionCss).toContain("transition-duration: 0ms;");
  });

  it("computes normal-mode theme colors at 180ms while keeping component transitions and isolating descendants", async () => {
    const themeColorProperties =
      "background-color, border-color, color, fill, stroke, text-decoration-color, outline-color";
    const standardEase = "cubic-bezier(0.22, 1, 0.36, 1)";
    const emphasizedEase = "cubic-bezier(0.2, 0.8, 0.2, 1)";
    const tailwindDefaultEase = "cubic-bezier(0.4, 0, 0.2, 1)";
    const themeDurations = Array.from({ length: 7 }, () => "0.18s");
    const themeEases = Array.from({ length: 7 }, () => standardEase);
    const styles = await appendThemeTransitionStyles();
    document.documentElement.classList.add("theme-transitioning");
    const popup = document.createElement("div");
    popup.className = "motion-popup-surface";
    const popupChild = document.createElement("span");
    popup.append(popupChild);
    const indicator = document.createElement("div");
    indicator.className =
      "transition-[transform,width,height] duration-(--motion-duration-contextual) ease-standard motion-reduce:transition-none";
    const indicatorChild = document.createElement("span");
    indicator.append(indicatorChild);
    const toast = document.createElement("div");
    toast.className = "transition-transform duration-200 motion-reduce:transition-none";
    const toastChild = document.createElement("span");
    toast.append(toastChild);
    const colors = document.createElement("div");
    colors.className = "transition-colors duration-150";
    const beforePseudoOwner = document.createElement("div");
    beforePseudoOwner.className = "transition-transform duration-200 before:transition-opacity before:duration-150";
    document.body.append(popup, indicator, toast, colors, beforePseudoOwner);

    try {
      const popupStyle = getComputedStyle(popup);
      expect(popupStyle.transitionProperty).toBe(`${themeColorProperties}, opacity, transform`);
      expect(popupStyle.transitionDuration).toBe([...themeDurations, "0.2s", "0.2s"].join(", "));
      expect(popupStyle.transitionTimingFunction).toBe([...themeEases, standardEase, emphasizedEase].join(", "));

      const indicatorStyle = getComputedStyle(indicator);
      expect(indicatorStyle.transitionProperty).toBe(`${themeColorProperties}, transform, width, height`);
      expect(indicatorStyle.transitionDuration).toBe([...themeDurations, "0.18s", "0.18s", "0.18s"].join(", "));
      expect(indicatorStyle.transitionTimingFunction).toBe(Array.from({ length: 10 }, () => standardEase).join(", "));

      const toastStyle = getComputedStyle(toast);
      expect(toastStyle.transitionProperty).toBe(`${themeColorProperties}, transform, translate, scale, rotate`);
      expect(toastStyle.transitionDuration).toBe([...themeDurations, "0.2s", "0.2s", "0.2s", "0.2s"].join(", "));
      expect(toastStyle.transitionTimingFunction).toBe(
        [...themeEases, ...Array.from({ length: 4 }, () => tailwindDefaultEase)].join(", "),
      );

      const colorsStyle = getComputedStyle(colors);
      expect(colorsStyle.transitionProperty).toBe(`${themeColorProperties}, --motion-theme-noop`);
      expect(colorsStyle.transitionDuration).toBe([...themeDurations, "0s"].join(", "));
      expect(colorsStyle.transitionTimingFunction).toBe([...themeEases, "linear"].join(", "));

      for (const child of [popupChild, indicatorChild, toastChild]) {
        const childStyle = getComputedStyle(child);
        expect(childStyle.transitionProperty).toBe(`${themeColorProperties}, --motion-theme-noop`);
        expect(childStyle.transitionDuration).toBe([...themeDurations, "0s"].join(", "));
        expect(childStyle.transitionTimingFunction).toBe([...themeEases, "linear"].join(", "));
      }

      for (const pseudo of ["::before", "::after"] as const) {
        const pseudoStyle = getComputedStyle(toast, pseudo);
        expect(pseudoStyle.transitionProperty).toBe(`${themeColorProperties}, --motion-theme-noop`);
        expect(pseudoStyle.transitionDuration).toBe([...themeDurations, "0s"].join(", "));
        expect(pseudoStyle.transitionTimingFunction).toBe([...themeEases, "linear"].join(", "));
      }

      const beforePseudoStyle = getComputedStyle(beforePseudoOwner, "::before");
      expect(beforePseudoStyle.transitionProperty).toBe(`${themeColorProperties}, opacity`);
      expect(beforePseudoStyle.transitionDuration).toBe([...themeDurations, "0.15s"].join(", "));
      expect(beforePseudoStyle.transitionTimingFunction).toBe([...themeEases, tailwindDefaultEase].join(", "));
    } finally {
      popup.remove();
      indicator.remove();
      toast.remove();
      colors.remove();
      beforePseudoOwner.remove();
      document.documentElement.classList.remove("theme-transitioning");
      for (const style of styles) {
        style.remove();
      }
    }
  });

  it("keeps toast-stack-item transform and opacity transitions during theme fallback", async () => {
    const themeColorProperties =
      "background-color, border-color, color, fill, stroke, text-decoration-color, outline-color";
    const standardEase = "cubic-bezier(0.22, 1, 0.36, 1)";
    const themeDurations = Array.from({ length: 7 }, () => "0.18s");
    const styles = await appendThemeTransitionStyles();
    document.documentElement.classList.add("theme-transitioning");
    const stackItem = document.createElement("div");
    stackItem.className = "toast-stack-item";
    document.body.append(stackItem);

    try {
      const style = getComputedStyle(stackItem);
      expect(style.transitionProperty).toBe(`${themeColorProperties}, transform, opacity`);
      expect(style.transitionDuration).toBe([...themeDurations, "0.16s", "0.16s"].join(", "));
      expect(style.transitionTimingFunction).toBe(Array.from({ length: 9 }, () => standardEase).join(", "));
    } finally {
      stackItem.remove();
      document.documentElement.classList.remove("theme-transitioning");
      for (const style of styles) {
        style.remove();
      }
    }
  });

  it("computes reduced-motion theme fallback as 0ms without inheriting extra transitions", async () => {
    const themeColorProperties =
      "background-color, border-color, color, fill, stroke, text-decoration-color, outline-color";
    const styles = await appendThemeTransitionStyles({ reducedMotion: true });
    document.documentElement.classList.add("theme-transitioning");
    const popup = document.createElement("div");
    popup.className = "motion-popup-surface";
    const popupChild = document.createElement("span");
    popup.append(popupChild);
    const toast = document.createElement("div");
    toast.className = "transition-transform duration-200 motion-reduce:transition-none";
    const toastChild = document.createElement("span");
    toast.append(toastChild);
    document.body.append(popup, toast);

    try {
      expect(getComputedStyle(popup).transitionProperty).toBe(`${themeColorProperties}, opacity, transform`);
      expect(getComputedStyle(toast).transitionProperty).toBe(
        `${themeColorProperties}, transform, translate, scale, rotate`,
      );
      for (const element of [popup, popupChild, toast, toastChild]) {
        expect(getComputedStyle(element).transitionDuration).toBe("0s");
      }
      for (const child of [popupChild, toastChild]) {
        expect(getComputedStyle(child).transitionProperty).toBe(`${themeColorProperties}, --motion-theme-noop`);
      }
      for (const pseudo of ["::before", "::after"] as const) {
        expect(getComputedStyle(toast, pseudo).transitionProperty).toBe(`${themeColorProperties}, --motion-theme-noop`);
        expect(getComputedStyle(toast, pseudo).transitionDuration).toBe("0s");
      }
    } finally {
      popup.remove();
      toast.remove();
      document.documentElement.classList.remove("theme-transitioning");
      for (const style of styles) {
        style.remove();
      }
    }
  });

  it("uses warm surface styling for shared button variants", () => {
    render(
      <>
        <Button>Primary</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Delete</Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "Primary" })).toHaveClass("bg-surface-3", "shadow-elevation-1");
    expect(screen.getByRole("button", { name: "Primary" })).toHaveClass(MOTION_BUTTON_SURFACE_CLASS_NAME);
    expect(screen.getByRole("button", { name: "Primary" })).toHaveClass("rounded-md");
    expect(screen.getByRole("button", { name: "Outline" })).toHaveClass("bg-surface-1", "border-border-strong");
    expect(screen.getByRole("button", { name: "Outline" })).toHaveClass("rounded-md");
    expect(screen.getByRole("button", { name: "Ghost" })).toHaveClass("text-foreground-soft");
    expect(screen.getByRole("button", { name: "Ghost" })).toHaveClass("focus-visible:border-transparent");
    expect(screen.getByRole("button", { name: "Ghost" })).toHaveClass("rounded-md");
    expect(screen.getByRole("button", { name: "Delete" })).toHaveClass(
      "border-state-danger-border",
      "bg-state-danger-surface",
      "text-state-danger-foreground",
    );
    expect(screen.getByRole("button", { name: "Delete" })).toHaveClass("rounded-md");
  });

  it("uses warm field surfaces for inputs and selects", () => {
    render(
      <>
        <Input aria-label="Feed URL" placeholder="https://example.com/feed.xml" />
        <Select value="dark" onValueChange={vi.fn()}>
          <SelectTrigger aria-label="Theme">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="light">Light</SelectItem>
            <SelectItem value="dark">Dark</SelectItem>
          </SelectPopup>
        </Select>
      </>,
    );

    const input = screen.getByRole("textbox", { name: "Feed URL" });
    expect(input).toHaveClass(
      "bg-surface-1",
      "border-border",
      "selection:bg-text-selection",
      "selection:text-text-selection-foreground",
    );
    expect(input).not.toHaveClass("selection:bg-primary");
    expect(screen.getByRole("combobox", { name: "Theme" })).toHaveClass("bg-surface-1", "border-border");
    expectGlobalCssToContainMotionContract();
    expectMotionCssToContain(
      "@starting-style",
      `.${MOTION_DISCLOSURE_TRIGGER_CLASS_NAME}:hover`,
      "border-color: color-mix(in srgb, var(--color-border-strong) 28%, transparent);",
      `.${MOTION_CONTEXTUAL_SURFACE_CLASS_NAME}:focus-within`,
      "html.vertical-wipe-transition::view-transition-old(root)",
      "html.vertical-wipe-transition::view-transition-new(root)",
      "@media (prefers-reduced-motion: reduce)",
    );
    expect(reducedMotionCss).toContain(".motion-loading-dot");
    expect(reducedMotionCss).toContain("animation: motion-loading-pulse");
    expect(reducedMotionCss).toContain(".animate-indeterminate");
    expect(reducedMotionCss).toContain(`.${MOTION_BROWSER_LOADING_BAR_CLASS_NAME} > .animate-indeterminate`);
    expect(reducedMotionCss).toMatch(
      new RegExp(
        `\\.${MOTION_BROWSER_LOADING_BAR_CLASS_NAME} > \\.animate-indeterminate\\s*\\{[^}]*animation:\\s*none;[^}]*width:\\s*100%;`,
      ),
    );
    expect(reducedMotionCss).toContain(".motion-popup-surface");
    expect(reducedMotionCss).toMatch(
      /\.popup-dialog-top-anchored\.motion-popup-dialog\[data-open\][^{]*\{[^}]*translate\(-50%, 0\)/,
    );
    expect(reducedMotionCss).not.toContain(".motion-list-item-enter");
    expect(motionCss).toContain(".motion-filter-toggle[data-pressed]");
    expect(motionCss).toContain("transform: translateY(-1px);");
    expect(globalCss).not.toContain(
      "box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-border-strong) 28%, transparent);",
    );
    expect(motionCss).not.toContain(
      "box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-border-strong) 28%, transparent);",
    );
    expect(globalCss).not.toContain(":root.theme-transitioning body");
    expect(motionCss).toContain(":root.theme-transitioning body");
    expect(globalCss).not.toContain(
      "background-color, border-color, color, fill, stroke, box-shadow, text-decoration-color, outline-color",
    );
    expect(motionCss).not.toContain(
      "background-color, border-color, color, fill, stroke, box-shadow, text-decoration-color, outline-color",
    );
  });

  it("syncs OS contrast accessibility modes through shared design tokens", () => {
    expectGlobalCssToContain(
      "@media (prefers-contrast: more)",
      "--border: color-mix(in srgb, var(--foreground) 24%, transparent);",
      "--ring: color-mix(in srgb, var(--primary) 70%, var(--foreground));",
      "--browser-overlay-rail-border: color-mix(in srgb, var(--foreground) 32%, transparent);",
      "@media (forced-colors: active)",
      "--background: Canvas;",
      "--foreground: CanvasText;",
      "--primary: Highlight;",
      "--primary-foreground: HighlightText;",
      "--border: ButtonBorder;",
      "--ring: Highlight;",
      "--sidebar-selection-gradient: linear-gradient(90deg, Highlight 0%, Highlight 100%);",
      "--overlay-action-surface-focus: Highlight;",
      "--browser-overlay-state-detail-border: ButtonBorder;",
    );
  });

  it("uses semantic danger borders for invalid field states", () => {
    render(
      <>
        <Input aria-label="Broken URL" aria-invalid={true} />
        <Select value="light" onValueChange={vi.fn()}>
          <SelectTrigger aria-label="Theme" aria-invalid={true}>
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            <SelectItem value="light">Light</SelectItem>
          </SelectPopup>
        </Select>
      </>,
    );

    expect(screen.getByRole("textbox", { name: "Broken URL" })).toHaveClass("aria-invalid:border-state-danger-border");
    expect(screen.getByRole("combobox", { name: "Theme" })).toHaveClass("aria-invalid:border-state-danger-border");
  });

  it("uses semantic success tokens for checked checkboxes", () => {
    render(<Checkbox aria-label="Keep selected" checked={true} onCheckedChange={vi.fn()} />);

    const checkbox = screen.getByRole("checkbox", { name: "Keep selected" });
    expect(checkbox).toHaveAttribute("data-tone", "success");
    expect(checkbox).toHaveClass(
      "data-[checked]:border-state-success-border",
      "data-[checked]:bg-state-success-surface",
      "data-[checked]:text-state-success-foreground",
    );
  });

  it("uses neutral surface tokens for neutral checkboxes when checked, mixed, or disabled", () => {
    render(
      <>
        <Checkbox aria-label="Neutral checked" tone="neutral" checked={true} onCheckedChange={vi.fn()} />
        <Checkbox aria-label="Neutral mixed" tone="neutral" indeterminate={true} onCheckedChange={vi.fn()} />
        <Checkbox aria-label="Neutral disabled" tone="neutral" checked={true} disabled onCheckedChange={vi.fn()} />
      </>,
    );

    const checked = screen.getByRole("checkbox", { name: "Neutral checked" });
    const mixed = screen.getByRole("checkbox", { name: "Neutral mixed" });
    const disabled = screen.getByRole("checkbox", { name: "Neutral disabled" });

    for (const checkbox of [checked, mixed, disabled]) {
      expect(checkbox).toHaveAttribute("data-tone", "neutral");
      expect(checkbox).toHaveClass(
        "data-[tone=neutral]:data-[checked]:border-border-strong",
        "data-[tone=neutral]:data-[checked]:bg-surface-4",
        "data-[tone=neutral]:data-[checked]:text-foreground",
        "data-[tone=neutral]:data-[indeterminate]:border-border-strong",
        "data-[tone=neutral]:data-[indeterminate]:bg-surface-4",
        "data-[tone=neutral]:data-[indeterminate]:text-foreground",
      );
    }
    expect(checked).toHaveAttribute("aria-checked", "true");
    expect(mixed).toHaveAttribute("aria-checked", "mixed");
    expect(mixed).toHaveAttribute("data-indeterminate", "");
    expect(disabled).toHaveAttribute("aria-disabled", "true");
  });

  it("renders dialogs with warm overlay and elevated surface styling", () => {
    render(
      <Dialog open={true} onOpenChange={vi.fn()}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Confirm</DialogTitle>
            <DialogDescription>Apply the warm theme</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );

    const overlay = document.querySelector('[data-slot="dialog-overlay"]');

    expect(overlay).toHaveClass("bg-dialog-overlay", "bg-dialog-scrim", "supports-backdrop-filter:backdrop-blur-sm");
    expect(overlay).toHaveClass(MOTION_POPUP_OVERLAY_CLASS_NAME);
    expectGlobalCssToContain(
      "--color-dialog-overlay: var(--dialog-overlay);",
      "--dialog-overlay: rgba(38, 37, 30, 0.18);",
      ":root.dark {",
      "--dialog-overlay: rgba(28, 25, 21, 0.6);",
    );
    expect(screen.getByRole("dialog", { name: "Confirm" })).toHaveClass(
      "bg-surface-2",
      "border",
      "border-border",
      "shadow-elevation-3",
    );
    expect(screen.getByRole("dialog", { name: "Confirm" })).toHaveClass(MOTION_POPUP_DIALOG_CLASS_NAME);
    expect(screen.getByRole("dialog", { name: "Confirm" })).toHaveClass(
      "focus-visible:border-border-strong",
      "focus-visible:ring-2",
      "focus-visible:ring-focus-ring",
    );
  });

  it("uses the readable overlay token when requested", () => {
    render(
      <Dialog open={true} onOpenChange={vi.fn()}>
        <DialogContent showCloseButton={false} overlayPreset="readable">
          <DialogHeader>
            <DialogTitle>Readable dialog</DialogTitle>
            <DialogDescription>Use the softer readable scrim</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );

    const overlay = document.querySelector('[data-slot="dialog-overlay"]');

    expect(overlay).toHaveClass(
      "bg-dialog-overlay-readable",
      "bg-dialog-scrim-readable",
      "supports-backdrop-filter:backdrop-blur-none",
    );
    expectGlobalCssToContain(
      "--color-dialog-overlay-readable: var(--dialog-overlay-readable);",
      "--dialog-overlay-readable: rgba(242, 241, 237, 0.6);",
      "--dialog-overlay-readable: rgba(28, 25, 21, 0.72);",
    );
  });

  it("uses the readable scrim token for command palette dialogs", () => {
    render(
      <CommandDialog open={true} onOpenChange={vi.fn()} title="Command search" description="Find an action">
        <div>Command content</div>
      </CommandDialog>,
    );

    const overlay = document.querySelector('[data-slot="dialog-overlay"]');

    expect(screen.getByRole("dialog", { name: "Command search" })).toHaveTextContent("Command content");
    expect(overlay).toHaveClass(
      "bg-dialog-overlay-readable",
      "bg-dialog-scrim-readable",
      "supports-backdrop-filter:backdrop-blur-none",
    );
  });
});
