import {
  addToReadingListArgs,
  BooleanResponseSchema,
  copyToClipboardArgs,
  NullResponseSchema,
  saveToRaindropArgs,
  setRaindropTokenArgs,
} from "@/api/schemas";
import { safeInvoke } from "./runtime";

export const copyToClipboard = (text: string) =>
  safeInvoke("copy_to_clipboard", { response: NullResponseSchema, args: copyToClipboardArgs }, { text });

export const addToReadingList = (url: string) =>
  safeInvoke("add_to_reading_list", { response: NullResponseSchema, args: addToReadingListArgs }, { url });

export const hasRaindropToken = () =>
  safeInvoke("has_raindrop_token", { response: BooleanResponseSchema, redactErrorDetails: true });

export const setRaindropToken = (token: string) =>
  safeInvoke(
    "set_raindrop_token",
    { response: NullResponseSchema, args: setRaindropTokenArgs, redactErrorDetails: true },
    { token },
  );

export const removeRaindropToken = () =>
  safeInvoke("remove_raindrop_token", { response: NullResponseSchema, redactErrorDetails: true });

export const saveToRaindrop = (url: string) =>
  safeInvoke(
    "save_to_raindrop",
    { response: BooleanResponseSchema, args: saveToRaindropArgs, redactErrorDetails: true },
    { url },
  );
