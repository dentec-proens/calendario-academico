import { useCallback, useSyncExternalStore } from 'react';

/** Whether the window matches a media query, following the window as it changes. */
export function useMediaQuery(query: string) {
  // One subscription per query: a new function on each render would resubscribe on each render.
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}
