import { useCallback, useState } from 'react';

const ROOT_MARGIN = '200px';

export function useNearViewport(): { ref: (node: HTMLElement | null) => void; seen: boolean } {
  const [seen, setSeen] = useState<boolean>(() => typeof IntersectionObserver === 'undefined');

  const ref = useCallback(
    (node: HTMLElement | null) => {
      if (!node || seen) return;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setSeen(true);
            observer.disconnect();
          }
        },
        { rootMargin: ROOT_MARGIN }
      );
      observer.observe(node);
    },
    [seen]
  );

  return { ref, seen };
}
