import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { APP_EVENTS } from "@/constants/events";
import { resolveMuteKeywordInvalidationQueryKeys, useMuteKeywordMcpChanges } from "./use-mute-keywords";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

setupBrowserTestDom();
afterEach(async () => {
  await act(async () => cleanup());
  vi.mocked(listen).mockClear();
});

function renderMcpChanges(client: QueryClient) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useMuteKeywordMcpChanges(), { wrapper });
}

async function listenerForEvent() {
  let listener: ((event: { id: number; event: string; payload: unknown }) => void) | undefined;
  await waitFor(() => {
    listener = vi
      .mocked(listen)
      .mock.calls.find(([name]) => name === APP_EVENTS.mcpMuteKeywordsChanged)?.[1] as typeof listener;
    expect(listener).toBeDefined();
  });
  if (!listener) throw new Error("mcpMuteKeywordsChanged listener was not registered");
  return listener;
}

function seedKeys(client: QueryClient) {
  for (const key of resolveMuteKeywordInvalidationQueryKeys()) client.setQueryData(key, []);
}

it("invalidates exactly the mute keyword query keys on an MCP create event", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  seedKeys(client);
  const view = renderMcpChanges(client);
  try {
    const listener = await listenerForEvent();
    act(() => {
      listener({ id: 1, event: APP_EVENTS.mcpMuteKeywordsChanged, payload: "a" });
    });
    await waitFor(() => {
      for (const key of resolveMuteKeywordInvalidationQueryKeys()) {
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      }
    });
  } finally {
    view.unmount();
    client.clear();
  }
});

it("ignores malformed MCP create event payloads", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  seedKeys(client);
  const view = renderMcpChanges(client);
  try {
    const listener = await listenerForEvent();
    for (const payload of [42, "", "   ", null, undefined, {}, ["a"]]) {
      act(() => {
        listener({ id: 1, event: APP_EVENTS.mcpMuteKeywordsChanged, payload });
      });
    }
    await act(async () => {
      await Promise.resolve();
    });
    for (const key of resolveMuteKeywordInvalidationQueryKeys()) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    }
  } finally {
    view.unmount();
    client.clear();
  }
});
