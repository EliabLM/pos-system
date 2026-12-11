/**
 * A fixed-window request counter per key, in the memory of the process like
 * the API's limit (`express-rate-limit`), for keys only known once the request
 * is authenticated: the MCP counts per connection and per organization, and the
 * image uploads per organization.
 */
export function createWindowLimiter(limit: number, windowMs: number) {
  const windows = new Map<string, { count: number; resetAt: number }>();

  /** Counts one request; returns how long to wait when the key is over its limit. */
  function hit(key: string, now = Date.now()): { retryAfterSeconds: number } | null {
    // Expired windows go away, so the map stays as small as the active keys.
    if (windows.size > 10_000) {
      for (const [stale, window] of windows) if (window.resetAt <= now) windows.delete(stale);
    }
    const current = windows.get(key);
    const window = current && current.resetAt > now ? current : { count: 0, resetAt: now + windowMs };
    window.count += 1;
    windows.set(key, window);
    return window.count > limit ? { retryAfterSeconds: Math.ceil((window.resetAt - now) / 1000) } : null;
  }

  return { hit };
}
