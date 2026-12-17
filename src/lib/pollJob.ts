/**
 * Asks for a background job until it finishes. The first answer is asked for after `firstMs`, later ones every `everyMs`.
 * A network or server hiccup is tolerated `retries` times in a row; an answer the server refuses on purpose (4xx) is not retried.
 */
export async function pollJob<T extends { status: 'RUNNING' | 'DONE' | 'FAILED' }>(
  read: () => Promise<T>,
  { signal, firstMs = 1_000, everyMs = 2_000, retries = 4, wait = defaultWait }: { signal?: AbortSignal; firstMs?: number; everyMs?: number; retries?: number; wait?: (ms: number, signal?: AbortSignal) => Promise<void> } = {},
): Promise<T> {
  let failures = 0;
  for (let attempt = 0; ; attempt++) {
    await wait(attempt === 0 ? firstMs : everyMs, signal);
    try {
      const job = await read();
      failures = 0;
      if (job.status !== 'RUNNING') return job;
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (signal?.aborted || (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) || ++failures > retries) throw error;
    }
  }
}

function defaultWait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); }, { once: true });
  });
}
