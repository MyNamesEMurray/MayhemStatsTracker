import { test } from "node:test";
import assert from "node:assert/strict";
import { dailySeries } from "../src/shared/communityImpact.ts";

test("no community data is distinct from a fortnight with zero games", () => {
  assert.deepEqual(dailySeries([]), []);
});
test("daily series spans exactly fourteen UTC dates, including leap day and gaps", () => {
  const days = dailySeries([
    { day: "2024-02-16", games: 4 },
    { day: "2024-02-29", games: 18, imported_games: 12 },
    { day: "2024-03-01", games: 2 },
  ]);
  assert.equal(days.length, 14);
  assert.equal(days[0].day, "2024-02-17");
  assert.deepEqual(days[11], { day: "2024-02-28", end: "2024-02-28", games: 0, imported: 0 });
  assert.equal(days[12].imported, 12);
  assert.equal(days[12].games, 18);
  assert.equal(days[13].imported, 0);
  assert.equal(
    days.reduce((sum, row) => sum + row.games, 0),
    20,
  );
});
