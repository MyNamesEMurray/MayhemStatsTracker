import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decisionEmail,
  requestEmail,
  thingsToCheck,
} from "../supabase/functions/data-portal/email.ts";

const NOW = Date.parse("2026-12-31T00:00:00Z");
const profile = {
  login: "octocat",
  name: "The Octocat",
  avatar_url: "https://avatars.githubusercontent.com/u/42",
  bio: "Hello",
  company: null,
  location: "Lisbon",
  blog: "",
  created_at: "2015-01-01T00:00:00Z",
  public_repos: 12,
  followers: 3,
};
const key = {
  kind: "key",
  use_type: null,
  project_name: "API key",
  project_url: null,
  purpose: "Just curious",
  patches: [],
  champion_id: null,
  record_count: null,
  created_at: "2026-12-31T18:37:00Z",
  notified_at: null,
};
const base = {
  github: { id: "42", login: "octocat" },
  profile,
  repos: [],
  requests: [key],
  past: [],
};

describe("requestEmail", () => {
  it("escapes everything a stranger can write", () => {
    const bad = `<img src=x onerror="alert(1)">`;
    const { html } = requestEmail({
      github: { id: "42", login: bad },
      profile: {
        ...profile,
        name: bad,
        bio: bad,
        location: bad,
        company: bad,
        blog: bad,
        avatar_url: bad,
      },
      repos: [{ name: bad, description: bad, language: bad, stargazers_count: 1 }],
      requests: [{ ...key, kind: "custom", purpose: bad, project_name: bad, project_url: bad }],
      past: [],
    });
    assert.ok(!html.includes("<img src=x"));
    assert.ok(!html.includes(`onerror="`));
  });

  it("still sends what it knows when GitHub doesn't answer", () => {
    const { subject, html } = requestEmail({ ...base, profile: null });
    assert.equal(subject, "octocat requested: API KEY");
    assert.match(html, /Just curious/);
    assert.match(html, /didn't send the rest/);
  });

  it("puts everything one person asked for in one email", () => {
    const matches = { ...key, kind: "matches", record_count: 500, patches: ["26.24"] };
    const { subject, html } = requestEmail({
      ...base,
      requests: [key, { ...matches, purpose: "For a study" }],
    });
    assert.equal(subject, "octocat requested: API KEY + MATCH RECORDS");
    assert.match(html, /Just curious[\s\S]*For a study/);
    assert.match(html, /Review all 2 requests/);
  });

  it("replaces an earlier email when something in it is still waiting", () => {
    const waiting = { ...key, notified_at: "2026-12-31T19:40:00Z" };
    const later = {
      ...key,
      kind: "custom",
      project_name: "Study",
      created_at: "2026-07-01T04:05:00Z",
    };
    const { subject, html } = requestEmail({ ...base, requests: [waiting, later] });
    assert.equal(subject, "Updated: octocat requested: API KEY + OTHER DATA");
    assert.match(html, /replaces the earlier email/);
    assert.match(html, /12-31-2026 at 1:37 PM EST · still waiting/);
    assert.match(html, /07-01-2026 at 12:05 AM EDT</);
    assert.ok(!requestEmail(base).html.includes("still waiting"));
  });

  it("writes dates month first", () => {
    assert.match(requestEmail(base).html, /01-01-2015 \(/);
  });

  it("sums up what they asked for before", () => {
    const past = [{ status: "approved" }, { status: "denied" }, { status: "denied" }];
    assert.match(requestEmail({ ...base, past }).html, /1 approved, 2 denied/);
    assert.match(requestEmail(base).html, /Nothing before this/);
  });
});

it("flags new and empty accounts, and leaves the rest alone", () => {
  assert.deepEqual(thingsToCheck(profile, NOW), []);
  const fresh = { ...profile, created_at: "2026-12-20T00:00:00Z", public_repos: 0, followers: 0 };
  assert.deepEqual(thingsToCheck(fresh, NOW), [
    "The account is only 11 days old",
    "No public repositories or followers",
  ]);
});

it("tells people what was decided, with the note escaped", () => {
  const approved = decisionEmail({ ...key, status: "approved", note: "<b>hi</b>" });
  assert.match(approved.subject, /approved/);
  assert.match(approved.html, /&lt;b&gt;hi/);
  const matches = {
    ...key,
    kind: "matches",
    record_count: 500,
    patches: ["26.24"],
    delivered: 480,
  };
  assert.match(
    decisionEmail({ ...matches, status: "approved", expires_at: "2027-03-31T00:00:00Z" }).html,
    /480 matches are ready, until 2027-03-31/,
  );
  assert.match(decisionEmail({ ...key, status: "revoked" }).html, /has ended/);
});
