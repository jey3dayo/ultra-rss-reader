import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import { openSyncFolder } from "@/api/tauri-commands/sync";

export function useOpenSyncFolder(accountId: string) {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const open = useCallback(async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setOpening(true);
    setFailed(false);
    try {
      Result.pipe(
        await openSyncFolder(accountId),
        Result.inspectError((error) => {
          if (!mountedRef.current) return;
          console.error("Failed to open sync folder:", error);
          setFailed(true);
        }),
      );
    } catch (error) {
      if (mountedRef.current) {
        console.error("Failed to open sync folder:", error);
        setFailed(true);
      }
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) {
        setOpening(false);
      }
    }
  }, [accountId]);

  return { opening, failed, open };
}
