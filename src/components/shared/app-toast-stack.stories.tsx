import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { expect, fn, within } from "storybook/test";
import { UpdaterPendingSlot } from "@/components/app-shell/updater-pending-view";
import { READER_CHROME_HEIGHT_PX } from "@/constants/ui-layout";
import { useUpdaterPendingStore } from "@/hooks/updater/updater-pending-store";
import { type BrowserRailToastBounds, resolveBrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import type { ToastData } from "@/lib/ui/toast.types";
import { orderToastRailNodes } from "@/lib/ui/toast-stack";
import { AppToastBottomStack } from "./app-toast-bottom-stack";
import { APP_TOAST_PLACEMENTS } from "./app-toast-placement";
import { AppToastProtectedGroup } from "./app-toast-protected-group";
import { AppToastRailLayout } from "./app-toast-rail-layout";
import { AppToastStack } from "./app-toast-stack";
import { AppToastView } from "./app-toast-view";

const meta = {
  title: "Shared/Feedback/AppToastStack",
  component: AppToastStack,
  args: { toasts: [], onClose: fn() },
  decorators: [
    (Story) => (
      <div lang="ja">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AppToastStack>;

export default meta;
type Story = StoryObj<typeof meta>;

const comparisonToasts: readonly ToastData[] = [
  { message: "同期が完了しました" },
  { message: "保存しました" },
  { message: "リンクをコピーしました" },
];

const comparisonRecoveryToast: ToastData = {
  message: "同期に失敗しました。アカウント設定を確認してください",
  severity: "error",
  persistent: true,
  variant: "sync-recovery",
  actions: [{ label: "アカウント設定", onClick: fn() }],
};

const comparisonLongToasts: readonly ToastData[] = [
  {
    message:
      "実行中の処理が終わったら、アップデートを適用して再起動します https://example.com/averylongunbrokenpaththatmustremainreadable",
    actions: [{ label: "キャンセル", onClick: fn() }],
  },
  {
    message: "「とても長い名前のテクノロジーニュースまとめフィード」を更新できませんでした",
    severity: "warning",
    actions: [{ label: "詳細を見る", onClick: fn() }],
  },
];

const comparisonInteractiveToasts: readonly ToastData[] = [
  {
    message: "すべての記事を既読にしました",
    actions: [
      { label: "元に戻す", onClick: fn() },
      { label: "閉じる", onClick: fn() },
    ],
  },
  {
    message: "フィードを追加しました",
    actions: [{ label: "開く", onClick: fn() }],
  },
  { message: "リンクをコピーしました" },
];

function ComparisonPanel({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-md border border-border bg-background p-4">
      <h2 className="text-sm font-medium">{title}</h2>
      <p className="mt-1 mb-4 text-xs text-foreground-soft">{caption}</p>
      <div className="flex min-h-48 items-end justify-center">{children}</div>
    </section>
  );
}

function CurrentLatestToast({ toasts }: { toasts: readonly ToastData[] }) {
  const latest = toasts[0];
  if (!latest) return null;
  return <AppToastView toastMessage={latest} onClose={fn()} position="static" />;
}

function StackedComparisonToasts({ toasts, testId }: { toasts: readonly ToastData[]; testId?: string }) {
  return <AppToastStack toasts={toasts} onClose={fn()} testId={testId} className="w-full max-w-[22rem]" />;
}

export const ToastStackComparison: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div className="grid gap-6 lg:grid-cols-2">
        <ComparisonPanel title="通常通知の連続到着 · 現行" caption="現行は最新の1件だけを表示する">
          <CurrentLatestToast toasts={comparisonToasts} />
        </ComparisonPanel>
        <ComparisonPanel title="通常通知の連続到着 · スタック案" caption="最新を手前に、最大3枚を重ねて表示する">
          <StackedComparisonToasts toasts={comparisonToasts} testId="stack-comparison-toast" />
        </ComparisonPanel>
        <ComparisonPanel title="操作が必要な通知との同時表示 · 現行" caption="現行は復旧通知を表示する">
          <AppToastView toastMessage={comparisonRecoveryToast} onClose={fn()} position="static" />
        </ComparisonPanel>
        <ComparisonPanel
          title="操作が必要な通知との同時表示 · スタック案"
          caption="復旧通知を隠さず、通常通知を別スタックで表示する"
        >
          <div className="flex w-full flex-col items-end gap-2">
            <AppToastView toastMessage={comparisonRecoveryToast} onClose={fn()} position="static" />
            <StackedComparisonToasts toasts={comparisonToasts} testId="stack-recovery-toast" />
          </div>
        </ComparisonPanel>
        <ComparisonPanel title="長文・狭い表示領域 · 現行" caption="幅288pxの領域で最新1件を表示する">
          <div className="w-[min(100%,288px)] [&>div]:max-w-full">
            <CurrentLatestToast toasts={comparisonLongToasts} />
          </div>
        </ComparisonPanel>
        <ComparisonPanel title="長文・狭い表示領域 · スタック案" caption="同じ長文データを重ね、展開すると全件を読める">
          <div className="w-[min(100%,288px)] [&>div]:max-w-full">
            <StackedComparisonToasts toasts={comparisonLongToasts} testId="stack-narrow-toast" />
          </div>
        </ComparisonPanel>
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const recoverySection = canvas.getByRole("region", { name: "操作が必要な通知との同時表示 · スタック案" });
    await expect(
      within(recoverySection).getByText("同期に失敗しました。アカウント設定を確認してください"),
    ).toBeVisible();
    await expect(within(recoverySection).getByTestId("stack-recovery-toast")).toHaveTextContent("同期が完了しました");

    const narrowSection = canvas.getByRole("region", { name: "長文・狭い表示領域 · スタック案" });
    const stack = within(narrowSection).getByTestId("app-toast-stack");
    const sectionBounds = narrowSection.getBoundingClientRect();
    const stackBounds = stack.getBoundingClientRect();
    await expect(stackBounds.width).toBeLessThanOrEqual(288);
    await expect(stackBounds.right).toBeLessThanOrEqual(sectionBounds.right);
    const front = within(narrowSection).getByTestId("stack-narrow-toast");
    within(front)
      .getByRole("button", { name: /close|閉じる/i })
      .focus();
    await expect(stack).toHaveAttribute("data-expanded", "true");
    const olderAction = within(narrowSection).getByRole("button", { name: "詳細を見る" });
    await expect(olderAction).toBeVisible();
    await expect(olderAction.getBoundingClientRect().right).toBeLessThanOrEqual(sectionBounds.right);
  },
};

export const ToastStackKeyboard: Story = {
  args: {},
  render: () => (
    <div lang="ja" className="flex min-h-96 items-end justify-center bg-background p-6 text-foreground">
      <AppToastStack
        toasts={comparisonInteractiveToasts}
        onClose={fn()}
        testId="stack-keyboard-toast"
        className="w-full max-w-[22rem]"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const stack = canvas.getByTestId("app-toast-stack");
    await expect(stack).toHaveAttribute("data-expanded", "false");
    const front = canvas.getByTestId("stack-keyboard-toast");
    const frontButton = within(front).getByRole("button", { name: "元に戻す" });
    frontButton.focus();
    await expect(stack).toHaveAttribute("data-expanded", "true");
    await expect(canvas.getByText("リンクをコピーしました")).toBeVisible();
    await expect(within(stack).getByRole("button", { name: "開く" })).toBeVisible();
  },
};

function ToastStackPointerFixture() {
  const [log, setLog] = useState("none");
  const [closed, setClosed] = useState(0);
  const [toasts, setToasts] = useState<ToastData[]>([
    { message: "Latest action", actions: [{ label: "Act latest", onClick: () => setLog("latest") }] },
    { message: "Older action", actions: [{ label: "Act older", onClick: () => setLog("older") }] },
    { message: "Oldest action", actions: [{ label: "Act oldest", onClick: () => setLog("oldest") }] },
  ]);
  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="pointer-log" className="text-xs">
        {log}|closed:{closed}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastStack
          toasts={toasts}
          onClose={(toast) => {
            setClosed((count) => count + 1);
            setToasts((current) => current.filter((candidate) => candidate !== toast));
          }}
          testId="pointer-stack-toast"
        />
      </div>
    </div>
  );
}

export const ToastStackInteraction: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackPointerFixture />,
};

