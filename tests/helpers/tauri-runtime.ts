import {
  installStoryRuntimeTauriInternals,
  removeStoryRuntimeTauriInternals,
} from "@/components/storybook/story-tauri-runtime";

let restoreMockRuntimeSnapshot: (() => void) | null = null;

export function installMockRuntime(): void {
  restoreMockRuntimeSnapshot?.();
  restoreMockRuntimeSnapshot = installStoryRuntimeTauriInternals();
}

export function restoreMockRuntime(): void {
  restoreMockRuntimeSnapshot?.();
  restoreMockRuntimeSnapshot = null;
}

export function setTauriRuntimePresent() {
  return installStoryRuntimeTauriInternals();
}

export function setTauriRuntimeMissing() {
  return removeStoryRuntimeTauriInternals();
}

export function resetTauriRuntimeFlags() {
  setTauriRuntimeMissing();
}
