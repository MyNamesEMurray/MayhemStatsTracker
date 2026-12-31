// The account side of mayhemstats.com/data/: sign-in, terms, API keys, data
// requests, and the maintainer's review of them. The data itself is served by
// data-api, which takes an API key instead of a session.
//
// Visitors sign in with GitHub through Supabase Auth and send their access
// token here. The maintainer is whoever's GitHub id is in admin_config under
// data_admin_github_id; there is no separate review link to leak or expire.
import { createClient } from "npm:@supabase/supabase-js@2";
import { decisionEmail, requestEmail, type GitHubProfile, type GitHubRepo } from "./email.ts";
import { githubIdentity, parseRequest, TERMS_VERSION, UUID_RE } from "./validate.ts";

import { hourlyCalls } from "./usage.ts";

const MAX_REQUESTS_PER_DAY = 5;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS },
  });
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// To the maintainer when `to` is null. A failure is logged and swallowed: what
// the email is about is already saved, and shows on the portal either way.
async function sendEmail(
  supabase: any,
  to: string | null,
  { subject, html }: { subject: string; html: string },
): Promise<boolean> {
  try {
    const cfg = await supabase
      .from("admin_config")
      .select("key, value")
      .in("key", ["notify_email", "digest_from", "resend_api_key", "data_reply_to"]);
    const conf = new Map<string, string>((cfg.data ?? []).map((r: any) => [r.key, r.value]));
    const recipient = to ?? conf.get("notify_email");
    if (!conf.get("resend_api_key") || !recipient) return false;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${conf.get("resend_api_key")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: conf.get("digest_from") ?? "MayhemStats <onboarding@resend.dev>",
        to: [recipient],
        // Undefined is left out of the JSON, and replies go to the sender
        reply_to: to ? conf.get("data_reply_to") : undefined,
        subject,
        html,
      }),
    });
    if (!res.ok) console.error(`email: resend error ${res.status}`);
    return res.ok;
  } catch (err) {
    console.error("email failed", err);
    return false;
  }
}

// Tells whoever asked what was decided
async function emailDecision(supabase: any, id: string) {
  const { data: request } = await supabase
    .from("data_requests")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!request) return;
  const { data } = await supabase.auth.admin.getUserById(request.user_id);
  if (!data?.user?.email) return;
  await sendEmail(supabase, data.user.email, decisionEmail(request));
}