const railGlyphs = ["×", "‹", "›", "↻"] as const;
const railTrailingGlyphs = ["↗", "⧉"] as const;

function ToastStackRailFixture({ withProtected = false }: { withProtected?: boolean }) {
  const leadingRef = useRef<HTMLDivElement>(null);
  const trailingRef = useRef<HTMLDivElement>(null);
  const [railBounds, setRailBounds] = useState<BrowserRailToastBounds | null>(null);
  const [log, setLog] = useState("none");
  const [ordinaryToasts, setOrdinaryToasts] = useState<ToastData[]>([
    { message: "Rail latest", actions: [{ label: "Act rail latest", onClick: () => setLog("rail latest") }] },
    { message: "Rail older", actions: [{ label: "Act rail older", onClick: () => setLog("rail older") }] },
    { message: "Rail oldest", actions: [{ label: "Act rail oldest", onClick: () => setLog("rail oldest") }] },
  ]);
  const [protectedToasts] = useState<ToastData[]>(() =>
    withProtected
      ? [1, 2, 3].map((index) => ({
          message: `Protected ${index}`,
          persistent: true,
          actions: [{ label: `Protected ${index} action`, onClick: () => setLog(`protected ${index}`) }],
        }))
      : [],
  );

  useLayoutEffect(() => {
    const publish = () => {
      const leading = leadingRef.current;
      const trailing = trailingRef.current;
      if (!leading || !trailing) return;
      setRailBounds(
        resolveBrowserRailToastBounds(
          leading.getBoundingClientRect(),
          trailing.getBoundingClientRect(),
          document.documentElement.clientWidth,
        ),
      );
    };
    publish();
    window.addEventListener("resize", publish);
    return () => window.removeEventListener("resize", publish);
  }, []);

  return (
    <div
      lang="ja"
      className="relative h-screen w-full overflow-hidden bg-background text-foreground"
      style={{ transform: "translateZ(0)" }}
    >
      <div
        data-testid="story-rail"
        className="absolute inset-x-0 top-0 border-b border-border bg-card"
        style={{ height: READER_CHROME_HEIGHT_PX }}
      >
        <div ref={leadingRef} className="absolute left-3 top-0.5 flex h-11 gap-0">
          {railGlyphs.map((glyph) => (
            <span key={glyph} className="grid size-11 place-items-center rounded-md text-foreground-soft">
              {glyph}
            </span>
          ))}
        </div>
        <div ref={trailingRef} className="absolute right-3 top-0.5 flex h-11 gap-2">
          {railTrailingGlyphs.map((glyph) => (
            <span key={glyph} className="grid size-11 place-items-center rounded-md text-foreground-soft">
              {glyph}
            </span>
          ))}
        </div>
      </div>
      <div
        data-testid="story-webview"
        className="absolute inset-x-0 bottom-0 top-12 grid place-items-center bg-surface-1 text-xs text-foreground-soft"
        style={{ marginBottom: "var(--browser-toast-inset, 0px)" }}
      >
        WebView
      </div>
      <div data-testid="rail-log" className="absolute bottom-3 left-3 z-[1] text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastRailLayout grouped railBounds={railBounds}>
          <AppToastStack
            toasts={ordinaryToasts}
            onClose={(toast) => setOrdinaryToasts((current) => current.filter((candidate) => candidate !== toast))}
            placement={APP_TOAST_PLACEMENTS.browserRail}
            expandOnHover={false}
            testId="stack-docked-toast"
          />
          {protectedToasts.map((toast, index) => (
            <div key={toast.message} className="pointer-events-auto">
              <AppToastView
                toastMessage={toast}
                onClose={fn()}
                position="static"
                placement={APP_TOAST_PLACEMENTS.browserRail}
                testId={`protected-dock-toast-${index + 1}`}
              />
            </div>
          ))}
        </AppToastRailLayout>
      </div>
    </div>
  );
}

