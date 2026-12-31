import { useEffect, useRef } from "react";
import type { AccountCloudflareAccessSection } from "@/components/settings/account-detail/cloudflare-access-credential-fields";
import type { CredentialFailureNotice } from "@/lib/account/credential-failure";
import type { CredentialFailureRevealRequest } from "./account-detail-credentials-editor-state";

type CredentialFailureRevealState = {
  credentialFailure: CredentialFailureNotice | null | undefined;
  hasPasswordNotice: boolean;
  hasSectionError: boolean;
  cloudflareAccess: AccountCloudflareAccessSection | undefined;
};

type FailureNoticeStatus = "resolved" | "pending" | "ready";

function resolveFailureNoticeStatus(
  request: CredentialFailureRevealRequest,
  state: CredentialFailureRevealState,
): FailureNoticeStatus {
  if (request.target === "section") {
    return state.hasSectionError ? "ready" : "resolved";
  }
  if (request.failure === null || state.credentialFailure !== request.failure) {
    return "resolved";
  }
  if (request.target === "password") {
    return state.hasPasswordNotice ? "ready" : "pending";
  }
  const access = state.cloudflareAccess;
  if (access === undefined || access.status === "loading" || access.status === "unavailable") {
    return "pending";
  }
  return access.status === "error" || access.failureNotice !== undefined ? "ready" : "pending";
}

export function useCredentialFailureReveal(
  request: CredentialFailureRevealRequest | null | undefined,
  state: CredentialFailureRevealState,
): void {
  const status = request === null || request === undefined ? null : resolveFailureNoticeStatus(request, state);
  const consumedSequenceRef = useRef(0);

  useEffect(() => {
    if (request === null || request === undefined || status === null) {
      return;
    }
    if (request.sequence === consumedSequenceRef.current) {
      return;
    }
    if (status === "resolved") {
      consumedSequenceRef.current = request.sequence;
      return;
    }
    if (status !== "ready") {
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
  }, [request, status]);
}
