export const REFRESH_INTERVALS = {
  sale: 15_000,
  dashboard: 30_000,
  inventory: 30_000,
  products: 30_000,
  movements: 30_000,
  shifts: 5_000,
} as const;

export const liveQuery = (kind: keyof typeof REFRESH_INTERVALS) =>
  ({
    refetchInterval: REFRESH_INTERVALS[kind],
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    staleTime: 0,
  }) as const;

export const updatedAgo = (updatedAt: number, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds < 60) return `Actualizado hace ${seconds} s`;
  if (seconds < 3600) return `Actualizado hace ${Math.floor(seconds / 60)} min`;
  return `Actualizado hace ${Math.floor(seconds / 3600)} h`;
};
