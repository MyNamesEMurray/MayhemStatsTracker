import { useMemo, useState } from "react";
import { useMedia } from "../lib/useMedia";
import type { ChampionStatRow } from "../lib/api";
import type { ChampionData } from "../lib/dragon";
import { getChampionName } from "../lib/dragon";
import { aggregateChampions, assignTiers, score, type Filters } from "../lib/stats";
import SearchField from "../../../src/shared/ui/SearchField.tsx";
import { useSort } from "../../../src/shared/ui/SortHeader.tsx";
import StatBoard, {
  SortControl,
  sortOptions,
  sortRows,
} from "../../../src/shared/ui/StatBoard.tsx";
import { championColumns, type ChampionSortKey } from "../../../src/shared/ui/boardColumns.tsx";
import RoleFilter, { ROLES } from "../../../src/shared/ui/RoleFilter.tsx";
import { CHAMPIONS_FOOTNOTE } from "../../../src/shared/ui/boardNotes.ts";
import { formatPatch } from "../../../src/shared/patch";
import { winRate, MIN_SAMPLE } from "../../../src/shared/score";
import { championSlug } from "../lib/slug";

export default function ChampionsTable({
  rows,
  patches,
  filters,
  totalSlots,
  championData,
  onSelectChampion,
}: {
  rows: ChampionStatRow[];
  patches: string[];
  filters: Filters;
  totalSlots: number;
  championData: ChampionData;
  onSelectChampion: (championId: number) => void;
}) {
  const [search, setSearch] = useState("");
  const wide = useMedia("(min-width: 1100px)");
  const separateKda = useMedia("(min-width: 1500px)");
  const [preference, setFull] = useState<boolean>();
  const full = preference ?? wide;
  const [role, setRole] = useState<string | null>(null);
  const { sort, toggle } = useSort<ChampionSortKey>("score");

  // Tiers are ranked across ALL champions under the current filter, before
  // search narrows the list - searching "teemo" must not make Teemo S+
  const { list, tiers } = useMemo(() => {
    const aggregated = aggregateChampions(rows, filters);
    const tiers = assignTiers(
      aggregated,
      (c) => score(c.wins, c.games),
      (c) => c.champion_id,
    );
    // The site's aggregate carries totals; the board reads the two big
    // figures per game, which is the shape the app's rows already have.
    const list = aggregated.map((c) => ({
      ...c,
      avg_damage: c.games > 0 ? c.damage / c.games : 0,
      avg_gold: c.games > 0 ? c.gold / c.games : 0,
    }));
    return { list, tiers };
  }, [rows, filters]);

  // Compare only a single patch against its immediate predecessor in this queue.
  // The staged fetch adds older rows without delaying the first rankings.
  const selectedPatch = filters.patches?.size === 1 ? [...filters.patches][0] : undefined;
  const index = selectedPatch ? patches.indexOf(selectedPatch) : -1;
  const previous = index >= 0 ? patches[index + 1] : undefined;
  const baseline = useMemo(() => {
    if (!previous) return null;
    const old = aggregateChampions(rows, { queue: filters.queue, patches: new Set([previous]) });
    return old.length ? new Map(old.map((c) => [c.champion_id, c])) : null;
  }, [rows, previous, filters.queue]);

  const columns = useMemo(() => {
    const result = championColumns({
      tiers,
      totalSlots,
      name: (id) => getChampionName(championData, id),
      // The site links every champion name, so a row is shareable and a
      // crawler has something to follow. The app has no URLs to link to.
      href: (id) => `/champion/${championSlug(getChampionName(championData, id))}/`,
    });
    if (previous && baseline)
      result.splice(
        result.findIndex((c) => c.key === "games"),
        0,
        {
          key: null,
          label: "Change",
          width: "w-[90px]",
          align: "right",
          cellClass: "text-xs whitespace-nowrap",
          render: (c) => {
            const old = baseline.get(c.champion_id);
            if (!old?.games || !c.games) return <span title="No comparable games">—</span>;
            const delta = winRate(c.wins, c.games) - winRate(old.wins, old.games);
            const thin = Math.min(old.games, c.games) < MIN_SAMPLE;
            return (
              <span
                title={`Win rate vs ${formatPatch(previous)} · ${old.games.toLocaleString()} previous games`}
                className={
                  thin || Math.abs(delta) < 0.05
                    ? "text-lol-text"
                    : delta > 0
                      ? "text-lol-win"
                      : "text-lol-loss"
                }
              >
                {delta >= 0.05 ? "+" : ""}
                {Math.abs(delta) < 0.05 ? "0.0" : delta.toFixed(1)} pp{thin ? "*" : ""}
              </span>
            );
          },
        },
      );
    return result;
  }, [tiers, totalSlots, championData, baseline, previous]);

  const ordered = useMemo(() => sortRows(list, columns, sort), [list, columns, sort]);
  const visible = useMemo(() => {
    // Tier assignment above still sees the full cohort - hiding low-sample
    // rows must not promote what remains
    let filtered = ordered;
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter((c) =>
        getChampionName(championData, c.champion_id).toLowerCase().includes(q),
      );
    }
    if (role) {
      filtered = filtered.filter((c) => championData[c.champion_id]?.tags?.includes(role));
    }
    return new Set(filtered);
  }, [ordered, search, role, championData]);

  // Only the rank depends on the search results. Reuse the other elements
  // across keystrokes, including portraits and the win-rate bars.
  const shown = useMemo(() => {
    const selected = full
      ? columns
          .filter((c) => separateKda || !c.detail)
          .map((c) => (c.key === "gold" ? { ...c, area: "stat" as const } : c))
      : columns.filter(
          (c) => !c.detail && c.label !== "Change" && c.key !== "gold" && c.key !== "damage",
        );
    return selected.map((column) => {
      if (column.area === "rank") return column;
      const content = new Map(list.map((row, i) => [row, column.render(row, i)] as const));
      return { ...column, render: (row: (typeof list)[number]) => content.get(row) };
    });
  }, [columns, list, full, separateKda]);
  const hasRoles = Object.values(championData).some((c) => c.tags?.length);
  return (
    <div className={full ? "rankings full space-y-3" : "rankings compact space-y-3"}>
      <div className="board-controls flex flex-wrap items-center gap-2">
        <span className="text-xs tabular-nums min-w-[6rem] max-[700px]:w-full">
          {visible.size} champion{visible.size === 1 ? "" : "s"}
        </span>
        {hasRoles && (
          <>
            <div className="max-[700px]:hidden">
              <RoleFilter value={role} onChange={setRole} />
            </div>
            <select
              aria-label="Champion role"
              className="select min-[701px]:hidden"
              value={role ?? ""}
              onChange={(e) => setRole(e.target.value || null)}
            >
              <option value="">All roles</option>
              {ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </>
        )}
        <SortControl
          options={sortOptions(columns)}
          sort={sort}
          onSort={(key, dir) => {
            if (!["name", "tier", "score", "winRate", "games"].includes(key)) setFull(true);
            toggle(key, dir);
          }}
        />
        <div className="search-box ml-auto w-48">
          <SearchField value={search} onChange={setSearch} placeholder="Search champion..." />
        </div>
        <button
          className="column-switch"
          aria-pressed={full}
          onClick={() => {
            if (
              full &&
              !["score", "games", "winRate", "pickRate", "tier", "name", "kda"].includes(sort.key)
            )
              toggle("score");
            setFull(!full);
          }}
        >
          {full ? "Compact" : "Full stats"}
        </button>
      </div>
      <div className="text-xs text-lol-text">
        <span className="rate-key" />
        50% win rate
        {full && previous && baseline && (
          <span> · Change vs. patch {formatPatch(previous)} in percentage points</span>
        )}
      </div>
      {visible.size === 0 && (role || search) && (
        <button
          className="text-lol-gold"
          onClick={() => {
            setSearch("");
            setRole(null);
          }}
        >
          Clear filters
        </button>
      )}
      <StatBoard
        columns={shown}
        minWidth={full ? 1040 : 760}
        rows={ordered}
        visibleRows={visible}
        rowKey={(c) => c.champion_id}
        onRowClick={(c) => onSelectChampion(c.champion_id)}
        sort={sort}
        onSort={toggle}
        empty={role ? `No ${role} champions match` : "No champions found"}
        sticky="page"
        topScroll
        footnote={CHAMPIONS_FOOTNOTE}
      />
    </div>
  );
}
