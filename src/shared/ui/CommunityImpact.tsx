import { useState, useMemo, type ReactNode } from "react";
import { LABEL, PANEL, StatTile } from "./primitives";
import { dailySeries, type CommunityImpactData } from "../communityImpact";
import { formatPatch } from "../patch";

const CHART_WEEKS = 12;
const BAR_GAP = 6;
// A patch label needs this many columns of clear run before the next boundary,
// or it collides with its neighbour and both become unreadable
const LABEL_MIN_SPAN = 1;

const DAY_MS = 86_400_000;
const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact" });
// Monday of the week a YYYY-MM-DD day falls in, as YYYY-MM-DD
function weekStart(day: string): string {
  const t = new Date(day + "T00:00:00Z").getTime();
  const sinceMonday = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

// The impact of the crowdsourced database: every number here exists because
// of imported match histories, which most of it still comes from, or
// because a player opted in since. There is no other source of ARAM Mayhem
// data. Shared by the site and the desktop app; each loads the numbers its own
// way and passes them in.
export default function CommunityImpact({
  data,
  error,
  children,
}: {
  data: CommunityImpactData | null;
  error: string | null;
  // Closing panels the host wants under the chart, such as how to contribute
  children?: ReactNode;
}) {
  const totals = data?.totals ?? null;
  const perDay = data?.perDay ?? [];
  const spans = data?.spans ?? [];
  const coverage = data?.coverage ?? null;
  const growth = data?.growth ?? null;
  const origin = data?.origin ?? null;
  // Without the origin split the page reads as it did before: everyone counts
  // as a contributor and nothing is marked imported
  const medianPerContributor = origin?.organic_median_games ?? data?.medianPerContributor ?? null;

  // Bar chart over the last 12 weeks (Monday start, gaps filled with zero).
  // community_games_per_day buckets by game_creation, so a game counts in the
  // week it was played - a backlog uploaded today lands in its own weeks. The
  // newest bar is the week so far.
  const weekly = useMemo(() => {
    if (!perDay.length) return [];
    const byWeek = new Map<string, { games: number; imported: number }>();
    for (const r of perDay) {
      const w = weekStart(r.day);
      const cur = byWeek.get(w) ?? { games: 0, imported: 0 };
      cur.games += r.games;
      cur.imported += r.imported_games ?? 0;
      byWeek.set(w, cur);
    }
    const last = new Date(weekStart(perDay[perDay.length - 1].day) + "T00:00:00Z").getTime();
    const weeks: { day: string; end: string; games: number; imported: number }[] = [];
    for (let i = CHART_WEEKS - 1; i >= 0; i--) {
      const t = last - i * 7 * DAY_MS;
      const key = new Date(t).toISOString().slice(0, 10);
      weeks.push({
        day: key,
        end: new Date(t + 6 * DAY_MS).toISOString().slice(0, 10),
        games: byWeek.get(key)?.games ?? 0,
        imported: byWeek.get(key)?.imported ?? 0,
      });
    }
    return weeks;
  }, [perDay]);
  const [daily, setDaily] = useState(true);
  const chart = useMemo(() => (daily ? dailySeries(perDay) : weekly), [daily, perDay, weekly]);
  const [focusDay, setFocusDay] = useState("");
  const point = chart.find((d) => d.day === focusDay) ?? chart.at(-1);
  const maxGames = Math.max(1, ...chart.map((d) => d.games));

  // Which patch a day belongs to, for the bar tooltips
  const patchForDay = useMemo(() => {
    const ordered = [...spans].sort((a, b) => a.first_seen.localeCompare(b.first_seen));
    return (day: string) => {
      let current: string | null = null;
      for (const s of ordered) {
        if (s.first_seen <= day) current = s.patch;
        else break;
      }
      return current ? formatPatch(current) : null;
    };
  }, [spans]);

  // A dashed rule at every patch boundary inside the window. The label is
  // dropped when the next boundary lands too close to fit it.
  const markers = useMemo(() => {
    if (chart.length === 0 || spans.length === 0) return [];
    const columnOf = new Map(chart.map((d, i) => [d.day, i + 1]));
    const found = spans
      .map((s) => ({
        patch: formatPatch(s.patch),
        column: columnOf.get(daily ? s.first_seen : weekStart(s.first_seen)),
      }))
      // Column 1 is the window opening mid-patch, not a boundary to draw. A
      // patch that starts mid-week gets its rule before that week's bar.
      .filter((m): m is { patch: string; column: number } => m.column != null && m.column > 1)
      .sort((a, b) => a.column - b.column);
    return found.map((m, i) => ({
      ...m,
      showLabel: (found[i + 1]?.column ?? chart.length + 1) - m.column >= LABEL_MIN_SPAN,
    }));
  }, [chart, spans, daily]);

  if (error) {
    return (
      <div className={`${PANEL} p-8 text-center text-sm text-lol-text`}>
        Couldn't load community stats: {error}
      </div>
    );
  }

  // Every unordered pair of the champions that have appeared, mirror matchups
  // (Lux vs Lux) included - that is what the observed count counts too
  const possibleMatchups = coverage ? (coverage.champions * (coverage.champions + 1)) / 2 : 0;
  const matchupPct =
    coverage && possibleMatchups > 0
      ? ((coverage.matchups / possibleMatchups) * 100).toFixed(1)
      : "0.0";
  // Median of the complete weeks in the chart; the newest bar is still filling.
  // Counts the games players contributed, not the imports, which arrive in
  // bursts that say nothing about how active the community is.
  const full = weekly
    .slice(0, -1)
    .map((w) => w.games - w.imported)
    .sort((a, b) => a - b);
  const mid = Math.floor(full.length / 2);
  const perWeek = full.length
    ? Math.round(full.length % 2 ? full[mid] : (full[mid - 1] + full[mid]) / 2)
    : 0;

  const hours = totals ? totals.total_seconds / 3600 : 0;
  const formatHours = (h: number) => (h >= 100 ? Math.round(h).toLocaleString() : h.toFixed(1));
  const plus = (n: number | null | undefined, unit = "") =>
    n ? `+${n.toLocaleString()}${unit} / 30d` : undefined;
  const performances = totals ? totals.games * 10 : 0;
  const importedGames = origin?.imported_games ?? 0;
  const contributors = totals?.contributors ?? null;
  const newContributors = growth?.new_contributors_30d;
  const since = totals?.first_game_ms
    ? new Date(totals.first_game_ms).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <div className="space-y-4">
      <div className="flex items-baseline gap-3 mb-1.5 flex-wrap">
        <h1 className="text-[22px] font-extrabold text-lol-gold-light m-0">Community Impact</h1>
        {since && <span className="text-xs">counting since {since}</span>}
      </div>
      <p className="text-[13px] mb-4 max-w-[64ch]">
        Riot's API doesn't expose ARAM Mayhem match data, so every number in these stats is
        crowdsourced: players run the tracker, opt in, and pool their games anonymously. This page
        is the running total of what that adds up to.
      </p>

      <p className={`${LABEL} mb-2`}>Contribution</p>
      <div className="impact-stats grid grid-cols-2 min-[881px]:grid-cols-4 gap-4">
        <StatTile
          label="Contributors"
          value={contributors != null ? contributors.toLocaleString() : "-"}
          delta={plus(newContributors)}
        />
        <StatTile
          label="Games analyzed"
          value={totals ? totals.games.toLocaleString() : "-"}
          delta={plus(growth?.new_games_30d)}
        />
        <StatTile
          label="Time played"
          value={totals ? `${formatHours(hours)} h` : "-"}
          delta={plus(growth && Math.round(growth.new_seconds_30d / 3600), " h")}
        />
        <StatTile
          label="Player performances"
          value={totals ? performances.toLocaleString() : "-"}
        />
      </div>

      <div className={`${PANEL} p-[18px]`}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-semibold text-lol-text-bright">Games played</h2>
          <select
            aria-label="Chart period"
            className="select select-sm"
            value={daily ? "day" : "week"}
            onChange={(e) => {
              setDaily(e.target.value === "day");
              setFocusDay("");
            }}
          >
            <option value="day">14 days</option>
            <option value="week">12 weeks</option>
          </select>
        </div>
        {point && (
          <p className="text-xs mb-3" aria-live="polite">
            <strong className="text-lg text-lol-text-bright">{point.games.toLocaleString()}</strong>{" "}
            games · {daily ? "" : "Week of "}
            {point.day}
            {point.imported > 0 && " · " + point.imported.toLocaleString() + " imported"}
          </p>
        )}
        {importedGames > 0 && (
          <p className="flex gap-4 mb-2 text-[11px] text-lol-text">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-[#508e83]" />
              From players
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-[2px] bg-lol-text/35" />
              Imported
            </span>
          </p>
        )}
        {!data ? (
          <div role="status" className="table-loading">
            Loading community games…
          </div>
        ) : chart.length === 0 ? (
          <p className="text-sm text-lol-text">No data yet.</p>
        ) : (
          <div>
            {/* One grid column per week, so the marker overlay shares the track
                sizing and each rule lands in the gap before its week's bar */}
            <div className="relative">
              {/* Top padding holds two rows: patch labels, then the tallest bar's count */}
              <div
                className="grid items-end h-32 pt-8"
                style={{
                  gridTemplateColumns: `repeat(${chart.length}, minmax(0, 1fr))`,
                  gap: BAR_GAP,
                }}
              >
                {chart.map((d) => {
                  const patch = patchForDay(d.end);
                  return (
                    <button
                      type="button"
                      onClick={() => setFocusDay(d.day)}
                      onFocus={() => setFocusDay(d.day)}
                      aria-pressed={point === d}
                      aria-label={(daily ? "" : "Week of ") + d.day + ", " + d.games + " games"}
                      key={d.day}
                      className="relative flex flex-col rounded-t-[3px] overflow-visible hover:brightness-125 transition-[filter] min-w-0"
                      style={{
                        height: `${Math.max(d.games > 0 ? 6 : 1.5, (d.games / maxGames) * 100)}%`,
                      }}
                      title={`${daily ? "" : "Week of "}${d.day}: ${d.games} game${d.games === 1 ? "" : "s"}${d.imported > 0 ? ` (${d.games - d.imported} from players, ${d.imported} imported)` : ""}${patch ? ` · patch ${patch}` : ""}`}
                    >
                      {d.imported > 0 && (
                        <span
                          className="block rounded-t-[3px] bg-lol-text/35 min-h-px"
                          style={{ flex: d.imported }}
                        />
                      )}
                      <span
                        className={`block ${point === d ? "bg-lol-gold" : "bg-[#508e83]"} ${d.imported > 0 ? "" : "rounded-t-[3px]"}`}
                        style={{ flex: Math.max(d.games - d.imported, d.imported > 0 ? 0 : 1) }}
                      />
                      <span className="max-[720px]:hidden absolute bottom-full left-1/2 -translate-x-1/2 mb-0.5 whitespace-nowrap text-[10px] text-lol-text">
                        {COMPACT.format(d.games)}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div
                className="absolute inset-0 grid pointer-events-none"
                style={{
                  gridTemplateColumns: `repeat(${chart.length}, minmax(0, 1fr))`,
                  gap: BAR_GAP,
                }}
              >
                {markers.map((m) => (
                  <div
                    key={m.patch}
                    className="relative border-l border-dashed border-lol-gold/45"
                    style={{
                      gridColumn: `${m.column} / span 1`,
                      transform: `translateX(-${BAR_GAP / 2}px)`,
                    }}
                  >
                    {m.showLabel && (
                      <span className="max-[720px]:hidden absolute -top-0.5 left-[3px] whitespace-nowrap bg-lol-card px-1 text-[9px] tracking-[.04em] text-lol-gold">
                        {m.patch}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-between mt-1.5 text-[10px] text-lol-text/70">
              <span>{chart[0].day}</span>
              <span>{chart[chart.length - 1].day}</span>
            </div>
          </div>
        )}
      </div>

      <p className={`${LABEL} mb-2`}>Coverage</p>
      <div className="impact-stats grid grid-cols-2 min-[881px]:grid-cols-3 gap-4 max-[880px]:[&>:last-child]:col-span-2">
        <StatTile
          label="Champion matchups"
          value={coverage ? coverage.matchups.toLocaleString() : "-"}
        />
        <StatTile label="Matchup coverage" value={coverage ? `${matchupPct}%` : "-"} />
        <StatTile label="Patches tracked" value={totals ? totals.patches : "-"} />
      </div>

      <p className={`${LABEL} mb-2`}>Averages</p>
      <div className="impact-stats grid grid-cols-2 min-[881px]:grid-cols-3 gap-4 max-[880px]:[&>:last-child]:col-span-2">
        <StatTile
          label="Game length (mean)"
          value={
            totals && totals.games > 0
              ? `${Math.round(totals.total_seconds / totals.games / 60)} min`
              : "-"
          }
        />
        <StatTile
          label="Games per contributor (median)"
          value={medianPerContributor != null ? medianPerContributor.toLocaleString() : "-"}
        />
        <StatTile
          label="Games per week (median)"
          value={perWeek ? perWeek.toLocaleString() : "-"}
        />
      </div>

      {children}
    </div>
  );
}
