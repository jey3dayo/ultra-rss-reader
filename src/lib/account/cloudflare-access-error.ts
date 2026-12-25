import type { AppError } from "@/api/schemas";

export const CLOUDFLARE_ACCESS_RECOVERY_REQUIRED = "Cloudflare Access credential recovery required.";

const ROLLBACK_RECOVERY_SUFFIX =
  / Credential rollback failed \(FreshRSS password: (failed|restored); Cloudflare Access: (failed|restored)\)\. Recovery required: re-enter credentials or remove Access in account settings before reconnecting\.$/;

export function validCredentialRollbackTargets(
  error: AppError,
): readonly ("password" | "cloudflare_access")[] | undefined {
  if (error.type !== "UserVisible" || !Array.isArray(error.credential_rollback_targets)) return undefined;
  const targets = error.credential_rollback_targets;
  if (targets.length === 0 || !targets.every((target) => target === "password" || target === "cloudflare_access")) {
    return undefined;
  }
  return [...new Set(targets)];
}

export function isCloudflareAccessRollbackFailure(error: AppError): boolean {
  if (error.type !== "UserVisible") return false;
  if (error.kind !== undefined) return error.kind === "credential_rollback_failed";
  if (validCredentialRollbackTargets(error) !== undefined) return true;
  const match = ROLLBACK_RECOVERY_SUFFIX.exec(error.message);
  return match !== null && (match[1] === "failed" || match[2] === "failed");
}

export type CredentialRecoveryMessageKey =
  | "account.password_recovery_required"
  | "account.cloudflare_access_only_recovery_required"
  | "account.cloudflare_access_recovery_required";

/** Locale key for target-specific recovery copy; undefined means legacy fallback. */
export function credentialRecoveryMessageKey(error: AppError): CredentialRecoveryMessageKey | undefined {
  if (!isCloudflareAccessRecoveryRequired(error)) return undefined;
  const targets = validCredentialRollbackTargets(error);
  if (targets === undefined) return "account.cloudflare_access_recovery_required";
  if (targets.length === 1 && targets[0] === "password") return "account.password_recovery_required";
  if (targets.length === 1 && targets[0] === "cloudflare_access") {
    return "account.cloudflare_access_only_recovery_required";
  }
  return "account.cloudflare_access_recovery_required";
}

export function isCloudflareAccessRecoveryRequired(error: AppError): boolean {
  if (error.type !== "UserVisible") return false;
  if (error.kind !== undefined) return error.kind === "credential_rollback_failed";
  // A non-redacted rollback variant carries validated targets but no kind.
  return error.message === CLOUDFLARE_ACCESS_RECOVERY_REQUIRED || validCredentialRollbackTargets(error) !== undefined;
}
