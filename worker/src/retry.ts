/** The extension moves to another model, so a longer wait isn't worth it. */
const MAX_WAIT = 2000;

/** Milliseconds asked for by a `Retry-After` header, which holds seconds or a date. */
function requestedWait(response: Response): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const wait = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isNaN(wait) ? null : Math.max(0, wait);
}

/**
 * Sends a request once more, after up to a second, if Google reports the model as overloaded.
 * Only 503 is retried, because it means no work was started. Whatever comes back after that goes
 * to the extension, which answers a 429 or 503 by moving to another model.
 */
export async function withRetries(
  send: () => Promise<Response>,
  signal: AbortSignal,
  log: (details: { status: number; attempt: number; ms: number; retryIn?: number }) => void,
  sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now();
    const response = await send();
    const result = { status: response.status, attempt, ms: Date.now() - started };

    // Jitter spreads out callers that failed together, and never undercuts Retry-After.
    const backoff = 1000 * (0.5 + Math.random() / 2);
    const wait = Math.round(Math.max(backoff, requestedWait(response) ?? 0));
    if (response.status !== 503 || attempt > 1 || wait > MAX_WAIT) {
      log(result);
      return response;
    }
    log({ ...result, retryIn: wait });
    await response.body?.cancel();
    await sleep(wait);
    signal.throwIfAborted();
  }
}
