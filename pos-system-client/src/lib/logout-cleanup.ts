import { QueryClient } from '@tanstack/react-query';

export function clearZustandStorage(): void {
  try {
    sessionStorage.removeItem('pos-system-storage');
  } catch (error) {
    console.error('Error clearing Zustand storage:', error);
  }
}

export function clearQueryCache(queryClient: QueryClient): void {
  try {
    queryClient.clear();
  } catch (error) {
    console.error('Error clearing query cache:', error);
  }
}

export function performLogoutCleanup(queryClient: QueryClient): void {
  clearQueryCache(queryClient);

  clearZustandStorage();
}
