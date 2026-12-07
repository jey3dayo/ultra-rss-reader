import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { getDefaultDocument } from "@/lib/dom/document";
import { isOutsideElement } from "@/lib/dom/dom-target";
import { focusRovingButton, getActiveRovingButtonIndex } from "@/lib/dom/roving-focus";
import type { ArticleTagPickerViewProps } from "../../article-tag-picker-view";

type UseArticleTagPickerPopoverParams = {
  isExpanded: boolean;
  availableTagIds: readonly string[];
  availableTagCount: number;
  onExpandedChange: ArticleTagPickerViewProps["onExpandedChange"];
  onNewTagNameChange: ArticleTagPickerViewProps["onNewTagNameChange"];
};

export function useArticleTagPickerPopover({
  isExpanded,
  availableTagIds,
  availableTagCount,
  onExpandedChange,
  onNewTagNameChange,
}: UseArticleTagPickerPopoverParams) {
  const pickerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const newTagInputRef = useRef<HTMLInputElement>(null);
  const tagOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const restoreFocusOnCloseRef = useRef(false);
  const restoreFocusFrameRef = useRef<number | null>(null);
  const hasFocusedOnOpenRef = useRef(false);
  const isMountedRef = useRef(true);
  const wasExpandedRef = useRef(isExpanded);
  const previousAvailableTagCountRef = useRef(availableTagCount);
  const previousAvailableTagIdsRef = useRef(availableTagIds);
  const focusedTagIdRef = useRef<string | null>(null);
  const focusedTagOptionRef = useRef<Element | null>(null);
  const focusedTagOptionWasActiveRef = useRef(false);
  const [focusedTagId, setFocusedTagId] = useState<string | null>(availableTagIds[0] ?? null);
  const activeTagId =
    focusedTagId && availableTagIds.includes(focusedTagId) ? focusedTagId : (availableTagIds[0] ?? null);

  const cancelRestoreFocusFrame = useCallback(() => {
    if (restoreFocusFrameRef.current !== null) {
      cancelAnimationFrame(restoreFocusFrameRef.current);
      restoreFocusFrameRef.current = null;
    }
  }, []);

  const closePicker = useCallback(
    (restoreFocus = false) => {
      restoreFocusOnCloseRef.current = restoreFocus;
      onExpandedChange(false);
    },
    [onExpandedChange],
  );

  const requestFocusRestoreOnClose = useCallback(() => {
    restoreFocusOnCloseRef.current = true;
  }, []);

  const handleTagOptionFocus = useCallback((tagId: string) => {
    focusedTagIdRef.current = tagId;
    const activeElement = pickerRef.current?.ownerDocument.activeElement ?? null;
    focusedTagOptionRef.current = activeElement && pickerRef.current?.contains(activeElement) ? activeElement : null;
    focusedTagOptionWasActiveRef.current = true;
    setFocusedTagId(tagId);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      cancelRestoreFocusFrame();
    };
  }, [cancelRestoreFocusFrame]);

  useEffect(() => {
    if (isExpanded) {
      cancelRestoreFocusFrame();
      return;
    }

    if (!restoreFocusOnCloseRef.current) {
      return;
    }

    restoreFocusOnCloseRef.current = false;
    cancelRestoreFocusFrame();
    restoreFocusFrameRef.current = requestAnimationFrame(() => {
      restoreFocusFrameRef.current = null;
      if (!isMountedRef.current) {
        return;
      }

      triggerRef.current?.focus();
    });
  }, [cancelRestoreFocusFrame, isExpanded]);

  useEffect(() => {
    if (!isExpanded) {
      return;
    }

    const handlePointerOrTouchDown = (event: PointerEvent | TouchEvent) => {
      if (isOutsideElement(pickerRef.current, event)) {
        closePicker();
      }
    };

    const ownerDocument = pickerRef.current?.ownerDocument ?? getDefaultDocument();
    if (!ownerDocument) {
      return;
    }

    try {
      ownerDocument.addEventListener("pointerdown", handlePointerOrTouchDown);
      ownerDocument.addEventListener("touchstart", handlePointerOrTouchDown);
    } catch (error) {
      console.warn("Failed to bind article tag picker outside-click listener.", error);
    }

    return () => {
      try {
        ownerDocument.removeEventListener("pointerdown", handlePointerOrTouchDown);
        ownerDocument.removeEventListener("touchstart", handlePointerOrTouchDown);
      } catch (error) {
        console.warn("Failed to cleanup article tag picker outside-click listener.", error);
      }
    };
  }, [closePicker, isExpanded]);

  useEffect(() => {
    const picker = pickerRef.current;
    if (!isExpanded || !picker) {
      return;
    }

    const handleFocusOut = (event: FocusEvent) => {
      if (event.target === focusedTagOptionRef.current) {
        focusedTagOptionWasActiveRef.current = false;
      }
    };

    picker.addEventListener("focusout", handleFocusOut);
    return () => picker.removeEventListener("focusout", handleFocusOut);
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded || hasFocusedOnOpenRef.current) {
      return;
    }

    const frameId = requestAnimationFrame(() => {
      hasFocusedOnOpenRef.current = true;

      const ownerDocument = pickerRef.current?.ownerDocument ?? getDefaultDocument();
      const activeElement = ownerDocument?.activeElement ?? null;
      if (
        activeElement &&
        activeElement !== ownerDocument?.body &&
        activeElement !== triggerRef.current &&
        pickerRef.current?.contains(activeElement)
      ) {
        return;
      }

      if (availableTagCount > 0) {
        const activeTagIndex = activeTagId ? availableTagIds.indexOf(activeTagId) : -1;
        focusRovingButton(tagOptionRefs, availableTagCount, Math.max(activeTagIndex, 0));
        return;
      }

      newTagInputRef.current?.focus();
    });

    return () => cancelAnimationFrame(frameId);
  }, [activeTagId, availableTagCount, availableTagIds, isExpanded]);

  useEffect(() => {
    if (!isExpanded) {
      previousAvailableTagCountRef.current = availableTagCount;
      hasFocusedOnOpenRef.current = false;
    }
  }, [availableTagCount, isExpanded]);

  useEffect(() => {
    const previousAvailableTagCount = previousAvailableTagCountRef.current;
    const previousAvailableTagIds = previousAvailableTagIdsRef.current;
    previousAvailableTagCountRef.current = availableTagCount;
    previousAvailableTagIdsRef.current = availableTagIds;

    if (!isExpanded) {
      return;
    }

    if (availableTagCount < previousAvailableTagCount) {
      // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent -- accepted risk (available-tag shrink close), docs/react-doctor-warning-classification-300.md#parent-state-write
      closePicker(true);
      return;
    }

    const focusedTagId = focusedTagIdRef.current;
    const focusedTagWasRemoved =
      focusedTagId !== null &&
      previousAvailableTagIds.includes(focusedTagId) &&
      !availableTagIds.includes(focusedTagId);
    const ownerDocument = pickerRef.current?.ownerDocument ?? getDefaultDocument();
    const activeElement = ownerDocument?.activeElement ?? null;
    const focusedOption = focusedTagOptionRef.current;
    const focusWasLostWithFocusedOption =
      focusedTagWasRemoved &&
      focusedTagOptionWasActiveRef.current &&
      (activeElement === ownerDocument?.body ||
        (activeElement === focusedOption && focusedOption !== null && !focusedOption.isConnected));

    if (focusedTagWasRemoved && focusWasLostWithFocusedOption && availableTagCount > 0) {
      const previousFocusedIndex = previousAvailableTagIds.indexOf(focusedTagId);
      const fallbackIndex = Math.min(previousFocusedIndex, availableTagCount - 1);
      const fallbackTagId = availableTagIds[fallbackIndex];
      if (fallbackIndex >= 0 && fallbackTagId) {
        setFocusedTagId(fallbackTagId);
        focusRovingButton(tagOptionRefs, availableTagCount, fallbackIndex);
        return;
      }
    }
  }, [availableTagCount, availableTagIds, closePicker, isExpanded]);

  useEffect(() => {
    if (wasExpandedRef.current && !isExpanded) {
      onNewTagNameChange("");
    }

    wasExpandedRef.current = isExpanded;
  }, [isExpanded, onNewTagNameChange]);

  const handleTriggerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowDown" && !isExpanded) {
        event.preventDefault();
        event.stopPropagation();
        onExpandedChange(true);
      }

      if (event.key === "Escape" && isExpanded) {
        event.preventDefault();
        event.stopPropagation();
        closePicker(true);
      }
    },
    [closePicker, isExpanded, onExpandedChange],
  );

  const handleListboxKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const currentIndex = getActiveRovingButtonIndex(tagOptionRefs, event.currentTarget.ownerDocument.activeElement);

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePicker(true);
      }

      if (event.key === "ArrowDown" && availableTagCount > 0) {
        event.preventDefault();
        event.stopPropagation();
        focusRovingButton(tagOptionRefs, availableTagCount, currentIndex >= 0 ? currentIndex + 1 : 0);
      }

      if (event.key === "ArrowUp" && availableTagCount > 0) {
        event.preventDefault();
        event.stopPropagation();
        focusRovingButton(
          tagOptionRefs,
          availableTagCount,
          currentIndex >= 0 ? currentIndex - 1 : availableTagCount - 1,
        );
      }

      if (event.key === "Home" && availableTagCount > 0) {
        event.preventDefault();
        event.stopPropagation();
        focusRovingButton(tagOptionRefs, availableTagCount, 0);
      }

      if (event.key === "End" && availableTagCount > 0) {
        event.preventDefault();
        event.stopPropagation();
        focusRovingButton(tagOptionRefs, availableTagCount, availableTagCount - 1);
      }
    },
    [availableTagCount, closePicker],
  );

  return {
    pickerRef,
    triggerRef,
    newTagInputRef,
    tagOptionRefs,
    activeTagId,
    closePicker,
    requestFocusRestoreOnClose,
    handleTagOptionFocus,
    handleTriggerKeyDown,
    handleListboxKeyDown,
  };
}
