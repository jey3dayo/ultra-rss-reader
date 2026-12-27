import type { AccountDto } from "@/api/tauri-commands";
import { isValidOptionalHttpServerUrl } from "@/lib/account/server-url";

export type AccountQuarantineReason = { type: "invalid_provider_kind"; kind: string } | { type: "invalid_server_url" };

type QuarantineCandidate = Pick<AccountDto, "kind" | "server_url">;

export function resolveAccountQuarantineReason(account: QuarantineCandidate): AccountQuarantineReason | null {
  if (account.kind !== "FreshRss" && account.kind !== "Local") {
    return { type: "invalid_provider_kind", kind: account.kind };
  }

  if (account.kind === "FreshRss" && !isValidOptionalHttpServerUrl(account.server_url)) {
    return { type: "invalid_server_url" };
  }

  return null;
}

export function isAccountQuarantined(account: QuarantineCandidate): boolean {
  return resolveAccountQuarantineReason(account) !== null;
}
