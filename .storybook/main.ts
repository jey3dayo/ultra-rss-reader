import path from "node:path";
import type { StorybookConfig } from "@storybook/react-vite";
import typescript6 from "@typescript/typescript6/package.json" with { type: "json" };
import { mergeConfig } from "vite";

const config: StorybookConfig = {
  stories: ["../src/**/*.stories.@(ts|tsx)"],
  staticDirs: [{ from: "./fixtures", to: "/storybook-fixtures" }],
  storySorts: [
    {
      method: "alphabetical",
      order: [
        "UI Reference",
        [
          "Foundations Canvas",
          "Input Controls Canvas",
          "Button Controls Canvas",
          "Shell & Overlay Canvas",
          "Settings Workspace Canvas",
          "Navigation & Collections Canvas",
          "View Specimens Canvas",
        ],
        "Shared",
        ["Layout", "Inputs", "Rows", "Controls", "Dialogs", "Navigation", "Feedback", "Data Display"],
        "Primitives",
        "Settings",
        ["Shell", "Category", "Account", "Section", "Nav"],
        "Reader",
        ["Article List", "Article", "Sidebar", "Dialog", "Menu", "Browser"],
        "Subscriptions",
        ["Summary", "List", "Detail", "Dialogs"],
        "Internal",
        ["Debug", "Review"],
      ],
    },
  ],
  typescript: { docgenSpecifier: typescript6.name },
  addons: ["@storybook/addon-a11y", "@storybook/addon-docs"],
  framework: "@storybook/react-vite",
  async viteFinal(config) {
    return mergeConfig(config, {
      resolve: {
        alias: {
          "@": path.resolve(import.meta.dirname, "../src"),
          "@tests": path.resolve(import.meta.dirname, "../tests"),
        },
      },
    });
  },
};

export default config;
