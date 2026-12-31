import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  githubIdentity,
  parseRequest,
  TERMS_VERSION,
} from "../supabase/functions/data-portal/validate.ts";

import { hourlyCalls } from "../supabase/functions/data-portal/usage.ts";

const valid = {
  kind: "matches",
  use_type: "research",
  project_name: "Collector study",
  project_url: "https://example.com/study",
  purpose: "A course project on how The Collector affects win rate.",
  patches: ["26.24", "26.23", "26.24"],
  champion_id: 103,
  record_count: 500,
};
const errorFor = (change: Record<string, unknown>) => {
  const parsed = parseRequest({ ...valid, ...change });
  return "error" in parsed ? parsed.error : null;
};

describe("githubIdentity", () => {
  const github = {
    provider: "github",
    identity_data: { provider_id: "42", sub: "42", user_name: "octocat" },
  };

  it("reads the identity GitHub vouched for", () => {
    assert.deepEqual(githubIdentity({ identities: [github] }), { id: "42", login: "octocat" });
  });

  it("ignores user_metadata, which a user can write to themselves", () => {
    const forged = { user_metadata: { provider_id: "1", sub: "1", user_name: "admin" } };
    assert.equal(githubIdentity(forged), null);
    assert.equal(githubIdentity({ ...forged, identities: [github] })?.id, "42");
  });

  it("refuses an account made any other way", () => {
    const email = { provider: "email", identity_data: { sub: "42", user_name: "octocat" } };
    assert.equal(githubIdentity({ identities: [email] }), null);
    assert.equal(githubIdentity(null), null);
  });
});

describe("parseRequest", () => {
  it("keeps the known fields and drops the rest", () => {
    assert.deepEqual(parseRequest({ ...valid, status: "approved", user_id: "x" }), {
      request: { ...valid, patches: ["26.24", "26.23"] },
    });
  });

  it("refuses paid use", () => {
    assert.match(errorFor({ use_type: "commercial" })!, /paid/);
  });

  it("only takes web links, since the link is clickable on the review page", () => {
    assert.match(errorFor({ project_url: "javascript:alert(1)" })!, /https/);
    assert.match(errorFor({ project_url: "not a link" })!, /URL/);
    assert.equal(errorFor({ project_url: "" }), null);
  });

  it("limits what can be asked for", () => {
    for (const record_count of [0, 5001, 1.5, "500", null]) assert.ok(errorFor({ record_count }));
    for (const patches of [
      [],
      ["26.24; drop"],
      "26.24",
      ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6"],
    ])
      assert.ok(errorFor({ patches }));
    assert.ok(errorFor({ champion_id: -1 }));
    assert.ok(errorFor({ purpose: " " }));
    assert.equal(errorFor({ purpose: "Just curious" }), null);
    assert.ok(errorFor({ kind: "everything" }));
  });

  it("takes any reason for an API key, and only the reason", () => {
    const parsed = parseRequest({ ...valid, kind: "key", purpose: " Just curious " });
    assert.ok("request" in parsed);
    assert.equal(parsed.request.purpose, "Just curious");
    assert.equal(parsed.request.project_name, "API key");
    assert.equal(parsed.request.record_count, null);
    assert.ok(errorFor({ kind: "key", purpose: " " }));
  });

  it("doesn't need match fields for anything else", () => {
    const parsed = parseRequest({ ...valid, kind: "custom", patches: [], record_count: null });
    assert.ok("request" in parsed && parsed.request.record_count === null);
  });
});

it("the terms page shows the version people agree to", () => {
  const page = readFileSync(
    new URL("../website/public/data/terms/index.html", import.meta.url),
    "utf8",
  );
  assert.ok(page.includes(`Version ${TERMS_VERSION}`));
});

describe("rolling API usage", () => {
  const now = Date.UTC(2026, 11, 31, 16, 15);
  const ago = (ms: number) => ({ at: new Date(now - ms).toISOString() });
  it("groups calls by elapsed hours including the second page", () => {
    const calls = [...Array(1000).fill(ago(0)), ago(3_600_000), ago(86_399_999)];
    assert.deepEqual(hourlyCalls(calls, 1002, now), [1, ...Array(21).fill(0), 1, 1000]);
  });
  it("omits partial or invalid data", () => {
    assert.equal(hourlyCalls([], 1, now), null);
    assert.equal(hourlyCalls([ago(86_400_000)], 1, now), null);
    assert.equal(hourlyCalls([{ at: "invalid" }], 1, now), null);
    assert.deepEqual(hourlyCalls([], 0, now), Array(24).fill(0));
  });
});