// What GitHub shows anyone about an account, looked up by id so that a renamed
// account is still the right one. GitHub limits calls without a login by IP
// address, which edge functions share, so coming back empty is normal and the
// email says so.
async function githubProfile(
  id: string,
): Promise<{ profile: GitHubProfile | null; repos: GitHubRepo[] }> {
  const get = async (path: string) => {
    const res = await fetch(`https://api.github.com/${path}`, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "MayhemStats" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  try {
    const profile = await get(`user/${id}`);
    const repos = await get(
      `users/${encodeURIComponent(profile.login)}/repos?sort=pushed&per_page=3`,
    ).catch(() => []);
    return { profile, repos };
  } catch (err) {
    console.error("github profile", err);
    return { profile: null, repos: [] };
  }
}

// One email per person whose hour is up. A request is marked only once its
// email is away, so a failure is tried again on the next run.
async function sendDigests(supabase: any): Promise<number> {
  const due = await supabase.rpc("data_digest_due");
  if (due.error) throw due.error;
  let sent = 0;
  for (const userId of new Set<string>(due.data.map((r: any) => r.user_id))) {
    const requests = due.data.filter((r: any) => r.user_id === userId);
    const [account, past] = await Promise.all([
      supabase
        .from("data_accounts")
        .select("github_id, github_login")
        .eq("user_id", userId)
        .single(),
      supabase
        .from("data_requests")
        .select("status")
        .eq("user_id", userId)
        .neq("status", "pending"),
    ]);
    if (account.error) {
      console.error("digest account", account.error);
      continue;
    }
    const github = { id: account.data.github_id, login: account.data.github_login };
    const found = await githubProfile(github.id);
    const email = requestEmail({ github, ...found, requests, past: past.data ?? [] });
    if (!(await sendEmail(supabase, null, email))) continue;
    const upd = await supabase
      .from("data_requests")
      .update({ notified_at: new Date().toISOString() })
      .in(
        "id",
        requests.map((r: any) => r.id),
      );
    if (upd.error) console.error("digest mark", upd.error);
    sent++;
  }
  return sent;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const failed = (what: string, error: any) => {
    console.error(what, error);
    return json({ error: "Something went wrong. Try again in a minute." }, 500);
  };

  // From cron, by way of invoke_data_digest()
  if (body?.action === "send_digests") {
    const cron = await supabase
      .from("admin_config")
      .select("value")
      .eq("key", "cron_secret")
      .maybeSingle();
    if (!cron.data?.value || body.cronSecret !== cron.data.value) {
      return json({ error: "Not allowed." }, 403);
    }
    try {
      return json({ sent: await sendDigests(supabase) });
    } catch (err) {
      return failed("digest", err);
    }
  }

  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1] ?? "";
  const auth = await supabase.auth.getUser(token);
  if (auth.error || !auth.data?.user) return json({ error: "Sign in again." }, 401);
  const userId = auth.data.user.id;
  const github = githubIdentity(auth.data.user);
  if (!github) return json({ error: "Sign in with GitHub to use the portal." }, 403);

  const [admin, block] = await Promise.all([
    supabase.from("admin_config").select("value").eq("key", "data_admin_github_id").maybeSingle(),
    supabase.from("data_blocks").select("github_id").eq("github_id", github.id).maybeSingle(),
  ]);
  if (admin.error || block.error) return failed("lookup", admin.error ?? block.error);
  const isAdmin = admin.data?.value === github.id;

  const action = body?.action;

  // Works while blocked: deleting your data is not a privilege to take away.
  // The block itself is keyed on the GitHub id and outlives the account.
  if (action === "delete_account") {
    const del = await supabase.auth.admin.deleteUser(userId);
    return del.error ? failed("delete account", del.error) : json({ ok: true });
  }
  if (block.data) return json({ error: "This account can't use the data portal." }, 403);

  const account = await supabase
    .from("data_accounts")
    .upsert(
      { user_id: userId, github_id: github.id, github_login: github.login },
      { onConflict: "user_id" },
    )
    .select("terms_version")
    .single();
  if (account.error) return failed("account", account.error);
  const agreed = account.data.terms_version === TERMS_VERSION;

  if (action === "me") {
    // Bound the rolling window once so concurrent calls cannot move the page boundary.
    const now = Date.now();
    const usagePage = (offset: number) =>
      supabase
        .from("data_usage")
        .select("at", { count: "exact" })
        .eq("user_id", userId)
        .gt("at", new Date(now - 86400000).toISOString())
        .lte("at", new Date(now).toISOString())
        .order("at", { ascending: false })
        .range(offset, offset + 999);
    const [access, key, requests, usage] = await Promise.all([
      supabase.rpc("data_has_access", { p_user: userId }),
      supabase
        .from("data_keys")
        .select("key_hint, created_at")
        .eq("user_id", userId)
        .is("revoked_at", null)
        .maybeSingle(),
      supabase
        .from("data_requests")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50),
      usagePage(0),
    ]);
    const error = access.error ?? key.error ?? requests.error ?? usage.error;
    if (error) return failed("me", error);
    const calls = usage.data ?? [];
    // The account limit is 2,000 calls and PostgREST normally caps reads at 1,000.
    if (calls.length < (usage.count ?? 0)) {
      const more = await usagePage(calls.length);
      if (more.data) calls.push(...more.data);
    }
    return json({
      login: github.login,
      admin: isAdmin,
      agreed,
      terms_version: TERMS_VERSION,
      access: access.data,
      key: key.data,
      requests: requests.data,
      calls_today: usage.count ?? 0,
      hourly_calls: hourlyCalls(calls, usage.count, now),
    });
  }

  if (action === "accept_terms") {
    // The version they were shown, so nobody agrees to terms that changed
    // while the page was open
    if (body?.version !== TERMS_VERSION) {
      return json({ error: "The terms have changed. Reload the page to read them." }, 409);
    }
    const upd = await supabase
      .from("data_accounts")
      .update({ terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString() })
      .eq("user_id", userId);
    return upd.error ? failed("terms", upd.error) : json({ ok: true });
  }

  if (action === "revoke_key") {
    const upd = await supabase
      .from("data_keys")
      .update({ revoked_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("revoked_at", null);
    return upd.error ? failed("revoke key", upd.error) : json({ ok: true });
  }

  if (action === "cancel_request") {
    if (!UUID_RE.test(String(body?.id))) return json({ error: "bad id" }, 400);
    const upd = await supabase
      .from("data_requests")
      .update({ status: "cancelled" })
      .eq("id", body.id)
      .eq("user_id", userId)
      .eq("status", "pending");
    return upd.error ? failed("cancel", upd.error) : json({ ok: true });
  }

  if (action === "create_key" || action === "request") {
    if (!agreed) return json({ error: "Agree to the data terms first." }, 403);
  }

  if (action === "create_key") {
    const access = await supabase.rpc("data_has_access", { p_user: userId });
    if (access.error) return failed("access", access.error);
    if (!access.data) return json({ error: "Your API key request isn't approved yet." }, 403);
    const key = `mhs_${hex(crypto.getRandomValues(new Uint8Array(32)))}`;
    const hash = hex(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))),
    );
    const made = await supabase.rpc("data_key_create", {
      p_user: userId,
      p_hash: hash,
      p_hint: key.slice(-4),
    });
    return made.error ? failed("create key", made.error) : json({ key });
  }

  if (action === "request") {
    const parsed = parseRequest(body);
    if ("error" in parsed) return json({ error: parsed.error }, 400);
    const recent = await supabase
      .from("data_requests")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .gt("created_at", new Date(Date.now() - 86_400_000).toISOString());
    if (recent.error) return failed("request count", recent.error);
    if ((recent.count ?? 0) >= MAX_REQUESTS_PER_DAY) {
      return json({ error: "That's the limit for today. Try again tomorrow." }, 429);
    }
    const ins = await supabase.from("data_requests").insert({ user_id: userId, ...parsed.request });
    // data_requests_one_pending
    if (ins.error?.code === "23505") {
      return json({ error: "You already have a request waiting for review." }, 409);
    }
    if (ins.error) return failed("request", ins.error);
    // The maintainer hears about it from sendDigests()
    return json({ ok: true });
  }

  // -------------------------------------------------------------------------
  // The maintainer's side
  // -------------------------------------------------------------------------
  if (action === "review_list" || action === "review_decide" || action === "review_block") {
    if (!isAdmin) return json({ error: "Not allowed." }, 403);

    if (action === "review_list") {
      const list = await supabase
        .from("data_requests")
        .select("*, account:data_accounts(github_login, github_id)")
        .in("status", ["pending", "approved"])
        // Waiting ones first
        .order("status", { ascending: false })
        .order("created_at", { ascending: true })
        .limit(500);
      return list.error ? failed("review list", list.error) : json({ requests: list.data });
    }

    if (action === "review_block") {
      const target = String(body?.github_id ?? "");
      if (!/^\d+$/.test(target) || target === github.id) return json({ error: "bad account" }, 400);
      const ins = await supabase.from("data_blocks").upsert({ github_id: target });
      return ins.error ? failed("block", ins.error) : json({ ok: true });
    }

    if (!UUID_RE.test(String(body?.id))) return json({ error: "bad id" }, 400);
    const count = body?.count ?? null;
    if (count !== null && (!Number.isInteger(count) || count < 1)) {
      return json({ error: "bad count" }, 400);
    }
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 1000) : "";
    const done = await supabase.rpc("data_request_decide", {
      p_request: body.id,
      p_decision: String(body?.decision),
      p_note: note || null,
      p_count: count,
    });
    if (done.error) return failed("decide", done.error);
    if (done.data !== "ok") return json({ error: done.data }, 409);
    await emailDecision(supabase, body.id);
    return json({ ok: true });
  }

  return json({ error: "bad action" }, 400);
});
