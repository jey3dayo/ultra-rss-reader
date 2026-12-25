import { useCallback, useLayoutEffect, useRef } from "react";
import type { ArticleDto } from "@/api/tauri-commands";
import { isArticleBodyImagePreviewLinkActivation } from "../../lib/article-body-image-preview";
import type { useReaderLinkRouting } from "../use-reader-link-routing";

type OpenReaderLink = ReturnType<typeof useReaderLinkRouting>["openReaderLink"];

export function useArticleBodyLinks(articleUrl: ArticleDto["url"], openReaderLink: OpenReaderLink) {
  const contentContainerRef = useRef<HTMLDivElement | null>(null);
  const contentContainerClickListenerRef = useRef<((event: globalThis.MouseEvent) => void) | null>(null);
  const contentContainerEventHandlerRef = useRef<(event: globalThis.MouseEvent) => void>(
    (event: globalThis.MouseEvent) => {
      contentContainerClickListenerRef.current?.(event);
    },
  );

  useLayoutEffect(() => {
    contentContainerClickListenerRef.current = (event: globalThis.MouseEvent) => {
      const contentContainer = contentContainerRef.current;
      if (!contentContainer) {
        return;
      }

      if (event.type === "auxclick" && event.button !== 1) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || !contentContainer.contains(anchor)) {
        return;
      }

      if (isArticleBodyImagePreviewLinkActivation(event, anchor, target)) {
        return;
      }

      event.preventDefault();
      openReaderLink(
        anchor.getAttribute("href") ?? "",
        { external: event.metaKey || event.ctrlKey || event.button === 1 },
        articleUrl,
      );
    };
  });

  const setContentContainerElement = useCallback((node: HTMLDivElement | null) => {
    const listener = contentContainerEventHandlerRef.current;

    const previousNode = contentContainerRef.current;
    if (previousNode) {
      previousNode.removeEventListener("click", listener, true);
      previousNode.removeEventListener("auxclick", listener, true);
    }

    contentContainerRef.current = node;
    if (node) {
      node.addEventListener("click", listener, true);
      node.addEventListener("auxclick", listener, true);
    }
  }, []);

  useLayoutEffect(() => {
    return () => {
      const contentContainer = contentContainerRef.current;
      if (!contentContainer) {
        return;
      }

      contentContainer.removeEventListener("click", contentContainerEventHandlerRef.current, true);
      contentContainer.removeEventListener("auxclick", contentContainerEventHandlerRef.current, true);
    };
  }, []);

  return setContentContainerElement;
}
