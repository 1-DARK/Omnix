export function readOfficeWorker<T extends object>(
  worker: Worker,
  data: ArrayBuffer,
  options = {},
  kind = "Office",
) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => finish(Error(`The ${kind} preview timed out.`)),
      20_000,
    );
    function finish(error?: Error, result?: T) {
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error);
      else if (result) resolve(result);
      else reject(Error(`Could not read this ${kind} file.`));
    }
    worker.onmessage = (event: MessageEvent<T & { error?: string }>) => {
      if (event.data.error) finish(Error(event.data.error));
      else finish(undefined, event.data);
    };
    worker.onerror = () => finish(Error(`Could not read this ${kind} file.`));
    try {
      const copy = data.slice(0);
      worker.postMessage({ data: copy, ...options }, [copy]);
    } catch {
      finish(Error(`Could not start the ${kind} preview.`));
    }
  });
}