export const ToastStackDockedRail: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackRailFixture />,
};

export const ToastStackDockedRailShort: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackRailFixture withProtected />,
};

function ToastStackRailRecoveryShortFixture() {
  const leadingRef = useRef<HTMLDivElement>(null);
  const trailingRef = useRef<HTMLDivElement>(null);
  const [railBounds, setRailBounds] = useState<BrowserRailToastBounds | null>(null);
  const [log, setLog] = useState("none");
  const primary = (
    <div key="primary" className="pointer-events-auto">
      <AppToastView
        toastMessage={{
          message: "Recover rail account",
          persistent: true,
          variant: "sync-recovery",
          actions: [{ label: "Retry recovery", onClick: () => setLog("recovery") }],
        }}
        onClose={fn()}
        position="static"
        placement={APP_TOAST_PLACEMENTS.browserRail}
        testId="primary-recovery-toast"
      />
    </div>
  );
  const protectedCards = (
    <div key="protected" className="contents">
      {[1, 2, 3, 4].map((number) => (
        <div key={number} className="pointer-events-auto">
          <AppToastView
            toastMessage={{
              message: `Protected rail ${number}`,
              persistent: true,
              actions: [{ label: `Protected rail ${number} action`, onClick: () => setLog(`protected ${number}`) }],
            }}
            onClose={fn()}
            position="static"
            placement={APP_TOAST_PLACEMENTS.browserRail}
            testId={`protected-rail-${number}`}
          />
        </div>
      ))}
    </div>
  );

  useLayoutEffect(() => {
    const publish = () => {
      const leading = leadingRef.current;
      const trailing = trailingRef.current;
      if (!leading || !trailing) return;
      setRailBounds(
        resolveBrowserRailToastBounds(
          leading.getBoundingClientRect(),
          trailing.getBoundingClientRect(),
          document.documentElement.clientWidth,
        ),
      );
    };
    publish();
    window.addEventListener("resize", publish);
    return () => window.removeEventListener("resize", publish);
  }, []);

  return (
    <div
      lang="ja"
      className="relative h-screen w-full overflow-hidden bg-background text-foreground"
      style={{ transform: "translateZ(0)" }}
    >
      <div
        data-testid="story-rail"
        className="absolute inset-x-0 top-0 border-b border-border bg-card"
        style={{ height: READER_CHROME_HEIGHT_PX }}
      >
        <div ref={leadingRef} className="absolute left-3 top-0.5 flex h-11 gap-0">
          {railGlyphs.map((glyph) => (
            <span key={glyph} className="grid size-11 place-items-center rounded-md text-foreground-soft">
              {glyph}
            </span>
          ))}
        </div>
        <div ref={trailingRef} className="absolute right-3 top-0.5 flex h-11 gap-2">
          {railTrailingGlyphs.map((glyph) => (
            <span key={glyph} className="grid size-11 place-items-center rounded-md text-foreground-soft">
              {glyph}
            </span>
          ))}
        </div>
      </div>
      <div
        data-testid="story-webview"
        className="absolute inset-x-0 bottom-0 top-12 grid place-items-center bg-surface-1 text-xs text-foreground-soft"
        style={{ marginBottom: "var(--browser-toast-inset, 0px)" }}
      >
        WebView
      </div>
      <div data-testid="rail-log" className="absolute bottom-3 left-3 z-[1] text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastRailLayout grouped railBounds={railBounds}>
          {orderToastRailNodes(true, {
            primary,
            protectedCards,
            secondaryStack: null,
            followups: [],
          })}
        </AppToastRailLayout>
      </div>
    </div>
  );
}

