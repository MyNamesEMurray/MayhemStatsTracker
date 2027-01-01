import type { ReactNode } from "react";
import { useSort, type SortDir, type SortState } from "./sortState";

// The sortable column header itself. The state it drives lives in
// sortState.ts, and is re-exported here so the call sites that have always
// imported both from this file keep working.
export { useSort };
export type { SortDir, SortState };

const TH_BASE =
  "px-3 py-[9px] text-left text-[11px] font-medium uppercase tracking-[.08em] select-none";

export default function SortHeader<K extends string>({
  label,
  field,
  sort,
  onSort,
  naturalDir = "desc",
  className,
  title,
  thClass = TH_BASE,
  compact = false,
  align,
}: {
  label: ReactNode;
  field: K;
  sort: SortState<K>;
  onSort: (key: K, naturalDir?: SortDir) => void;
  // Which way this column sorts on first click. Names read best A→Z; every
  // number here reads best biggest-first.
  naturalDir?: SortDir;
  className?: string;
  title?: string;
  // Tables with their own header metrics (the champion page's narrow panels)
  // pass their own base classes
  thClass?: string;
  // Compact panels constrain the label while keeping the chevron visible.
  compact?: boolean;
  // Right-align the label and arrow over right-aligned figures
  align?: "right";
}) {
  const active = sort.key === field;
  return (
    <th
      role="columnheader"
      // Screen readers announce the sort state from the header itself
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`${thClass} ${active ? "text-lol-gold" : "text-lol-text"} ${className ?? ""} ${align === "right" ? "!text-right" : ""}`}
      title={title}
    >
      {/* A button rather than a click handler on the th: sorting a table has
          to be reachable by keyboard, and this is the element that says so */}
      <button
        type="button"
        onClick={() => onSort(field, naturalDir)}
        className={`flex items-center gap-1 w-full ${align === "right" ? "flex-row-reverse text-right" : "text-left"} cursor-pointer ${
          compact ? "min-w-0 overflow-hidden" : "whitespace-nowrap"
        } ${active ? "text-lol-gold" : "hover:text-lol-gold"}`}
      >
        <span className={compact ? "truncate" : ""}>{label}</span>
        {active && <SortChevron dir={sort.dir} />}
      </button>
    </th>
  );
}

export function SortChevron({ dir, size = 10 }: { dir: SortDir; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 12 12"
      className="shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={dir === "desc" ? "M2 4 L6 8 L10 4" : "M2 8 L6 4 L10 8"} />
    </svg>
  );
}
