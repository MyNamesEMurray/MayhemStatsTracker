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
import { championSlug } from "../lib/slug";

export default function ChampionsTable({
  rows,
  filters,
  totalSlots,
  championData,
  onSelectChampion,
}: {
  rows: ChampionStatRow[];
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

  const columns = useMemo(
    () =>
      championColumns({
        tiers,
        totalSlots,
        name: (id) => getChampionName(championData, id),
        // The site links every champion name, so a row is shareable and a
        // crawler has something to follow. The app has no URLs to link to.
        href: (id) => `/champion/${championSlug(getChampionName(championData, id))}/`,
      }),
    [tiers, totalSlots, championData],
  );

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
      : columns.filter((c) => !c.detail && c.key !== "gold" && c.key !== "damage");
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
        minWidth={full ? 1000 : 760}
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
