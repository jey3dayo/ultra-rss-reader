import { Result } from "@praha/byethrow";
import { useEffect, useState } from "react";
import { is } from "valibot";
import { setRaindropTokenArgs } from "@/api/schemas";
import { hasRaindropToken, openExternalUrl, removeRaindropToken, setRaindropToken } from "@/api/tauri-commands";

type TokenState = {
  saved: boolean | null;
  busy: boolean;
  error?: "storage_error" | "link_error" | "invalid";
};

const loading: TokenState = { saved: null, busy: true };

export function useRaindropToken() {
  const [state, setState] = useState<TokenState>(loading);
  const [draft, setDraft] = useState("");
  const checking = state.saved === null && state.busy;

  useEffect(() => {
    if (!checking) return;
    let active = true;
    void hasRaindropToken().then((result) => {
      if (!active) return;
      setState(
        Result.isFailure(result)
          ? { saved: null, busy: false, error: "storage_error" }
          : { saved: Result.unwrap(result), busy: false },
      );
    });
    return () => {
      active = false;
    };
  }, [checking]);

  async function update(action: "save" | "remove" | "link") {
    if (state.busy) return;
    if (action === "save" && !is(setRaindropTokenArgs, { token: draft })) {
      setState({ ...state, error: "invalid" });
      return;
    }
    setState({ saved: state.saved, busy: true });
    const result = await (action === "save"
      ? setRaindropToken(draft)
      : action === "remove"
        ? removeRaindropToken()
        : openExternalUrl("https://app.raindrop.io/settings/integrations"));
    if (Result.isFailure(result)) {
      const error = action === "link" ? "link_error" : "storage_error";
      setState({ saved: state.saved, busy: false, error });
      return;
    }
    if (action !== "link") setDraft("");
    setState({ saved: action === "link" ? state.saved : action === "save", busy: false });
  }

  return {
    ...state,
    draft,
    setDraft,
    update,
    retry: () => {
      setState(loading);
    },
  };
}
