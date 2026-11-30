export function cloneMockResponse<T>(value: T): T {
  return structuredClone(value);
}
