// What a /totals/ call can ask for. Kept free of Deno and network calls so
// test/data-api.test.mts can import it, and hold the call builder on
// /data/api/ to the same tables.

export const MAX_ROWS = 1000;

const COMBAT = ["kills", "deaths", "assists", "damage"];

// `keys` is each view's unique key within one patch and queue: what pages are
// ordered by, and what can be filtered on
export const TABLES: Record<string, { view: string; keys: string[]; columns: string[] }> = {
  champions: {
    view: "champion_stats",
    keys: ["champion_id"],
    columns: ["games", "wins", ...COMBAT, "damage_taken", "heal", "gold", "pentas"],
  },
  augments: {
    view: "augment_totals",
    keys: ["augment_id"],
    columns: ["picks", "wins", ...COMBAT],
  },
  "champion-augments": {
    view: "augment_stats",
    keys: ["augment_id", "champion_id"],
    columns: ["picks", "wins", ...COMBAT],
  },
  "champion-items": {
    view: "item_stats",
    keys: ["champion_id", "item_id"],
    columns: ["picks", "wins"],
  },
  matchups: {
    view: "champion_matchups",
    keys: ["champion_id", "opponent_id"],
    columns: ["games", "wins"],
  },
};

export interface TotalsQuery {
  view: string;
  keys: string[];
  columns: string[];
  patch: string;
  filters: [string, number][];
  offset: number;
  limit: number;
}

const whole = (text: string, min: number, max: number) =>
  /^\d{1,7}$/.test(text) && Number(text) >= min && Number(text) <= max ? Number(text) : null;

export function parseTotals(
  name: string,
  params: URLSearchParams,
): TotalsQuery | { error: string } {
  const table = TABLES[name];
  const all = ["patch", "queue_id", ...table.keys, ...table.columns];
  const known = ["patch", "columns", "limit", "offset", ...table.keys];
  for (const param of new Set(params.keys())) {
    // A misspelled filter that was quietly ignored would look like it worked
    if (!known.includes(param)) {
      return { error: `"${param}" isn't an option for ${name}. Use: ${known.join(", ")}` };
    }
    if (params.getAll(param).length > 1) return { error: `Send "${param}" once` };
  }

  const patch = params.get("patch") ?? "";
  if (!/^\d{1,4}\.\d{1,4}$/.test(patch)) {
    return { error: "Add a patch, for example ?patch=26.24" };
  }

  let columns = all;
  if (params.has("columns")) {
    columns = [...new Set(params.get("columns")!.split(","))];
    const unknown = columns.find((c) => !all.includes(c));
    if (unknown !== undefined) {
      return { error: `"${unknown}" isn't a column of ${name}. Columns: ${all.join(", ")}` };
    }
  }

  const filters: [string, number][] = [];
  for (const key of table.keys) {
    if (!params.has(key)) continue;
    const id = whole(params.get(key)!, 0, 9_999_999);
    if (id === null) return { error: `${key} must be a number` };
    filters.push([key, id]);
  }

  const offset = whole(params.get("offset") ?? "0", 0, 1_000_000);
  if (offset === null) return { error: "offset must be a whole number" };
  const limit = whole(params.get("limit") ?? String(MAX_ROWS), 1, MAX_ROWS);
  if (limit === null) return { error: `limit must be 1 to ${MAX_ROWS}` };
  return { view: table.view, keys: table.keys, columns, patch, filters, offset, limit };
}
