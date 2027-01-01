import { useRef, useState, useEffect, useCallback } from "react";
import type { MatchFilters, MatchListItem } from "../lib/types";

const PAGE_SIZE = 20;

export function useMatches(filters: MatchFilters = {}) {
  const { championId, patches, queue, sort, sortDir, multikills } = filters;
  // Arrays are recreated each render; use a joined key for stable effect deps
  const multikillsKey = multikills?.join(",") ?? "";
  const patchesKey = patches?.join(",") ?? "";
  const [matches, setMatches] = useState<MatchListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);

  const generation = useRef(0);
  const [error, setError] = useState(false);
  const load = useCallback(
    async (reset = false) => {
      const request = ++generation.current;
      setError(false);
      setLoading(true);
      const offset = reset ? 0 : matches.length;
      try {
        const result = await window.api.getMatchHistory(PAGE_SIZE, offset, {
          championId,
          patches,
          queue,
          sort,
          sortDir,
          multikills,
        });
        if (request !== generation.current) return;
        if (reset) {
          setMatches(result.matches);
        } else {
          setMatches((prev) => [...prev, ...result.matches]);
        }
        setTotal(result.total);
        setHasMore(offset + result.matches.length < result.total);
      } catch {
        if (request === generation.current) {
          setError(true);
          setHasMore(false);
          if (reset) {
            setMatches([]);
            setTotal(0);
          }
        }
      } finally {
        if (request === generation.current) setLoading(false);
      }
    },
    [championId, patchesKey, queue, sort, sortDir, multikillsKey, matches.length],
  );

  useEffect(() => {
    load(true);

    const unsub = window.api.onGamesUpdated(() => load(true));
    return () => {
      generation.current++;
      unsub();
    };
  }, [championId, patchesKey, queue, sort, sortDir, multikillsKey]);

  const loadMore = useCallback(() => {
    if (!loading && hasMore) load(false);
  }, [loading, hasMore, load]);

  return { error, matches, total, loading, hasMore, loadMore, reload: () => load(true) };
}