export const ToastStackDockedRailRecoveryShort: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackRailRecoveryShortFixture />,
};

function ToastStackProtectedViewportFixture() {
  const [log, setLog] = useState("none");
  const [closed, setClosed] = useState(0);
  const protectedToasts = Array.from({ length: 6 }, (_, index) => {
    const number = index + 1;
    return {
      message: `Protected ${number}`,
      persistent: true,
      actions: [{ label: `Protected ${number} action`, onClick: () => setLog(`protected ${number}`) }],
    };
  });
  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="protected-log" className="text-xs">
        {log}|closed:{closed}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastProtectedGroup bounded>
          {protectedToasts.map((toast, index) => (
            <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full">
              <AppToastView
                toastMessage={toast}
                onClose={() => setClosed((count) => count + 1)}
                position="static"
                testId={`protected-viewport-${index + 1}`}
              />
            </div>
          ))}
        </AppToastProtectedGroup>
      </div>
    </div>
  );
}

export const ToastStackProtectedViewport: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackProtectedViewportFixture />,
};

function ToastStackNonRailViewportFixture() {
  const [log, setLog] = useState("none");
  const [closed, setClosed] = useState(0);
  const [protectedToasts, setProtectedToasts] = useState<ToastData[]>(() =>
    Array.from({ length: 6 }, (_, index) => {
      const number = index + 1;
      return {
        message: `Protected ${number}`,
        persistent: true,
        actions: [{ label: `Protected ${number} action`, onClick: () => setLog(`protected ${number}`) }],
      };
    }),
  );
  const [ordinaryToasts, setOrdinaryToasts] = useState<ToastData[]>([
    {
      message: "Ordinary latest",
      actions: [{ label: "Act ordinary latest", onClick: () => setLog("ordinary latest") }],
    },
    {
      message: "Ordinary older",
      actions: [{ label: "Act ordinary older", onClick: () => setLog("ordinary older") }],
    },
  ]);
  const followup: ToastData = {
    message: "Feed added followup",
    variant: "feed-added",
    actions: [{ label: "Act followup", onClick: () => setLog("followup") }],
  };
  const primary = (
    <AppToastStack
      key="primary"
      toasts={ordinaryToasts}
      onClose={(toast) => {
        setOrdinaryToasts((current) => current.filter((candidate) => candidate !== toast));
        setLog("ordinary closed");
      }}
      testId="app-toast"
    />
  );
  const protectedCards = (
    <AppToastProtectedGroup key="protected" bounded={false}>
      {protectedToasts.map((toast) => {
        const number = toast.message.replace("Protected ", "");
        return (
          <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full shrink-0">
            <AppToastView
              toastMessage={toast}
              onClose={() => {
                setProtectedToasts((current) => current.filter((candidate) => candidate !== toast));
                setClosed((count) => count + 1);
              }}
              position="static"
              testId={`protected-viewport-${number}`}
            />
          </div>
        );
      })}
    </AppToastProtectedGroup>
  );
  const followups = [
    <div key="followup" className="pointer-events-auto min-w-0 max-w-full shrink-0">
      <AppToastView
        toastMessage={followup}
        onClose={() => setLog("followup closed")}
        position="static"
        testId="feed-added-toast"
      />
    </div>,
  ];

  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="non-rail-log" className="text-xs">
        {log}|closed:{closed}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastBottomStack>
          <AppToastRailLayout grouped={false} railBounds={null}>
            {orderToastRailNodes(false, { primary, protectedCards, secondaryStack: null, followups })}
          </AppToastRailLayout>
        </AppToastBottomStack>
      </div>
    </div>
  );
}

