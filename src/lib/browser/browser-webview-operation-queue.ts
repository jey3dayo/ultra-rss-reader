const pendingCreations = new Set<Promise<void>>();
let pendingClosure: Promise<void> | null = null;

function runAfter<T>(previous: Promise<unknown> | null, operation: () => Promise<T>): Promise<T> {
  try {
    return previous ? previous.then(operation) : operation();
  } catch (error) {
    return Promise.reject(error);
  }
}

function completionOf<T>(result: Promise<T>): Promise<void> {
  return result.then(
    () => undefined,
    () => undefined,
  );
}

export function runBrowserWebviewCreation<T>(operation: () => Promise<T>): Promise<T> {
  const result = runAfter(pendingClosure, operation);
  const completion = completionOf(result);
  pendingCreations.add(completion);
  void completion.then(() => pendingCreations.delete(completion));
  return result;
}

export function runBrowserWebviewClosure<T>(operation: () => Promise<T>): Promise<T> {
  const dependencies = [...pendingCreations];
  if (pendingClosure) dependencies.push(pendingClosure);
  const result = runAfter(dependencies.length > 0 ? Promise.all(dependencies) : null, operation);
  const completion = completionOf(result);
  pendingClosure = completion;
  void completion.then(() => {
    if (pendingClosure === completion) pendingClosure = null;
  });
  return result;
}
