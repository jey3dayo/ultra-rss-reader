export function truncateNotificationHistoryText(value: string, maxChars: number): string {
  let result = "";
  for (const char of value) {
    if (result.length + char.length > maxChars) break;
    result += char;
  }
  return result;
}
