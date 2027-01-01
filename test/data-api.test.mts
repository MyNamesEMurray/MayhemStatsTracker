import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTotals, TABLES } from "../supabase/functions/data-api/query.ts";
// @ts-expect-error a plain script the page loads as is
import * as builder from "../website/public/data/api/builder.js";

const parse = (table: string, query: string) => parseTotals(table, new URLSearchParams(query));
const errorFor = (query: string) => {
  const parsed = parse("champions", query);
  return "error" in parsed ? parsed.error : null;
};

describe("parseTotals", () => {
  it("returns every column when none are named", () => {
    const parsed = parse("matchups", "patch=26.24");
    assert.ok(!("error" in parsed));
    assert.deepEqual(parsed.columns, [
      "patch",
      "queue_id",
      "champion_id",
      "opponent_id",
      "games",
      "wins",
    ]);
    assert.equal(parsed.limit, 1000);
  });

  it("keeps the order columns were asked for in", () => {
    const parsed = parse("champions", "patch=26.24&columns=wins,champion_id,wins&champion_id=103");
    assert.ok(!("error" in parsed));
    assert.deepEqual(parsed.columns, ["wins", "champion_id"]);
    assert.deepEqual(parsed.filters, [["champion_id", 103]]);
  });

  it("only ever names known columns", () => {
    for (const columns of ["", "*", "games,contributor_token", "games:wins", "count()", "a.b"]) {
      assert.match(
        errorFor(`patch=26.24&columns=${encodeURIComponent(columns)}`)!,
        /isn't a column/,
      );
    }
  });

  it("says so rather than ignoring an option it doesn't know", () => {
    assert.match(errorFor("patch=26.24&champion=103")!, /"champion" isn't an option/);
    assert.match(errorFor("patch=26.24&augment_id=1")!, /isn't an option/);
    assert.match(errorFor("patch=26.24&patch=26.23")!, /once/);
  });

  it("checks the numbers", () => {
    assert.match(errorFor("")!, /patch/);
    assert.match(errorFor("patch=26.24)")!, /patch/);
    for (const bad of ["limit=0", "limit=1001", "limit=1e2", "offset=-1", "champion_id=eq.1"]) {
      assert.ok(errorFor(`patch=26.24&${bad}`), bad);
    }
  });
});

describe("the call builder", () => {
  it("has the same tables as the API", () => {
    const shape = (tables: any) =>
      Object.fromEntries(
        Object.entries<any>(tables).map(([name, { view, keys, columns }]) => [
          name,
          { view, keys, columns },
        ]),
      );
    assert.deepEqual(shape(builder.TABLES), shape(TABLES));
  });

  it("only writes calls the API accepts", () => {
    for (const table of Object.keys(TABLES)) {
      const all = builder.columnsOf(table);
      for (const columns of [all, [...all].reverse(), all.slice(-1)]) {
        const champion = TABLES[table].keys.includes("champion_id") ? "103" : "";
        const url = new URL(builder.callUrl({ table, patch: "26.24", champion, columns }));
        const parsed = parseTotals(url.pathname.split("/").pop()!, url.searchParams);
        assert.ok(!("error" in parsed), JSON.stringify(parsed));
        assert.deepEqual(parsed.columns, columns);
      }
    }
  });
});

it("distinguishes unknown preview counts from confirmed single pages", () => {
  assert.equal(builder.previewTotal(null), null);
  assert.equal(builder.previewTotal("0-4/*"), null);
  assert.equal(builder.previewTotal("*/0"), 0);
  assert.equal(builder.previewTotal("0-4/1001"), 1001);
});