export const ToastStackNonRailViewport: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackNonRailViewportFixture />,
};

function ToastStackExpandedScrollFixture() {
  const [log, setLog] = useState("none");
  const [toasts, setToasts] = useState<ToastData[]>(() =>
    Array.from({ length: 4 }, (_, index) => {
      const number = index + 1;
      return {
        message: `Expanded card ${number}: This intentionally long notification message keeps the expanded stack taller than a short viewport so its own vertical scrolling is exercised.`,
        actions: [{ label: `Act expanded ${number}`, onClick: () => setLog(`action ${number}`) }],
      };
    }),
  );
  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="expanded-log" className="text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastStack
          toasts={toasts}
          expanded
          onExpandedChange={fn()}
          onClose={(toast) => {
            setToasts((current) => current.filter((candidate) => candidate !== toast));
            setLog(`closed:${toast.message.split(":")[0]}`);
          }}
          placement={APP_TOAST_PLACEMENTS.bottomRight}
          expandOnHover={false}
          testId="expanded-toast"
        />
      </div>
    </div>
  );
}

export const ToastStackExpandedScroll: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackExpandedScrollFixture />,
};

function ToastStackBrowserUpdateViewportFixture() {
  const [log, setLog] = useState("none");
  const [closed, setClosed] = useState(0);
  const [protectedToasts, setProtectedToasts] = useState<ToastData[]>(() =>
    Array.from({ length: 5 }, (_, index) => {
      const number = index + 1;
      return {
        message: `Protected browser ${number}`,
        persistent: true,
        actions: [
          { label: `Protected browser ${number} action`, onClick: () => setLog(`protected browser ${number}`) },
        ],
      };
    }),
  );
  const primary = (
    <div key="primary" className="pointer-events-auto min-w-0 max-w-full shrink-0">
      <AppToastView
        toastMessage={{
          message: "Update ready in browser",
          variant: "update",
          persistent: true,
          actions: [{ label: "Restart update", onClick: () => setLog("restart") }],
        }}
        onClose={() => setLog("update closed")}
        position="static"
        testId="browser-update-toast"
      />
    </div>
  );
  const protectedCards = (
    <AppToastProtectedGroup key="protected" bounded={false}>
      {protectedToasts.map((toast) => {
        const number = toast.message.replace("Protected browser ", "");
        return (
          <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full shrink-0">
            <AppToastView
              toastMessage={toast}
              onClose={() => {
                setProtectedToasts((current) => current.filter((candidate) => candidate !== toast));
                setClosed((count) => count + 1);
              }}
              position="static"
              testId={`protected-browser-${number}`}
            />
          </div>
        );
      })}
    </AppToastProtectedGroup>
  );

  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="browser-update-log" className="text-xs">
        {log}|closed:{closed}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastBottomStack>
          <AppToastRailLayout grouped={false} railBounds={null}>
            {orderToastRailNodes(false, { primary, protectedCards, secondaryStack: null, followups: [] })}
          </AppToastRailLayout>
        </AppToastBottomStack>
      </div>
    </div>
  );
}

export const ToastStackBrowserUpdateViewport: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackBrowserUpdateViewportFixture />,
};

