import type { Decorator, StoryContext } from "@storybook/react-vite";
import "@testing-library/jest-dom/vitest";
import { createElement } from "react";
import { describe, expect, it } from "vite-plus/test";
import preview from "../../.storybook/preview";
import { setupBrowserTestDom } from "./browser-test-globals";
import { renderStory, type StoryDecorator, type StoryLike, type StoryMeta } from "./render-story";

setupBrowserTestDom();

function renderStoryFromUntypedCallBoundary<TArgs extends Record<string, unknown>>(
  meta: StoryMeta<TArgs>,
  story: StoryLike<TArgs>,
  options: unknown,
): ReturnType<typeof renderStory<TArgs>> {
  const renderWithUnknownOptions = renderStory as (
    meta: StoryMeta<TArgs>,
    story: StoryLike<TArgs>,
    options: unknown,
  ) => ReturnType<typeof renderStory<TArgs>>;
  return renderWithUnknownOptions(meta, story, options);
}

describe("renderStory", () => {
  it("applies global preview parameters before meta and story parameters", () => {
    const snapshots: Array<Record<string, unknown>> = [];

    renderStory<{ label: string }>(
      {
        component: ({ label }: { label: string }) => createElement("span", null, label),
        args: { label: "base" },
        parameters: {
          layout: "centered",
        },
      },
      {
        parameters: {
          backgrounds: {
            default: "light",
          },
        },
        render: (args, context) => {
          snapshots.push(context.parameters);
          return createElement("span", null, args.label);
        },
      },
    );

    expect(snapshots[0]).toMatchObject({
      ...preview.parameters,
      layout: "centered",
      backgrounds: {
        default: "light",
      },
    });
  });

  it("deep merges nested parameters while keeping story values last", () => {
    const originalParameters = preview.parameters;
    const snapshots: Array<Record<string, unknown>> = [];

    preview.parameters = {
      ...preview.parameters,
      controls: {
        expanded: true,
        matchers: {
          color: /(background|color)$/i,
          date: /Date$/i,
        },
      },
      docs: {
        canvas: {
          sourceState: "shown",
        },
      },
    };

    try {
      renderStory<{ label: string }>(
        {
          component: ({ label }: { label: string }) => createElement("span", null, label),
          args: { label: "base" },
          parameters: {
            controls: {
              matchers: {
                color: /color$/i,
              },
            },
            docs: {
              page: "meta-docs",
            },
          },
        },
        {
          parameters: {
            controls: {
              include: ["label"],
            },
            docs: {
              canvas: {
                sourceState: "hidden",
              },
            },
          },
          render: (args, context) => {
            snapshots.push(context.parameters);
            return createElement("span", null, args.label);
          },
        },
      );
    } finally {
      preview.parameters = originalParameters;
    }

    expect(snapshots[0]).toMatchObject({
      controls: {
        expanded: true,
        include: ["label"],
        matchers: {
          color: /color$/i,
          date: /Date$/i,
        },
      },
      docs: {
        canvas: {
          sourceState: "hidden",
        },
        page: "meta-docs",
      },
    });
  });

  it("applies global preview decorators outside meta and story decorators when configured", () => {
    const originalDecorators = preview.decorators;
    const calls: string[] = [];
    const createDecorator =
      (name: string): StoryDecorator<{ label: string }> =>
      (Story) => {
        calls.push(`${name}:before`);
        const output = Story();
        calls.push(`${name}:after`);
        return output;
      };
    const globalDecorator: Decorator = (Story) => {
      calls.push("global:before");
      const output = Story();
      calls.push("global:after");
      return output;
    };

    preview.decorators = [globalDecorator];

    try {
      renderStory(
        {
          component: ({ label }: { label: string }) => createElement("span", null, label),
          args: { label: "decorated" },
          decorators: [createDecorator("meta")],
        },
        {
          decorators: [createDecorator("story")],
        },
      );
    } finally {
      preview.decorators = originalDecorators;
    }

    expect(calls).toEqual([
      "global:before",
      "meta:before",
      "story:before",
      "story:after",
      "meta:after",
      "global:after",
    ]);
  });

  it("composes meta decorators outside story decorators in Storybook order", () => {
    const calls: string[] = [];
    const createDecorator =
      (name: string): StoryDecorator<{ label: string }> =>
      (Story, context) => {
        calls.push(`${name}:before:${context.args.label}`);
        const output = Story();
        calls.push(`${name}:after:${context.args.label}`);
        return createElement("div", { "data-decorator": name }, output);
      };

    const { container } = renderStory(
      {
        component: ({ label }: { label: string }) => {
          calls.push(`component:${label}`);
          return createElement("span", null, label);
        },
        args: { label: "meta" },
        decorators: [createDecorator("meta-first"), createDecorator("meta-second")],
      },
      {
        args: { label: "story" },
        decorators: [createDecorator("story-first"), createDecorator("story-second")],
      },
    );

    expect(calls).toEqual([
      "meta-first:before:story",
      "meta-second:before:story",
      "story-first:before:story",
      "story-second:before:story",
      "story-second:after:story",
      "story-first:after:story",
      "meta-second:after:story",
      "meta-first:after:story",
      "component:story",
    ]);
    expect(
      Array.from(container.querySelectorAll("[data-decorator]")).map((node) => node.getAttribute("data-decorator")),
    ).toEqual(["meta-first", "meta-second", "story-first", "story-second"]);
  });

  it("lets decorators render Story with updated args and context without mutating sibling context", () => {
    const snapshots: Array<{
      source: string;
      args: { label: string; tone: string };
      parameters: Record<string, unknown>;
      globals: Record<string, unknown>;
      context: StoryContext<{ label: string; tone: string }>;
    }> = [];
    const capture =
      (source: string): StoryDecorator<{ label: string; tone: string }> =>
      (Story, context) => {
        snapshots.push({
          source,
          args: context.args,
          parameters: context.parameters,
          globals: context.globals,
          context,
        });

        return source === "story"
          ? Story({
              args: { label: "decorated" },
              parameters: { viewport: "narrow" },
              globals: { theme: "contrast" },
            })
          : Story();
      };

    renderStory<{ label: string; tone: string }>(
      {
        component: ({ label }: { label: string; tone: string }) => createElement("span", null, label),
        args: { label: "meta", tone: "neutral" },
        parameters: { layout: "centered", viewport: "desktop" },
        globals: { locale: "en", theme: "light" },
        decorators: [capture("meta")],
      },
      {
        args: { label: "story" },
        parameters: { viewport: "mobile" },
        globals: { theme: "dark" },
        render: (args, context) => {
          snapshots.push({
            source: "render",
            args,
            parameters: context.parameters,
            globals: context.globals,
            context,
          });
          return createElement("span", null, `${args.label}:${args.tone}`);
        },
        decorators: [capture("story")],
      },
    );

    expect(snapshots).toEqual([
      {
        source: "meta",
        args: { label: "story", tone: "neutral" },
        parameters: {
          ...preview.parameters,
          layout: "centered",
          viewport: "mobile",
        },
        globals: { locale: "en", theme: "dark" },
        context: snapshots[0]?.context,
      },
      {
        source: "story",
        args: { label: "story", tone: "neutral" },
        parameters: {
          ...preview.parameters,
          layout: "centered",
          viewport: "mobile",
        },
        globals: { locale: "en", theme: "dark" },
        context: snapshots[0]?.context,
      },
      {
        source: "render",
        args: { label: "decorated", tone: "neutral" },
        parameters: {
          ...preview.parameters,
          layout: "centered",
          viewport: "narrow",
        },
        globals: { locale: "en", theme: "contrast" },
        context: snapshots[2]?.context,
      },
    ]);
    expect(snapshots[2]?.context).not.toBe(snapshots[0]?.context);
    expect(snapshots[0]?.context.args).toEqual({
      label: "story",
      tone: "neutral",
    });
  });

  it("deep merges nested parameters passed by decorators", () => {
    const snapshots: Array<Record<string, unknown>> = [];
    const updateParameters: StoryDecorator<{ label: string }> = (Story) =>
      Story({
        parameters: {
          docs: {
            canvas: {
              sourceState: "hidden",
            },
          },
        },
      });

    renderStory<{ label: string }>(
      {
        component: ({ label }: { label: string }) => createElement("span", null, label),
        args: { label: "meta" },
        parameters: {
          docs: {
            canvas: {
              layout: "padded",
              sourceState: "shown",
            },
            page: "meta-docs",
          },
        },
        decorators: [updateParameters],
      },
      {
        render: (args, context) => {
          snapshots.push(context.parameters);
          return createElement("span", null, args.label);
        },
      },
    );

    expect(snapshots[0]).toMatchObject({
      docs: {
        canvas: {
          layout: "padded",
          sourceState: "hidden",
        },
        page: "meta-docs",
      },
    });
  });

  it("rejects non-options values passed as the third argument", () => {
    expect(() =>
      renderStoryFromUntypedCallBoundary(
        {
          component: ({ label }: { label: string }) => createElement("span", null, label),
          args: { label: "base" },
        },
        {
          args: { label: "story" },
        },
        true,
      ),
    ).toThrowError("renderStory third argument must be Testing Library RenderOptions.");
  });

  it("passes valid Testing Library options through to render", () => {
    const wrapperText = "render wrapper";
    const { baseElement } = renderStory(
      {
        component: ({ label }: { label: string }) => createElement("span", null, label),
        args: { label: "base" },
      },
      {
        args: { label: "story" },
      },
      {
        baseElement: document.createElement("section"),
        wrapper: ({ children }) => createElement("div", { "aria-label": wrapperText }, children),
      },
    );

    expect(baseElement.tagName).toBe("SECTION");
    expect(baseElement.querySelector(`[aria-label="${wrapperText}"]`)).not.toBeNull();
    expect(baseElement).toHaveTextContent("story");
  });

  it("owns the Storybook helper export and import smoke coverage in this suite", () => {
    const meta = {
      component: ({ label }: { label: string }) => createElement("span", null, label),
      args: { label: "meta" },
    } satisfies StoryMeta<{ label: string }>;
    const story = {
      args: { label: "story" },
    } satisfies StoryLike<{ label: string }>;

    const { baseElement } = renderStory(meta, story);

    expect(baseElement).toHaveTextContent("story");
  });
});
