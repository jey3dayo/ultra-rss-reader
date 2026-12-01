import type { ArticleListRowSizeUpdate } from "./article-list-window";

export type ArticleListRowBatchHandler = {
  /** Runs before `sizes` takes the batch, so it can compare against the old sizes. */
  beforeApply: (updates: ArticleListRowSizeUpdate[]) => void;
  afterApply: () => void;
};

type ArticleListRowMeasurer = {
  sizes: Map<string, number>;
  register: (key: string, element: Element | null) => void;
  setBatchHandler: (handler: ArticleListRowBatchHandler | null) => void;
  connect: () => () => void;
};

export function createArticleListRowMeasurer(): ArticleListRowMeasurer {
  const sizes = new Map<string, number>();
  const elementsByKey = new Map<string, Element>();
  const keysByElement = new Map<Element, string>();
  let observer: ResizeObserver | null = null;
  let batchHandler: ArticleListRowBatchHandler | null = null;

  const handleEntries = (entries: ResizeObserverEntry[]) => {
    const updates: ArticleListRowSizeUpdate[] = [];
    for (const entry of entries) {
      const key = keysByElement.get(entry.target);
      const size = entry.contentRect.height;
      if (key !== undefined && entry.target.isConnected && size > 0 && sizes.get(key) !== size) {
        updates.push({ key, size });
      }
    }
    if (updates.length === 0) {
      return;
    }
    batchHandler?.beforeApply(updates);
    for (const update of updates) {
      sizes.set(update.key, update.size);
    }
    batchHandler?.afterApply();
  };

  const register = (key: string, element: Element | null) => {
    const previous = elementsByKey.get(key);
    if (previous) {
      observer?.unobserve(previous);
      keysByElement.delete(previous);
      elementsByKey.delete(key);
    }
    if (element) {
      elementsByKey.set(key, element);
      keysByElement.set(element, key);
      observer?.observe(element);
    }
  };

  const connect = () => {
    if (typeof ResizeObserver === "undefined") {
      return () => {};
    }
    const connected = new ResizeObserver(handleEntries);
    observer = connected;
    for (const element of elementsByKey.values()) {
      connected.observe(element);
    }
    return () => {
      connected.disconnect();
      if (observer === connected) {
        observer = null;
      }
    };
  };

  return {
    sizes,
    register,
    setBatchHandler: (handler) => {
      batchHandler = handler;
    },
    connect,
  };
}