function ToastStackBrowserUpdateOperationFixture() {
  const [log, setLog] = useState("none");
  const [ordinaryToasts, setOrdinaryToasts] = useState<ToastData[]>([
    {
      message: "Ordinary rail latest",
      actions: [{ label: "Act ordinary rail latest", onClick: () => setLog("ordinary latest") }],
    },
    {
      message: "Ordinary rail older",
      actions: [{ label: "Act ordinary rail older", onClick: () => setLog("ordinary older") }],
    },
  ]);
  useLayoutEffect(() => {
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    return () => {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    };
  }, []);
  const protectedToasts: ToastData[] = [
    {
      message: "Recover browser rail",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry rail recovery", onClick: () => setLog("recovery") }],
    },
    ...Array.from({ length: 3 }, (_, index) => {
      const number = index + 1;
      return {
        message: `Protected rail ${number}`,
        persistent: true,
        actions: [{ label: `Protected rail ${number} action`, onClick: () => setLog(`protected rail ${number}`) }],
      };
    }),
  ];
  const followup: ToastData = {
    message: "Feed added in browser",
    variant: "feed-added",
    actions: [{ label: "Open added feed", onClick: () => setLog("feed added") }],
  };
  const primary = (
    <div key="primary" className="pointer-events-auto min-w-0 max-w-full shrink-0">
      <AppToastView
        toastMessage={{
          message: "Update ready in browser",
          variant: "update",
          persistent: true,
          actions: [{ label: "Restart update", onClick: () => setLog("restart") }],
        }}
        onClose={fn()}
        position="static"
        testId="browser-update-operation-toast"
      />
    </div>
  );
  const protectedCards = (
    <AppToastProtectedGroup key="protected" bounded={false}>
      {protectedToasts.map((toast, index) => (
        <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full shrink-0">
          <AppToastView
            toastMessage={toast}
            onClose={fn()}
            position="static"
            testId={`protected-browser-rail-${index + 1}`}
          />
        </div>
      ))}
    </AppToastProtectedGroup>
  );
  const followups = [
    <div key="followup" className="pointer-events-auto min-w-0 max-w-full shrink-0">
      <AppToastView toastMessage={followup} onClose={fn()} position="static" testId="feed-added-toast" />
    </div>,
  ];
  const secondaryStack = (
    <AppToastStack
      key="secondary-stack"
      toasts={ordinaryToasts}
      onClose={(toast) => {
        setOrdinaryToasts((current) => current.filter((candidate) => candidate !== toast));
        setLog("ordinary closed");
      }}
      placement={APP_TOAST_PLACEMENTS.bottomRight}
      expandOnHover={false}
      className="min-w-0 max-w-full"
    />
  );

  return (
    <div
      lang="ja"
      className="relative h-screen w-full overflow-hidden bg-background text-foreground"
      style={{ transform: "translateZ(0)" }}
    >
      <div data-testid="browser-update-operation-log" className="absolute left-3 top-3 z-[1] text-xs">
        {log}
      </div>
      <div
        data-testid="browser-update-operation-webview"
        className="absolute inset-0 grid place-items-center bg-surface-1 text-xs text-foreground-soft"
        style={{ marginBottom: "var(--browser-toast-inset, 0px)" }}
      >
        WebView
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastRailLayout grouped railBounds={null}>
          {orderToastRailNodes(true, { primary, protectedCards, secondaryStack, followups })}
          <UpdaterPendingSlot standalone={false} afterToasts />
        </AppToastRailLayout>
      </div>
    </div>
  );
}

export const ToastStackBrowserUpdateOperation: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackBrowserUpdateOperationFixture />,
};

function ToastStackBrowserRailUngroupedFixture() {
  const [log, setLog] = useState("none");
  useLayoutEffect(() => {
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    return () => {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    };
  }, []);

  return (
    <div
      lang="ja"
      className="relative h-screen w-full overflow-hidden bg-background text-foreground"
      style={{ transform: "translateZ(0)" }}
    >
      <div data-testid="ungrouped-rail-log" className="absolute left-3 top-3 z-[1] text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastBottomStack bounded={false}>
          <AppToastRailLayout grouped={false} railBounds={null}>
            <div className="pointer-events-auto shrink-0">
              <AppToastView
                toastMessage={{
                  message: "Link copied",
                  actions: [{ label: "Act ungrouped rail", onClick: () => setLog("rail action") }],
                }}
                onClose={() => setLog("rail closed")}
                position="fixed"
                placement={APP_TOAST_PLACEMENTS.browserRail}
                testId="ungrouped-rail-toast"
              />
            </div>
            <UpdaterPendingSlot standalone afterToasts />
          </AppToastRailLayout>
        </AppToastBottomStack>
      </div>
    </div>
  );
}

export const ToastStackBrowserRailUngrouped: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackBrowserRailUngroupedFixture />,
};

