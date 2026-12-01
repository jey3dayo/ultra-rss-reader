import { type RefObject, useEffect, useState } from "react";

function readArticleId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) {
    return null;
  }
  return target.closest<HTMLElement>("[data-article-id]")?.dataset.articleId ?? null;
}

export function useArticleListFocusedRow(scrollElementRef: RefObject<HTMLElement | null> | undefined) {
  const [focusedArticleId, setFocusedArticleId] = useState<string | null>(null);

  useEffect(() => {
    const scrollElement = scrollElementRef?.current;
    if (!scrollElement) {
      return;
    }

    const handleFocusIn = (event: FocusEvent) => setFocusedArticleId(readArticleId(event.target));
    const handleFocusOut = (event: FocusEvent) => setFocusedArticleId(readArticleId(event.relatedTarget));

    scrollElement.addEventListener("focusin", handleFocusIn);
    scrollElement.addEventListener("focusout", handleFocusOut);
    return () => {
      scrollElement.removeEventListener("focusin", handleFocusIn);
      scrollElement.removeEventListener("focusout", handleFocusOut);
    };
  }, [scrollElementRef]);

  return focusedArticleId;
}
