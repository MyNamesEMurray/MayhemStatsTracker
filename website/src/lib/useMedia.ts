import { useMemo, useSyncExternalStore } from "react";

export function useMedia(query: string) {
  const source = useMemo(() => {
    const media = window.matchMedia(query);
    return {
      subscribe(notify: () => void) {
        media.addEventListener("change", notify);
        return () => media.removeEventListener("change", notify);
      },
      matches: () => media.matches,
    };
  }, [query]);
  return useSyncExternalStore(source.subscribe, source.matches);
}