function ToastStackTopAnchoredViewportFixture() {
  const [log, setLog] = useState("none");
  const [closed, setClosed] = useState(0);
  const [ordinaryToasts, setOrdinaryToasts] = useState<ToastData[]>([
    {
      message: "Top latest",
      actions: [{ label: "Act top latest", onClick: () => setLog("top latest") }],
    },
    {
      message: "Top older",
      actions: [{ label: "Act top older", onClick: () => setLog("top older") }],
    },
    {
      message: "Top oldest",
      actions: [{ label: "Act top oldest", onClick: () => setLog("top oldest") }],
    },
  ]);
  const [protectedToasts, setProtectedToasts] = useState<ToastData[]>(() =>
    Array.from({ length: 5 }, (_, index) => {
      const number = index + 1;
      return {
        message: `Protected top ${number}`,
        persistent: true,
        actions: [{ label: `Protected top ${number} action`, onClick: () => setLog(`protected top ${number}`) }],
      };
    }),
  );
  const followup: ToastData = {
    message: "Top followup",
    variant: "feed-added",
    actions: [{ label: "Act top followup", onClick: () => setLog("top followup") }],
  };
  const primary = (
    <AppToastStack
      key="primary"
      toasts={ordinaryToasts}
      onClose={(toast) => {
        setOrdinaryToasts((current) => current.filter((candidate) => candidate !== toast));
        setLog("ordinary closed");
      }}
      expandOnHover={false}
      testId="app-toast"
    />
  );
  const protectedCards = (
    <AppToastProtectedGroup key="protected" bounded={false}>
      {protectedToasts.map((toast) => {
        const number = toast.message.replace("Protected top ", "");
        return (
          <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full shrink-0">
            <AppToastView
              toastMessage={toast}
              onClose={() => {
                setProtectedToasts((current) => current.filter((candidate) => candidate !== toast));
                setClosed((count) => count + 1);
              }}
              position="static"
              testId={`protected-top-${number}`}
            />
          </div>
        );
      })}
    </AppToastProtectedGroup>
  );
  const followups = [
    <div key="followup" className="pointer-events-auto min-w-0 max-w-full shrink-0">
      <AppToastView
        toastMessage={followup}
        onClose={() => setLog("followup closed")}
        position="static"
        testId="top-followup-toast"
      />
    </div>,
  ];
  useLayoutEffect(() => {
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    return () => {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    };
  }, []);

  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="top-anchor-log" className="text-xs">
        {log}|closed:{closed}
      </div>
      <div className="pointer-events-none fixed right-4 top-20 z-[100] flex flex-col items-end gap-2 sm:top-4">
        <AppToastBottomStack topAnchored>
          <AppToastRailLayout grouped={false} railBounds={null}>
            {orderToastRailNodes(false, { primary, protectedCards, secondaryStack: null, followups }, true)}
            <UpdaterPendingSlot standalone={false} afterToasts />
          </AppToastRailLayout>
        </AppToastBottomStack>
      </div>
    </div>
  );
}

export const ToastStackTopAnchoredViewport: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackTopAnchoredViewportFixture />,
};

function ToastStackBottomPendingViewportFixture() {
  const [log, setLog] = useState("none");
  const [protectedToasts] = useState<ToastData[]>(() =>
    Array.from({ length: 3 }, (_, index) => {
      const number = index + 1;
      return {
        message: `Protected bottom ${number}`,
        persistent: true,
        actions: [{ label: `Protected bottom ${number} action`, onClick: () => setLog(`protected bottom ${number}`) }],
      };
    }),
  );
  useLayoutEffect(() => {
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    return () => {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    };
  }, []);
  const primary = (
    <div key="primary" className="pointer-events-auto min-w-0 max-w-full shrink-0">
      <AppToastView
        toastMessage={{
          message: "Bottom latest",
          actions: [{ label: "Act bottom latest", onClick: () => setLog("bottom latest") }],
        }}
        onClose={() => setLog("bottom closed")}
        position="static"
        testId="bottom-pending-toast"
      />
    </div>
  );
  const protectedCards = (
    <AppToastProtectedGroup key="protected" bounded={false}>
      {protectedToasts.map((toast, index) => (
        <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full shrink-0">
          <AppToastView
            toastMessage={toast}
            onClose={fn()}
            position="static"
            testId={`protected-bottom-${index + 1}`}
          />
        </div>
      ))}
    </AppToastProtectedGroup>
  );

  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="bottom-pending-log" className="text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastBottomStack>
          <AppToastRailLayout grouped={false} railBounds={null}>
            <UpdaterPendingSlot standalone={false} afterToasts={false} />
            {orderToastRailNodes(false, { primary, protectedCards, secondaryStack: null, followups: [] })}
          </AppToastRailLayout>
        </AppToastBottomStack>
      </div>
    </div>
  );
}

export const ToastStackBottomPendingViewport: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackBottomPendingViewportFixture />,
};

function ToastStackBottomCollapsedCueFixture() {
  const [log, setLog] = useState("none");
  const [toasts, setToasts] = useState<ToastData[]>([
    {
      message: "Cue latest",
      actions: [{ label: "Act cue latest", onClick: () => setLog("cue latest") }],
    },
    {
      message: "Cue older",
      actions: [{ label: "Act cue older", onClick: () => setLog("cue older") }],
    },
    {
      message: "Cue oldest",
      actions: [{ label: "Act cue oldest", onClick: () => setLog("cue oldest") }],
    },
  ]);
  return (
    <div lang="ja" className="min-h-screen bg-background p-6 text-foreground">
      <div data-testid="bottom-cue-log" className="text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastBottomStack>
          <AppToastRailLayout grouped={false} railBounds={null}>
            <AppToastStack
              toasts={toasts}
              onClose={(toast) => {
                setToasts((current) => current.filter((candidate) => candidate !== toast));
                setLog("closed");
              }}
              expandOnHover={false}
              testId="app-toast"
            />
          </AppToastRailLayout>
        </AppToastBottomStack>
      </div>
    </div>
  );
}

