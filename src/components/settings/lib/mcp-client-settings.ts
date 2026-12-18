import { Result } from "@praha/byethrow";
import { copyToClipboard } from "@/api/tauri-commands/share";

export async function copyMcpClientSettings(text: string): Promise<boolean> {
  return Result.isSuccess(await copyToClipboard(text));
}
