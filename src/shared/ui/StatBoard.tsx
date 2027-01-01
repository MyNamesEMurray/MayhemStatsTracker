import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PANEL } from "./primitives";
import SortHeader, { type SortDir, type SortState } from "./SortHeader";
import SortControl, { type SortOption } from "./SortControl";
import {
  cacheRosterCells,
  sortOptions,
  sortRows,
  type BoardColumn,
  type CardArea,
} from "./boardSort";

// The tier list, once.
//
// The desktop app and mayhemstats.com each had their own champions board and
// their own augments board: four files, about 1,200 lines, drawing the same
// two tables from the same numbers with the same scoring. They had drifted in
// ways nobody chose. The app carried Kills, Deaths, Assists and Gold columns
// the site did not; the site collapsed to cards on a narrow window and the
// app did not, so running the app in a half-width window beside a game - the
// way a second-screen tool actually gets used - gave a squeezed table.
//
// A board is a list of columns now. Each column says how to draw a cell, what
// to sort it by, and where it lands when the table becomes cards. Everything
// that was written twice - the sort comparator, the header row, the card
// breakpoint, the empty state - is here or in boardSort.ts beside it.

// Under 701px the table is cards and the page scrolls; above, a board too wide
// to fit scrolls inside a panel that stops short of the window's height.
// --board-chrome is whatever sits above the board that the host's header
// height does not already cover.
const PANEL_SCROLL =
  "overflow-x-auto min-[701px]:overflow-auto min-[701px]:max-h-[calc(100vh-var(--site-header-h,0px)-var(--board-chrome,2rem))]";

const TH = "px-3 py-[9px] text-left text-[11px] font-medium uppercase tracking-[.08em] select-none";

