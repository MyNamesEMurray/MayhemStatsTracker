import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchAugmentTotalsReport,
  fetchAugmentTotalsStrict,
  fetchChampionAugments,
  fetchChampionItems,
  fetchChampionMatchups,
  fetchChampionPurchases,
  fetchChampionStats,
  fetchPatchSpans,
  type AugmentStatRow,
  type AugmentTotalRow,
  type ChampionStatRow,
  type ItemPurchaseRow,
  type ItemStatRow,
  type MatchupStatRow,
} from "./lib/api";
import { GameDataProvider, NO_AUGMENTS } from "../../src/shared/ui/GameData.tsx";
import { DownloadIcon, SwordsIcon } from "../../src/shared/ui/icons.tsx";
import { Button, PANEL, buttonClass } from "../../src/shared/ui/primitives.tsx";
import {
  loadAugmentData,
  loadChampionData,
  type AugmentData,
  type ChampionData,
} from "./lib/dragon";
import {
  aggregateChampions,
  comparePatches,
  availableQueues,
  formatPatch,
  MIN_SAMPLE,
  parsePatchParam,
  // The local `patchParam` here is the raw URL string; this is the function
  // that produces one from a selection
  patchParam as encodePatchParam,
  patchesIn,
  QUEUE_LABELS,
  type Filters,
} from "./lib/stats";
import AdSlot from "./components/AdSlot";
import {
  autoWidenTarget,
  AUTO_WIDEN_MIN_GAMES,
  AUTO_WIDEN_MAX_PATCHES,
  pageScope,
  showsWidenHint,
  widenAction,
} from "../../src/shared/autoWiden.ts";
import { AutoWidenNotice, WidenHint } from "../../src/shared/ui/AutoWidenNotice.tsx";
import { parsePins } from "../../src/shared/compare.ts";
import CommunityPage from "./components/CommunityPage";
import ComparePage from "./components/ComparePage";
import AugmentsTable from "./components/AugmentsTable";
import ChampionDetail from "./components/ChampionDetail";
import ChampionsTable from "./components/ChampionsTable";
import { useMedia } from "./lib/useMedia";
import PatchRangeSelect from "../../src/shared/ui/PatchRangeSelect";
import { AD_SLOTS, loadAdSense } from "./lib/adsense";
import { championSlug } from "./lib/slug";
import { useUrlState } from "./lib/urlState";

type Tab = "augments" | "champions" | "compare";

// What every page needs, and only that. The per-champion item and augment
// grains are ~580k rows between them and grow with every contributed game;
// pulling them up front meant six hundred paged requests before anything drew.
// They load per champion instead, from the champion page that wants them.
interface LoadedData {
  championRows: ChampionStatRow[];
  augmentRows: AugmentTotalRow[];
  championData: ChampionData;
  augmentData: AugmentData;
}

// The rows behind one champion page
interface ChampionRows {
  championId: number;
  patchKey: string;
  augmentRows: AugmentStatRow[];
  itemRows: ItemStatRow[];
  purchaseRows: ItemPurchaseRow[];
  matchupRows: MatchupStatRow[] | null;
}

// A fresh patch has almost nothing in it for the first day or two, and the
// default view is that patch alone - so the tier list a first-time visitor
// lands on is its emptiest. When the newest patch can't support the view,
// reach back a patch at a time until it can, then say so and leave the
// widened range in the filter for the reader to override.
// Champion pages get the site's own confidence floor: below this a win rate
// renders muted everywhere else, so it shouldn't headline a build page
const AUTO_WIDEN_MIN_CHAMPION_GAMES = MIN_SAMPLE;
// Never reach back further than this - old patches are a different mode

