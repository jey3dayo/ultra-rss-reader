let pendingOperation: Promise<void> | null = null;

export function enqueueBrowserWebviewOperation<T>(operation: () => Promise<T>): Promise<T> {
  let result: Promise<T>;
  try {
    result = pendingOperation ? pendingOperation.then(operation) : operation();
  } catch (error) {
    return Promise.reject(error);
  }
  const completion = result.then(
    () => undefined,
    () => undefined,
  );
  pendingOperation = completion;
  void completion.then(() => {
    if (pendingOperation === completion) pendingOperation = null;
  });
  return result;
}
