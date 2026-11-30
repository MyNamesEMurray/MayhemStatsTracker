import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fetchCommunityOrigin, loadCommunityImpact } from "../src/shared/communityImpact.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function respond(byView: Record<string, unknown[] | number>) {
  globalThis.fetch = (async (url: string) => {
    const view = String(url).split("/rest/v1/")[1].split("?")[0];
    const body = byView[view] ?? [];
    if (typeof body === "number") return new Response("{}", { status: body });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}

describe("community origin", () => {
  it("reads the split between imported and player-contributed games", async () => {
    const row = {
      imported_games: 140,
      organic_contributors: 4,
      new_organic_contributors_30d: 1,
      organic_median_games: 30,
    };
    respond({ community_origin: [row] });
    assert.deepEqual(await fetchCommunityOrigin(), row);
  });

  it("is null when the view is missing, so the page still loads", async () => {
    respond({ community_origin: 404 });
    assert.equal(await fetchCommunityOrigin(), null);
  });

  it("does not take the whole page down when only the origin fails", async () => {
    respond({
      community_totals: [
        {
          games: 10,
          contributors: 2,
          total_seconds: 100,
          patches: 1,
          first_game_ms: 1,
          last_game_ms: 2,
        },
      ],
      community_games_per_day: [{ day: "2026-11-30", games: 10, imported_games: 7 }],
      community_origin: 500,
    });
    const data = await loadCommunityImpact();
    assert.equal(data.origin, null);
    assert.equal(data.totals.games, 10);
    assert.equal(data.perDay[0].imported_games, 7);
  });
});
