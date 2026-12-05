type Request = { resolve(data: Uint8Array): void; reject(error: Error): void };
let worker: Worker | undefined;
let nextID = 0;
const requests = new Map<number, Request>();

function startWorker() {
  const next = new Worker(new URL('./mobile-typst-worker.ts', import.meta.url), { type: 'module' });
  next.onmessage = ({ data }: MessageEvent<{ id: number; pdf?: Uint8Array; error?: string }>) => {
    const request = requests.get(data.id);
    if (!request) return;
    requests.delete(data.id);
    if (data.pdf) request.resolve(data.pdf);
    else request.reject(new Error(data.error));
  };
  next.onerror = event => {
    next.terminate();
    worker = undefined;
    const error = new Error(event.message || 'Could not start the PDF renderer.');
    for (const request of requests.values()) request.reject(error);
    requests.clear();
  };
  return next;
}

export function typeset(files: Record<string, string>, binary: Record<string, Uint8Array> = {}): Promise<Uint8Array> {
  worker ??= startWorker();
  const id = ++nextID;
  return new Promise((resolve, reject) => {
    requests.set(id, { resolve, reject });
    worker!.postMessage({ id, files, binary });
  });
}
