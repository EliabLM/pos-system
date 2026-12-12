export function createWindowLimiter(limit: number, windowMs: number) {
  const windows = new Map<string, { count: number; resetAt: number }>();

  function hit(key: string, now = Date.now()): { retryAfterSeconds: number } | null {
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