export const ToastStackBottomCollapsedCue: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackBottomCollapsedCueFixture />,
};

function ToastStackDockedRailLongFixture() {
  const leadingRef = useRef<HTMLDivElement>(null);
  const trailingRef = useRef<HTMLDivElement>(null);
  const [railBounds, setRailBounds] = useState<BrowserRailToastBounds | null>(null);
  const [log, setLog] = useState("none");
  const [ordinaryToasts, setOrdinaryToasts] = useState<ToastData[]>([
    {
      message:
        "Long ordinary latest: This intentionally long notification message wraps across several lines in the narrow docked rail so the expanded stack would overflow its own scroll container if it kept one.",
      actions: [{ label: "Act long ordinary latest", onClick: () => setLog("long latest") }],
    },
    {
      message:
        "Long ordinary second: Another intentionally long notification message keeps the expanded stack taller than the docked rail viewport.",
      actions: [{ label: "Act long ordinary second", onClick: () => setLog("long second") }],
    },
    {
      message:
        "Long ordinary third: A third long notification message ensures the stack itself exceeds the available height when expanded.",
      actions: [{ label: "Act long ordinary third", onClick: () => setLog("long third") }],
    },
  ]);
  const [protectedToasts] = useState<ToastData[]>(() =>
    [1, 2, 3].map((index) => ({
      message: `Protected long ${index}`,
      persistent: true,
      actions: [{ label: `Protected long ${index} action`, onClick: () => setLog(`protected long ${index}`) }],
    })),
  );

  useLayoutEffect(() => {
    const publish = () => {
      const leading = leadingRef.current;
      const trailing = trailingRef.current;
      if (!leading || !trailing) return;
      setRailBounds(
        resolveBrowserRailToastBounds(
          leading.getBoundingClientRect(),
          trailing.getBoundingClientRect(),
          document.documentElement.clientWidth,
        ),
      );
    };
    publish();
    window.addEventListener("resize", publish);
    return () => window.removeEventListener("resize", publish);
  }, []);

  return (
    <div
      lang="ja"
      className="relative h-screen w-full overflow-hidden bg-background text-foreground"
      style={{ transform: "translateZ(0)" }}
    >
      <div
        data-testid="story-rail"
        className="absolute inset-x-0 top-0 border-b border-border bg-card"
        style={{ height: READER_CHROME_HEIGHT_PX }}
      >
        <div ref={leadingRef} className="absolute left-3 top-0.5 flex h-11 gap-0">
          {railGlyphs.map((glyph) => (
            <span key={glyph} className="grid size-11 place-items-center rounded-md text-foreground-soft">
              {glyph}
            </span>
          ))}
        </div>
        <div ref={trailingRef} className="absolute right-3 top-0.5 flex h-11 gap-2">
          {railTrailingGlyphs.map((glyph) => (
            <span key={glyph} className="grid size-11 place-items-center rounded-md text-foreground-soft">
              {glyph}
            </span>
          ))}
        </div>
      </div>
      <div
        data-testid="story-webview"
        className="absolute inset-x-0 bottom-0 top-12 grid place-items-center bg-surface-1 text-xs text-foreground-soft"
        style={{ marginBottom: "var(--browser-toast-inset, 0px)" }}
      >
        WebView
      </div>
      <div data-testid="rail-long-log" className="absolute bottom-3 left-3 z-[1] text-xs">
        {log}
      </div>
      <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
        <AppToastRailLayout grouped railBounds={railBounds}>
          <AppToastStack
            toasts={ordinaryToasts}
            onClose={(toast) => setOrdinaryToasts((current) => current.filter((candidate) => candidate !== toast))}
            placement={APP_TOAST_PLACEMENTS.browserRail}
            expandOnHover={false}
            testId="stack-docked-toast"
          />
          {protectedToasts.map((toast, index) => (
            <div key={toast.message} className="pointer-events-auto min-w-0 max-w-full shrink-0">
              <AppToastView
                toastMessage={toast}
                onClose={fn()}
                position="static"
                placement={APP_TOAST_PLACEMENTS.browserRail}
                testId={`protected-long-${index + 1}`}
              />
            </div>
          ))}
        </AppToastRailLayout>
      </div>
    </div>
  );
}

export const ToastStackDockedRailLong: Story = {
  args: {},
  parameters: { layout: "fullscreen" },
  render: () => <ToastStackDockedRailLongFixture />,
};
