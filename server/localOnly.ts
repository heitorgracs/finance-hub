import type { NextFunction, Request, Response } from 'express';

/** Easy to remember, and browsers send any name ending in `.localhost` to this computer. */
export const APP_HOST = 'financehub.localhost';

const LOCAL_HOSTS = new Set([APP_HOST, 'localhost', '127.0.0.1', '[::1]']);

function isLocalUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' && LOCAL_HOSTS.has(hostname);
  } catch {
    return false; // includes the "null" origin of sandboxed pages and local files
  }
}

/**
 * The API has no login, so only pages served by this computer may call it. Any site open in
 * the same browser can send requests to 127.0.0.1: they are told apart by `Origin` and
 * `Sec-Fetch-Site`. `Host` stops a site whose domain was pointed at 127.0.0.1.
 * Scripts and tests send neither `Origin` nor `Sec-Fetch-Site`.
 */
export function localOnly(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('Origin');
  const allowed =
    isLocalUrl(`http://${req.get('Host') ?? ''}`) &&
    (origin === undefined || isLocalUrl(origin)) &&
    req.get('Sec-Fetch-Site') !== 'cross-site';
  if (!allowed) {
    res.status(403).json({ error: 'Esta API só responde ao Finance Hub deste computador.' });
    return;
  }
  next();
}
