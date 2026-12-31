import { useEffect, useRef } from "react";
import type { AccountCloudflareAccessSection } from "@/components/settings/account-detail/cloudflare-access-credential-fields";
import type {
  CredentialFailureRevealRequest,
  CredentialFailureRevealTarget,
} from "./account-detail-credentials-editor-state";

type CredentialFailureRevealState = {
  hasPasswordNotice: boolean;
  hasSectionError: boolean;
  cloudflareAccess: AccountCloudflareAccessSection | undefined;
};

function isFailureNoticeRendered(target: CredentialFailureRevealTarget, state: CredentialFailureRevealState): boolean {
  if (target === "password") {
    return state.hasPasswordNotice;
  }
  if (target === "section") {
    return state.hasSectionError;
  }
  const access = state.cloudflareAccess;
  if (access === undefined || access.status === "loading" || access.status === "unavailable") {
    return false;
  }
  return access.status === "error" || access.failureNotice !== undefined;
}

export function useCredentialFailureReveal(
  request: CredentialFailureRevealRequest | null | undefined,
  state: CredentialFailureRevealState,
): void {
  const noticeReady =
    request === null || request === undefined ? false : isFailureNoticeRendered(request.target, state);
  const consumedSequenceRef = useRef(0);

  useEffect(() => {
    if (request === null || request === undefined) {
      return;
    }
    if (request.sequence === consumedSequenceRef.current || !noticeReady) {
      return;
    }
    const selector = `[data-credential-failure-notice="${request.target}"]`;
    let frame = 0;
    let cancelled = false;
    const reveal = () => {
      if (cancelled) {
        return;
      }
      const notice = document.querySelector<HTMLElement>(selector);
      if (notice === null) {
        return;
      }
      // 離脱確認などのモーダルが本文を inert にしている間は、閉じてから見せる
      if (notice.closest("[inert]") !== null) {
        frame = requestAnimationFrame(reveal);
        return;
      }
      notice.scrollIntoView?.({ block: "nearest" });
      consumedSequenceRef.current = request.sequence;
    };
    reveal();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [request, noticeReady]);
}
