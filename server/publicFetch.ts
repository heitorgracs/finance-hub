/**
 * Requests to public sources (Yahoo, Banco Central), which need no key. When one refuses for
 * excess it is asked once more. Nothing is thrown: whoever asks keeps what it had.
 */
const MAX_WAIT_MS = 3000;
const LOG_EVERY_MS = 60_000;
const logged = new Map<string, number>();

/** One line a minute for each reason: a wallet asks for dozens of quotes at the same time. */
function logFailure(source: string, reason: string): void {
  const line = `[${source}] ${reason}`;
  const now = Date.now();
  if (now - (logged.get(line) ?? -Infinity) < LOG_EVERY_MS) return;
  logged.set(line, now);
  console.error(line);
}

function getWait(res: Response): number {
  const header = res.headers.get('retry-after');
  const seconds = header === null ? NaN : Number(header);
  // Spread out, so that dozens refused together do not come back together
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000 + Math.random() * 1000;
}

/** The body as JSON, or null after a refusal, a timeout or an answer that is not JSON. */
export async function fetchPublicJson(
  source: string,
  url: string,
  options: { headers: Record<string, string>; timeoutMs: number }
): Promise<unknown> {
  const ask = () => fetch(url, { headers: options.headers, signal: AbortSignal.timeout(options.timeoutMs) });
  try {
    let res = await ask();
    if (res.status === 429 || res.status === 503) {
      const wait = getWait(res);
      // Asked to come back much later: the next sync does it
      if (wait <= MAX_WAIT_MS) {
        await new Promise((done) => setTimeout(done, wait));
        res = await ask();
      }
    }
    if (res.ok) return await res.json();
    logFailure(source, `recusou o pedido (HTTP ${res.status})`);
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    logFailure(source, isTimeout ? 'não respondeu a tempo' : `falhou: ${err instanceof Error ? err.message : err}`);
  }
  return null;
}
