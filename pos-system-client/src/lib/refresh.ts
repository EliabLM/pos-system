/** How often each kind of screen asks the server again (spec #227). */
export const REFRESH_INTERVALS = {
  sale: 15_000,
  dashboard: 30_000,
  inventory: 30_000,
  products: 30_000,
  movements: 30_000,
  shifts: 5_000,
} as const;

/**
 * Query options that keep a screen up to date on its own: it asks again on the
 * interval of its kind, on returning to the tab and on reconnecting, and stays
 * quiet while the tab is in the background. Spread them last so no query-level
 * option overrides them.
 */
export const liveQuery = (kind: keyof typeof REFRESH_INTERVALS) =>
  ({
    refetchInterval: REFRESH_INTERVALS[kind],
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    // Cached data is shown at once and refreshed when the screen is opened again.
    staleTime: 0,
  }) as const;

/** «Actualizado hace 12 s»: how old the data on screen is, for the person looking. */
export const updatedAgo = (updatedAt: number, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds < 60) return `Actualizado hace ${seconds} s`;
  if (seconds < 3600) return `Actualizado hace ${Math.floor(seconds / 60)} min`;
  return `Actualizado hace ${Math.floor(seconds / 3600)} h`;
};
