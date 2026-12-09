// CoreCrow refuses a query that waited too long for a slot (503 SERVICE_BUSY). It never ran, so asking again is safe and
// puts it back in the queue instead of showing the reader an error. A query the database cancelled is not repeated.
const DELAYS_MS = [2_000, 5_000];

export async function retryBusy<T>(run: () => Promise<T>, signal?: AbortSignal, delays: number[] = DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= delays.length || signal?.aborted || (error as { code?: string }).code !== 'SERVICE_BUSY') throw error;
      await new Promise<void>((resolve) => {
        const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
        const timer = setTimeout(done, delays[attempt]);
        signal?.addEventListener('abort', done, { once: true });
      });
      signal?.throwIfAborted();
    }
  }
}
