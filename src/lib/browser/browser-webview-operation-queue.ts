let pendingOperation: Promise<void> | null = null;

export function enqueueBrowserWebviewOperation<T>(operation: () => Promise<T>): Promise<T> {
  let result: Promise<T>;
  try {
    result = pendingOperation ? pendingOperation.then(operation) : operation();
  } catch (error) {
    return Promise.reject(error);
  }

  const clear = () => {
    if (pendingOperation === completion) pendingOperation = null;
  };
  const completion = result.then(clear, clear);
  pendingOperation = completion;
  return result;
}