export default function App() {
  const phone = useMedia("(max-width: 700px)");
  const [data, setData] = useState<LoadedData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which patches exist, and which of them have been fetched. The second is
  // what stops a widened range refetching rows already in memory.
  const [patchList, setPatchList] = useState<string[]>([]);
  const [loadedPatches, setLoadedPatches] = useState<Set<string>>(() => new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  // Patches whose augment rows failed to load ("*" when every patch was asked
  // for at once). The champion rows for them did load, so they count as loaded;
  // this is what lets the Augments tab say so and offer a retry.
  const [failedAugments, setFailedAugments] = useState<string[]>([]);
  const noteAugments = useCallback((patches: string[] | undefined, failed: boolean) => {
    if (failed) setFailedAugments((prev) => [...new Set([...prev, ...(patches ?? ["*"])])]);
  }, []);
  const retryAugments = async () => {
    const wanted = failedAugments.includes("*") ? undefined : failedAugments;
    try {
      const rows = await fetchAugmentTotalsStrict(wanted);
      setData((d) => (d ? { ...d, augmentRows: [...d.augmentRows, ...rows] } : d));
      setFailedAugments([]);
    } catch {
      // Still failing: the notice stays up for another try
    }
  };
  const { path, params, setParam, navigate, replaceUrl } = useUrlState();

  // Champions tier list is the home tab; ?tab=champions from legacy links
  // simply falls through to the default
  const tabParam = params.get("tab");
  const tab: Tab =
    tabParam === "augments" ? "augments" : tabParam === "compare" ? "compare" : "champions";
  const patchParam = params.get("patch");
  // Compare's pinned ids, parsed once per change of the parameter
  const pinParam = params.get("pin");
  const pinned = useMemo(() => parsePins(pinParam), [pinParam]);
  const queueParam = params.get("queue");

  // Champion pages live at /champion/<slug>/ (prerendered server-side); the
  // old ?champion=<id> links are honored and canonicalized below
  const slugMatch = path.match(/^\/champion\/([a-z0-9-]+)\/?$/);
  const championSlugFromPath = slugMatch ? slugMatch[1] : null;
  const legacyChampion = params.get("champion");
  const onChampionPage = championSlugFromPath != null || legacyChampion != null;
  const onCommunityPage = /^\/community\/?$/.test(path);

  const selectedChampion = useMemo(() => {
    if (championSlugFromPath) {
      if (!data) return null;
      for (const [id, info] of Object.entries(data.championData)) {
        if (championSlug(info.name) === championSlugFromPath) return Number(id);
      }
      return null;
    }
    // A hand-edited ?champion=abc is no champion, not a request for NaN
    return legacyChampion && /^\d+$/.test(legacyChampion) ? Number(legacyChampion) : null;
  }, [championSlugFromPath, legacyChampion, data]);

  // The prerendered static block is a fallback for readers who arrive before
  // the bundle has data - a crawler, or a slow connection. It goes as soon as
  // React has something to show in its place: live data, an error message, or
  // the community page, which loads its own totals and never waits on `data`.
  // Tying it to `data` alone meant an API failure left the static block
  // stranded under the live page, reading as a duplicate footer on every page.
  useEffect(() => {
    if (data || error || onCommunityPage) document.getElementById("prerender")?.remove();
  }, [data, error, onCommunityPage]);

  // Canonicalize legacy ?champion=<id> links to the path form
  useEffect(() => {
    if (!legacyChampion || !data) return;
    const name = data.championData[Number(legacyChampion)]?.name;
    if (!name) return;
    const nextParams = new URLSearchParams(window.location.search);
    nextParams.delete("champion");
    replaceUrl(`/champion/${championSlug(name)}/`, nextParams);
  }, [legacyChampion, data, replaceUrl]);

  const openChampion = useCallback(
    (id: number) => {
      const name = data?.championData[id]?.name;
      if (name) navigate(`/champion/${championSlug(name)}/`);
      else setParam("champion", String(id));
    },
    [data, navigate, setParam],
  );

  useEffect(() => {
    loadAdSense();
  }, []);

  // Frozen table headers sit just under this one, and it wraps to a second
  // row at some widths, so its height is measured rather than assumed
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const set = () =>
      document.documentElement.style.setProperty("--site-header-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Loading runs in stages, because the board only ever renders a few patches
  // and used to download all of them to do it.
  //
  //   1. the patch list, which is 21 rows and tells the picker what exists
  //   2. the newest patch, which is what the default view shows -> paint
  //   3. the next two, because AUTO_WIDEN_MAX_PATCHES never reaches further
  //   4. anything else, only when a range or "All patches" asks for it
  //
  // Stage 2 is 12 KB gzipped where the old single fetch was 237 KB. Stage 3
  // arrives behind it and only feeds the widening banner, which is a
  // progressive enhancement rather than the primary render, so its latency is
  // not felt as a spinner.
  //
  // The Community page uses none of it, so a visit that lands there waits
  // until the reader opens a page that does. Once started it stays started:
  // going back to Community must not cancel or repeat the load.
  const [started, setStarted] = useState(!onCommunityPage);
  if (!started && !onCommunityPage) setStarted(true);
  useEffect(() => {
    if (!started) return;
    let active = true;
    setError(null);

    (async () => {
      // Names don't depend on the patch list, so they go out alongside it
      const names = Promise.all([loadChampionData(), loadAugmentData()]);
      // Awaited below; this only keeps an early failure from being reported as
      // unhandled while the patch list is still loading
      names.catch(() => {});
      const spans = await fetchPatchSpans();
      if (!active) return;
      const newest = spans.map((s) => s.patch).sort((a, b) => comparePatches(b, a));
      setPatchList(newest);

      // fetchPatchSpans swallows its own failure and returns an empty list, so
      // an empty list here means "the view is unreachable", not "there are no
      // patches". Asking for no patches would fetch nothing and render an
      // empty board; fetching everything is what this did before staging and
      // is never wrong, only slower.
      const first = newest.length > 0 ? newest.slice(0, 1) : undefined;
      const [championRows, augments, [championData, augmentData]] = await Promise.all([
        fetchChampionStats(first),
        fetchAugmentTotalsReport(first),
        names,
      ]);
      if (!active) return;
      noteAugments(first, augments.failed);
      setData({ championRows, augmentRows: augments.rows, championData, augmentData });
      // Everything that came back is loaded, whichever way it was asked for
      setLoadedPatches(new Set(first ?? championRows.map((r) => r.patch)));

      // Everything auto-widen can reach, so the banner never waits on a fetch
      const widenReach = newest.slice(0, AUTO_WIDEN_MAX_PATCHES);
      if (first && widenReach.length > first.length) {
        const rest = widenReach.slice(first.length);
        // Claimed before the fetch, not after: the effect below loads whatever
        // a deep link asks for that is not marked loaded, and with these still
        // unmarked it fetched the same patches a second time and both sets of
        // rows were added, doubling the games for ?patch=all.
        setLoadedPatches((prev) => new Set([...prev, ...rest]));
        const [moreChamps, moreAugs] = await Promise.all([
          fetchChampionStats(rest),
          fetchAugmentTotalsReport(rest),
        ]);
        if (!active) return;
        noteAugments(rest, moreAugs.failed);
        setData((d) =>
          d
            ? {
                ...d,
                championRows: [...d.championRows, ...moreChamps],
                augmentRows: [...d.augmentRows, ...moreAugs.rows],
              }
            : d,
        );
        setLoadedPatches((prev) => new Set([...prev, ...widenReach]));
      }
    })().catch((err) => {
      if (active) setError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      active = false;
    };
  }, [started]);

  // A champion page's own rows. Fetched when the page opens and kept until a
  // different champion is opened, so going back to the tier list and returning
  // doesn't refetch.
  const [buildAttempt, retryBuild] = useState(0);
  const [championRows, setChampionRows] = useState<ChampionRows | null>(null);
  const [championRowsError, setChampionRowsError] = useState<string | null>(null);
  const championPatches = useMemo(() => {
    if (patchList.length === 0) return undefined;
    const all = [...patchList].sort((a, b) => comparePatches(b, a));
    const wanted = patchesIn(parsePatchParam(patchParam, all), all) ?? all;
    return [...new Set([...all.slice(0, AUTO_WIDEN_MAX_PATCHES), ...wanted])];
  }, [patchList, patchParam]);
  const championPatchKey = championPatches?.join(",") ?? "*";
  useEffect(() => {
    setChampionRowsError(null);
    if (selectedChampion == null) return;
    if (championRows?.championId === selectedChampion && championRows.patchKey === championPatchKey)
      return;
    let active = true;
    Promise.all([
      fetchChampionAugments(selectedChampion, championPatches),
      fetchChampionItems(selectedChampion, championPatches),
      fetchChampionPurchases(selectedChampion, championPatches),
      // Matchups are the one of the four that can fail without taking the
      // page with it: the rollup is newer than the others, so a deploy where
      // the view is not there yet loses a panel rather than a champion page.
      fetchChampionMatchups(selectedChampion, championPatches).catch(() => null),
    ])
      .then(([augmentRows, itemRows, purchaseRows, matchupRows]) => {
        if (active)
          setChampionRows({
            championId: selectedChampion,
            patchKey: championPatchKey,
            augmentRows,
            itemRows,
            purchaseRows,
            matchupRows,
          });
      })
      .catch((err) => {
        if (active) setChampionRowsError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [selectedChampion, championRows, championPatches, championPatchKey, buildAttempt]);

  // From community_patch_spans (21 rows) rather than from the stat rows,
  // because the stat rows are no longer every patch: deriving the picker's
  // options from them would hide every patch not yet fetched.
  const patches = useMemo(() => [...patchList].sort((a, b) => comparePatches(b, a)), [patchList]);

  // Stage 4: a selection reaching past what is loaded fetches the difference
  // once and keeps it. Widening a range twice does not refetch the overlap.
  useEffect(() => {
    if (!data || patchList.length === 0) return;
    const wanted = patchesIn(parsePatchParam(patchParam, patches), patches) ?? patches;
    const missing = wanted.filter((p) => !loadedPatches.has(p));
    if (missing.length === 0) {
      // A run that was cancelled mid-fetch never cleared this
      setLoadingMore(false);
      return;
    }

    let active = true;
    setLoadingMore(true);
    Promise.all([fetchChampionStats(missing), fetchAugmentTotalsReport(missing)])
      .then(([moreChamps, moreAugs]) => {
        if (!active) return;
        noteAugments(missing, moreAugs.failed);
        setData((d) =>
          d
            ? {
                ...d,
                championRows: [...d.championRows, ...moreChamps],
                augmentRows: [...d.augmentRows, ...moreAugs.rows],
              }
            : d,
        );
        setLoadedPatches((prev) => new Set([...prev, ...missing]));
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoadingMore(false);
      });
    return () => {
      active = false;
    };
  }, [patchParam, patches, patchList, data, loadedPatches]);

  // Compare's own settings do not follow the reader to other tabs or into
  // champion URLs
  useEffect(() => {
    if (tab === "compare") return;
    for (const key of ["pin", "from", "to", "view"]) if (params.has(key)) setParam(key, null);
  }, [tab, params, setParam]);

  const queues = useMemo(() => (data ? availableQueues(data.championRows) : []), [data]);

  // ARAM Mayhem is the default queue; ?queue=all widens to everything. The
  // default only applies when that queue actually has data.
  const DEFAULT_QUEUE = 2400;
  const queue =
    queueParam === "all"
      ? undefined
      : queueParam
        ? Number(queueParam)
        : queues.includes(DEFAULT_QUEUE)
          ? DEFAULT_QUEUE
          : undefined;

  // The heading names the queue being shown, so "46,408 games" reads as this
  // patch of this queue rather than the size of the whole database
  // queue is undefined both for "all queues" and for a default that has no
  // data, so the label reads the parameter rather than the resolved value
  const queueLabel =
    queueParam === "all"
      ? "All Queues"
      : queue == null
        ? QUEUE_LABELS[DEFAULT_QUEUE]
        : (QUEUE_LABELS[queue] ?? `Queue ${queue}`);

  // There is no queue picker: ARAM Mayhem is the only queue still receiving
  // games (Mayhem Classic's last game was 2026-08-28). ?queue= still works for
  // a direct link; bring the picker back if a second live queue appears.

  // Default view is the current patch; ?patch= also supports "all", a single
  // patch, or an inclusive "A-B" range
  const patchSet = useMemo(() => {
    const included = patchesIn(parsePatchParam(patchParam, patches), patches);
    // Undefined means every patch; the row filter reads that as no filtering
    return included && new Set(included);
  }, [patchParam, patches]);
  const filters: Filters = useMemo(() => ({ patches: patchSet, queue }), [patchSet, queue]);

  // Games available on a set of patches, for the whole board or one champion
  const gamesOn = useCallback(
    (included: Set<string>, championId: number | null) => {
      if (!data) return 0;
      let slots = 0;
      for (const r of data.championRows) {
        if (!included.has(r.patch)) continue;
        if (queue != null && r.queue_id !== queue) continue;
        if (championId != null && r.champion_id !== championId) continue;
        slots += r.games;
      }
      // Champion rows are per participant slot; ten of them make a game
      return championId != null ? slots : Math.round(slots / 10);
    },
    [data, queue],
  );

  // How far back the newest patch has to reach to be worth reading
  const autoWidenTo = useMemo(
    () =>
      data
        ? autoWidenTarget(
            patches,
            (included) => gamesOn(included, selectedChampion),
            selectedChampion != null ? AUTO_WIDEN_MIN_CHAMPION_GAMES : AUTO_WIDEN_MIN_GAMES,
            AUTO_WIDEN_MAX_PATCHES,
          )
        : null,
    [data, patches, selectedChampion, gamesOn],
  );

  // A champion page's patch selection is scoped to that page: whatever the
  // board was showing is restored on the way back out. Widening for one thin
  // champion shouldn't quietly change what the tier list shows afterwards -
  // and neither should a range the reader picked while looking at that
  // champion, since they chose it to read one page, not to change the site.
  // The decisions live in lib/autoWiden.ts, where they are tested.
  const boardPatch = useRef<string | null>(null);
  const wasOnChampion = useRef(false);
  const lastChampion = useRef<number | null>(null);
  const widenedFor = useRef<string | null>(null);
  const appliedParam = useRef<string | null>(null);
  const [autoWiden, setAutoWiden] = useState<typeof autoWidenTo>(null);

  const widenKey = `${selectedChampion ?? "board"}:${queue ?? "all"}`;
  const widenInputs = {
    patchParam,
    key: widenKey,
    widenedFor: widenedFor.current,
    appliedParam: appliedParam.current,
    hasNotice: autoWiden != null,
    widenTo: autoWidenTo,
  };
  const showWidenHint = showsWidenHint(widenInputs);

  useEffect(() => {
    const action = widenAction({
      patchParam,
      key: widenKey,
      widenedFor: widenedFor.current,
      appliedParam: appliedParam.current,
      hasNotice: autoWiden != null,
      widenTo: autoWidenTo,
    });
    if (action.type === "clear") setAutoWiden(null);
    else if (action.type === "apply" && autoWidenTo) {
      widenedFor.current = widenKey;
      appliedParam.current = action.range;
      setAutoWiden(autoWidenTo);
      setParam("patch", action.range);
    }
  }, [patchParam, autoWidenTo, widenKey, setParam, autoWiden]);

  const applyWiden = () => {
    if (!autoWidenTo) return;
    const range = `${autoWidenTo.from}-${autoWidenTo.to}`;
    appliedParam.current = range;
    setAutoWiden(autoWidenTo);
    setParam("patch", range);
  };

  useEffect(() => {
    const scope = pageScope({
      onChampionPage,
      wasOnChampion: wasOnChampion.current,
      selectedChampion,
      lastChampion: lastChampion.current,
    });
    if (scope.type === "enter") {
      boardPatch.current = patchParam;
    } else if (scope.type === "reset") {
      if (patchParam !== boardPatch.current) setParam("patch", boardPatch.current);
      widenedFor.current = null;
      appliedParam.current = null;
      setAutoWiden(null);
    }
    wasOnChampion.current = onChampionPage;
    lastChampion.current = onChampionPage ? selectedChampion : null;
  }, [onChampionPage, selectedChampion, patchParam, setParam]);
  // Every participant slot under the current filter; the denominator for pick
  // rates and (÷10) the game count
  const totalSlots = useMemo(
    () =>
      data
        ? aggregateChampions(data.championRows, filters).reduce((sum, c) => sum + c.games, 0)
        : 0,
    [data, filters],
  );
  const totalGames = Math.round(totalSlots / 10);

  // The low-sample floor used to be a toggle. With tens of thousands of games
  // a patch, nearly everything clears it, and the * on a thin row already says
  // what the toggle said. Champion pages still pass MIN_SAMPLE to their build
  // lists, where a handful of picks genuinely can mislead.

  // Human label for the current patch selection, shown in page titles
  const patchLabel = !patchParam
    ? patches.length
      ? `Patch ${formatPatch(patches[0])}`
      : ""
    : patchParam === "all"
      ? "All patches"
      : patchParam.includes("-")
        ? `Patches ${patchParam.split("-").map(formatPatch).join("–")}`
        : `Patch ${formatPatch(patchParam)}`;

  const navTab = (label: string, active: boolean, onClick: () => void) => (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex items-center max-[600px]:justify-center px-3.5 max-[600px]:px-1 max-[600px]:py-2.5 text-[13px] max-[360px]:text-[11px] font-semibold transition-colors ${
        active
          ? "text-lol-gold-light shadow-[inset_0_-2px_0_var(--color-lol-gold)]"
          : "text-lol-text hover:text-lol-gold-light"
      }`}
    >
      {label}
    </button>
  );

  return (
    // Augment names and rarities, loaded once here so the shared icon reads
    // them from context rather than every caller passing them down
    <GameDataProvider augments={data?.augmentData ?? NO_AUGMENTS}>
      <div className="min-h-screen">
        {/* Unified chrome: full-width bar, frozen to the top on desktop */}
        <header
          ref={headerRef}
          data-site-header=""
          className="md:sticky md:top-0 md:z-40 bg-lol-dark border-b border-lol-border/60"
        >
          {/* Wraps at every width: logo + nav + the whole filter group only fit
            one row above ~1080px, and forcing nowrap below that pushed the
            filters off the right edge instead of onto a second line. */}
          <div className="max-w-[1120px] min-[1300px]:max-w-[1320px] min-[1700px]:max-w-[1560px] min-[2000px]:max-w-[1760px] mx-auto px-6 flex items-center gap-6 max-[600px]:gap-y-0 flex-wrap">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate("/");
              }}
              className="flex items-center gap-2 py-3 font-extrabold text-[17px] tracking-[.03em] text-lol-gold-light shrink-0"
            >
              <SwordsIcon width={20} height={20} className="text-lol-gold" />
              <span>
                MAYHEM<span className="text-lol-gold">STATS</span>
              </span>
            </a>
            {/* Pinned to the logo row rather than the filter group: there it
              claimed a whole extra row once the filters wrapped */}
            <a
              href="/download/"
              title="Download the MayhemStats Tracker desktop app - play, track, and contribute your games"
              className={buttonClass(
                "gold",
                "md",
                "ml-auto min-[1081px]:order-last whitespace-nowrap",
              )}
            >
              <DownloadIcon width={14} height={14} />
              <span className="max-[700px]:hidden">Windows app</span>
              <span className="min-[701px]:hidden">App</span>
            </a>
            {/* The nav takes the slack instead of the filter group using ml-auto:
              that right-aligns the filters while they share the top row, but
              leaves them left-aligned with everything else once they wrap. */}
            <nav
              aria-label="Site"
              className="flex gap-1 self-stretch min-[1081px]:flex-1 max-[600px]:grid max-[600px]:grid-cols-[1.2fr_1.2fr_1.1fr_1.3fr_.7fr] max-[600px]:gap-0 max-[600px]:w-full"
            >
              {navTab(
                "Champions",
                !onCommunityPage && (tab === "champions" || onChampionPage),
                () => {
                  if (onChampionPage || onCommunityPage) navigate("/");
                  setParam("tab", null);
                },
              )}
              {navTab("Augments", !onCommunityPage && tab === "augments" && !onChampionPage, () => {
                if (onChampionPage || onCommunityPage) navigate("/");
                setParam("tab", "augments");
              })}
              {navTab("Compare", !onCommunityPage && tab === "compare" && !onChampionPage, () => {
                if (onChampionPage || onCommunityPage) navigate("/");
                setParam("tab", "compare");
              })}
              {navTab("Community", onCommunityPage, () => {
                if (!onCommunityPage) navigate("/community/");
              })}
              {/* A page of its own, outside this app */}
              <a
                href="/data/"
                title="Download the data or use the API"
                className="flex items-center max-[600px]:justify-center px-3.5 max-[600px]:px-1 max-[600px]:py-2.5 text-[13px] max-[360px]:text-[11px] font-semibold transition-colors text-lol-text hover:text-lol-gold-light"
              >
                API
              </a>
            </nav>
            {/* The Community page reads its own totals and its own per-day
              series - neither takes a patch or a queue - so the filters sat
              there doing nothing. Hidden rather than disabled: a control that
              can't change anything shouldn't ask to be tried. */}
            {!onCommunityPage && tab !== "compare" && (
              <div className="patch-controls flex items-center gap-2 py-2 max-[1080px]:w-full max-[1080px]:pt-1 max-[1080px]:pb-3 max-[1080px]:flex-wrap max-[600px]:[&>div]:w-full ">
                <PatchRangeSelect
                  compact={phone}
                  patches={patches}
                  selection={parsePatchParam(patchParam, patches)}
                  onChange={(next) => setParam("patch", encodePatchParam(next, patches))}
                />
              </div>
            )}
          </div>
        </header>

        <div className="max-w-[1120px] min-[1300px]:max-w-[1320px] min-[1700px]:max-w-[1560px] min-[2000px]:max-w-[1760px] mx-auto px-6 pt-7 pb-14">
          <main>
            {error && (
              <div className="bg-lol-card border border-lol-loss/40 rounded-xl p-5 text-sm">
                <p className="text-lol-loss mb-2">Couldn't load community stats: {error}</p>
                <Button onClick={() => window.location.reload()}>Retry</Button>
              </div>
            )}

            {autoWiden && !onCommunityPage && tab !== "compare" && (
              <AutoWidenNotice
                widen={autoWiden}
                scope={selectedChampion != null ? "on this champion" : "so far"}
              />
            )}

            {showWidenHint && autoWidenTo && !onCommunityPage && tab !== "compare" && (
              <WidenHint
                widen={autoWidenTo}
                scope={selectedChampion != null ? "on this champion" : "so far"}
                onApply={applyWiden}
              />
            )}

            {onCommunityPage && <CommunityPage />}

            {!error && !data && !onCommunityPage && (
              <div className="table-loading" role="status">
                Loading community stats...
              </div>
            )}

            {data && onChampionPage && selectedChampion == null && (
              <div className="space-y-4">
                <button
                  onClick={() => navigate("/")}
                  className="text-sm text-lol-gold hover:underline"
                >
                  ← All champions
                </button>
                <div className={`${PANEL} p-8 text-center text-sm text-lol-text`}>
                  No champion found at this address.
                </div>
              </div>
            )}

            {data && onChampionPage && selectedChampion != null && championRowsError && (
              <div className={`${PANEL} p-8 text-center text-sm text-lol-text`}>
                Could not load this champion's builds.{" "}
                <Button onClick={() => retryBuild((n) => n + 1)}>Retry</Button>
              </div>
            )}

            {data &&
              onChampionPage &&
              selectedChampion != null &&
              !championRowsError &&
              (championRows?.championId !== selectedChampion ||
                championRows.patchKey !== championPatchKey) && (
                <div className="table-loading" role="status">
                  Loading builds...
                </div>
              )}

            {data &&
              onChampionPage &&
              selectedChampion != null &&
              championRows?.championId === selectedChampion &&
              championRows.patchKey === championPatchKey && (
                <>
                  <ChampionDetail
                    key={selectedChampion}
                    championId={selectedChampion}
                    championRows={data.championRows}
                    augmentRows={championRows.augmentRows}
                    itemRows={championRows.itemRows}
                    purchaseRows={championRows.purchaseRows}
                    matchupRows={championRows.matchupRows}
                    onRetryMatchups={async () => {
                      const next = await fetchChampionMatchups(selectedChampion, championPatches);
                      setChampionRows((old) =>
                        old === championRows ? { ...old, matchupRows: next } : old,
                      );
                    }}
                    onSelectChampion={openChampion}
                    filters={filters}
                    championData={data.championData}
                    augmentData={data.augmentData}
                    onBack={() => navigate("/")}
                    onCompare={() => {
                      navigate("/");
                      setParam("tab", "compare");
                      setParam("view", null);
                      setParam("pin", String(selectedChampion));
                    }}
                  />
                </>
              )}

            {data &&
              !onChampionPage &&
              !onCommunityPage &&
              tab === "compare" &&
              patches.length > 0 && (
                <ComparePage
                  patches={patches}
                  from={params.get("from") ?? patches[1] ?? patches[0]}
                  to={params.get("to") ?? patches[0]}
                  view={params.get("view") === "augments" ? "augments" : "champions"}
                  queue={queue}
                  championData={data.championData}
                  augmentData={data.augmentData}
                  pinned={pinned}
                  onChange={setParam}
                />
              )}

            {data && !onChampionPage && !onCommunityPage && tab !== "compare" && (
              <>
                {/* Page title */}
                <div className="ranking-title">
                  <h1 className="text-[22px] font-extrabold text-lol-gold-light m-0">
                    {tab === "champions" ? "Champion" : "Augment"} tier list
                  </h1>
                  <span className="text-xs">
                    {queueLabel} · {patchLabel} · {totalGames.toLocaleString()} games{" "}
                    <a href="/about/" aria-label="How scores work" className="whitespace-nowrap">
                      · {phone ? "Scoring" : "How scores work"}
                    </a>
                    {loadingMore && (
                      // A widened range fetches the patches it added. Saying so
                      // beats letting the count climb with no explanation.
                      <span className="text-lol-text/70"> · loading older patches…</span>
                    )}
                  </span>
                </div>

                <AdSlot slot={AD_SLOTS.top} />

                {tab === "augments" && failedAugments.length > 0 && (
                  <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-lol-loss/40 bg-lol-card px-4 py-3 text-[13px]">
                    <span className="text-lol-loss">
                      Some augment numbers didn't load, so the counts below are incomplete.
                    </span>
                    <Button onClick={retryAugments}>Retry</Button>
                  </div>
                )}
                {tab === "augments" ? (
                  <AugmentsTable
                    incomplete={failedAugments.length > 0}
                    rows={data.augmentRows}
                    filters={filters}
                    totalSlots={totalSlots}
                    augmentData={data.augmentData}
                    championData={data.championData}
                    onSelectChampion={openChampion}
                  />
                ) : (
                  <ChampionsTable
                    patches={patches}
                    rows={data.championRows}
                    filters={filters}
                    totalSlots={totalSlots}
                    championData={data.championData}
                    onSelectChampion={openChampion}
                  />
                )}
              </>
            )}

            <AdSlot slot={AD_SLOTS.bottom} />
          </main>
          {/* Footer */}
          <footer className="mt-10 pt-6 border-t border-lol-border/50 space-y-3 text-xs text-lol-text/80">
            <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1 text-lol-text">
              <a href="/guide/" className="hover:text-lol-gold">
                ARAM Mayhem guide
              </a>
              <a href="/about/" className="hover:text-lol-gold">
                About &amp; methodology
              </a>
              <a
                href="/community/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate("/community/");
                }}
                className="hover:text-lol-gold"
              >
                Community Impact
              </a>
              <a href="/data/" className="hover:text-lol-gold">
                Data &amp; API
              </a>
              <a href="/privacy/" className="hover:text-lol-gold">
                Privacy
              </a>
              <a href="/download/" className="hover:text-lol-gold">
                Download MayhemStats Tracker
              </a>
              <a href="/download/#code-signing-policy" className="hover:text-lol-gold">
                Code signing policy
              </a>
              <a
                href="https://github.com/MyNamesEMurray/MayhemStatsTracker"
                target="_blank"
                rel="noreferrer"
                className="hover:text-lol-gold"
              >
                GitHub
              </a>
            </nav>
            <p>
              Powered by anonymized games contributed by{" "}
              <a
                href="https://github.com/MyNamesEMurray/MayhemStatsTracker"
                className="text-lol-gold hover:underline"
                target="_blank"
                rel="noreferrer"
              >
                MayhemStats Tracker
              </a>{" "}
              players who opted in. Contributions contain champions, augments, items, and combat
              stats only - never summoner names, Riot IDs, or anything that identifies a player.
              Want your games counted? Install the tracker and flip on{" "}
              <span className="text-lol-text">Settings → Community Stats</span>.
            </p>
            <p>
              MayhemStats isn't endorsed by Riot Games and doesn't reflect the views or opinions of
              Riot Games or anyone officially involved in producing or managing League of Legends.
              League of Legends and Riot Games are trademarks or registered trademarks of Riot
              Games, Inc.
            </p>
          </footer>
        </div>
      </div>
    </GameDataProvider>
  );
}