export default function StatBoard<Row, K extends string>({
  columns,
  rows,
  visibleRows,
  rowKey,
  onRowClick,
  isExpanded,
  sort,
  onSort,
  empty,
  onReset,
  minWidth = 1000,
  sticky,
  fitsFrom = "lg",
  topScroll,
  pinnedRows,
  renderAfterRow,
  footnote,
  rowClass,
}: {
  columns: BoardColumn<Row, K>[];
  rows: Row[];
  // Keep a bounded roster mounted during text search so clearing it reuses the cells.
  visibleRows?: ReadonlySet<Row>;
  rowKey: (row: Row) => string | number;
  isExpanded?: (row: Row) => boolean;
  onRowClick?: (row: Row) => void;
  sort: SortState<K>;
  onSort: (key: K, naturalDir?: SortDir) => void;
  empty: ReactNode;
  onReset?: () => void;
  // What the table needs before it is worth scrolling sideways instead of
  // squeezing. Under it the panel scrolls; under 700px the cards take over.
  minWidth?: number;
  // Freeze the header row under the site's own frozen header while the page
  // scrolls. Off by default: the desktop app lays its boards out differently.
  sticky?: "page";
  // The window width from which the table fits without scrolling sideways, so
  // the panel can clip instead of scroll and the header can stick to the page.
  // Narrower, it scrolls sideways and the header does not freeze.
  fitsFrom?: "lg" | "xl";
  // A second horizontal scrollbar above the table, shown only while the table
  // is actually scrolling sideways, so it need not be found 50 rows down.
  topScroll?: boolean;
  // Rows held at the top, frozen under the header with it. They are drawn
  // outside `rows`, so the caller leaves them out of that list. Index -1 is
  // what their cells' render() gets, since they have no rank.
  pinnedRows?: Row[];
  // An expanded row's contents, drawn as a full-width row underneath
  renderAfterRow?: (row: Row) => ReactNode;
  footnote?: ReactNode;
  rowClass?: (row: Row) => string;
}) {
  const mainRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  // Width of the scrolling content while the panel scrolls sideways, else 0
  const [overflowW, setOverflowW] = useState(0);
  useEffect(() => {
    const el = mainRef.current;
    if (!topScroll || !el) return;
    const measure = () => {
      const scrolls = ["auto", "scroll"].includes(getComputedStyle(el).overflowX);
      setOverflowW(scrolls && el.scrollWidth > el.clientWidth + 1 ? el.scrollWidth : 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [topScroll, rows.length, columns.length]);
  // Either bar moves the other; setting a value it already has fires no event,
  // so the two cannot ping-pong
  const follow = (from: HTMLDivElement | null, to: HTMLDivElement | null) => {
    if (from && to && to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
  };

  // Searchable rosters stay mounted. Their rank changes while typing, but
  // every other cell (including the icon and meter) depends only on its row.
  const roster = visibleRows ? rows : null;
  const displayColumns = useMemo(
    () => (roster ? cacheRosterCells(roster, columns) : columns),
    [columns, roster],
  );
  const cells = (row: Row, i: number) =>
    displayColumns.map((c, ci) => (
      <td
        key={ci}
        role="cell"
        // The card layout reads these two rather than counting columns. The
        // CSS it replaced keyed off nth-child, so inserting a column silently
        // relabelled every figure after it.
        data-area={c.area ?? "stat"}
        data-label={(c.area ?? "stat") === "stat" ? (c.cardLabel ?? c.label) : undefined}
        className={`px-3 py-[9px] ${roster ? (c.width ?? "") : ""} ${c.cellClass ?? ""} ${c.detail ? "board-detail" : ""} ${
          c.align === "right" ? "min-[701px]:text-right" : ""
        }`}
      >
        {isExpanded && c.area === "name" ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="text-lol-gold p-1"
              aria-label={"Details for " + String(c.sortValue?.(row))}
              aria-expanded={isExpanded(row)}
              aria-controls={isExpanded(row) ? "augment-details-" + rowKey(row) : undefined}
            >
              {isExpanded(row) ? "▾" : "▸"}
            </button>
            {c.render(row, i)}
          </div>
        ) : (
          c.render(row, i)
        )}
      </td>
    ));

  const noResults = (visibleRows?.size ?? rows.length) === 0;
  const ranks = visibleRows && new Map(Array.from(visibleRows, (row, i) => [row, i]));
  const hasRank = columns.some((c) => c.area === "rank");
  const sortProps = { sort, onSort, thClass: TH };

  return (
    <>
      {topScroll && !noResults && overflowW > 0 && (
        <div
          ref={topRef}
          onScroll={() => follow(topRef.current, mainRef.current)}
          aria-hidden="true"
          className={`overflow-x-auto overflow-y-hidden min-h-[14px] ${
            sticky === "page"
              ? "sticky z-10 top-[calc(var(--site-header-h,0px)-1px+var(--board-top-inset,0px))]"
              : ""
          }`}
        >
          <div style={{ width: overflowW, height: 1 }} />
        </div>
      )}
      <div
        ref={mainRef}
        onScroll={() => follow(mainRef.current, topRef.current)}
        className={`${PANEL} ${
          sticky === "page"
            ? // Clipping instead of scrolling is what lets the header stick to
              // the page, so it only applies once the table fits unscrolled.
              // Narrower, the table scrolls inside a panel of its own height,
              // so the header sticks to that instead of scrolling away.
              fitsFrom === "xl"
              ? `${PANEL_SCROLL} min-[1700px]:overflow-y-visible min-[1700px]:overflow-x-clip min-[1700px]:max-h-none`
              : `${PANEL_SCROLL} min-[1100px]:overflow-y-visible min-[1100px]:overflow-x-clip min-[1100px]:max-h-none`
            : "overflow-x-auto"
        }`}
      >
        <table
          hidden={noResults && !pinnedRows?.length}
          role="table"
          data-roster={roster ? "" : undefined}
          data-sticky={sticky}
          data-fits={fitsFrom}
          className="stat-board table-fixed w-full border-collapse"
          style={{ minWidth: `${minWidth}px` }}
          data-rank={hasRank ? "yes" : "no"}
        >
          <thead role="rowgroup" className="bg-lol-dark/50">
            <tr role="row">
              {columns.map((c, i) =>
                c.key == null ? (
                  <th
                    role="columnheader"
                    key={i}
                    className={`${TH} text-lol-text ${c.align === "right" ? "!text-right" : ""} ${c.width ?? ""} ${
                      c.detail ? "board-detail" : ""
                    }`}
                  >
                    {c.label}
                  </th>
                ) : (
                  <SortHeader
                    key={i}
                    label={
                      c.shortLabel ? (
                        <>
                          <span className="max-[1199px]:hidden">{c.label}</span>
                          <span className="min-[1200px]:hidden">{c.shortLabel}</span>
                        </>
                      ) : (
                        c.label
                      )
                    }
                    field={c.key}
                    naturalDir={c.naturalDir}
                    title={c.headerTitle}
                    className={`${c.width ?? ""} ${c.detail ? "board-detail" : ""}`}
                    align={c.align}
                    {...sortProps}
                  />
                ),
              )}
            </tr>
            {/* Pinned rows live in the header so they freeze with it. The
                header is hidden in the card layout, so the tbody carries a copy
                that only shows there. */}
            {pinnedRows?.map((row) => (
              <tr key={`pin-${rowKey(row)}`} className="board-pinned">
                {cells(row, -1)}
              </tr>
            ))}
          </thead>
          <tbody role="rowgroup">
            {pinnedRows?.map((row) => (
              <tr
                key={`pincard-${rowKey(row)}`}
                className="board-pinned-card group border-t border-lol-border/50"
              >
                {cells(row, -1)}
              </tr>
            ))}
            {rows.map((row, i) => (
              <Fragment key={rowKey(row)}>
                <tr
                  role="row"
                  hidden={visibleRows && !visibleRows.has(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`group border-t border-lol-border/50 transition-colors ${
                    onRowClick ? "hover:bg-lol-card-hover cursor-pointer" : ""
                  } ${rowClass?.(row) ?? ""}`}
                >
                  {cells(row, ranks?.get(row) ?? i)}
                </tr>
                {(!visibleRows || visibleRows.has(row)) && renderAfterRow?.(row)}
              </Fragment>
            ))}
          </tbody>
        </table>
        {noResults && (
          <div className="py-8 px-4 text-center text-sm text-lol-text">
            <div role="status">{empty}</div>
            {onReset && (
              <button
                type="button"
                className="mt-2 px-3 py-2 rounded-md bg-lol-dark text-lol-gold hover:text-lol-gold-light"
                onClick={onReset}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </div>
      {!noResults && footnote && <p className="text-xs text-lol-text/70">{footnote}</p>}
    </>
  );
}

export { SortControl, sortOptions, sortRows };
export type { SortOption, BoardColumn, CardArea };
