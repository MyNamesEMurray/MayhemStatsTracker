// The MayhemStats data API. Documented for its users at mayhemstats.com/data/api/.
//
//   GET /totals/<table>?patch=26.24            any approved key
//   GET /matches/<request id>?after=<match id>  the key of whoever was approved
//
// The key goes in the Authorization header, never the URL, where it would end
// up in logs. Every call is checked, rate limited and logged in one step by
// data_api_authorize().
import { createClient } from "npm:@supabase/supabase-js@2";
import { TERMS_VERSION, UUID_RE } from "../data-portal/validate.ts";
import { parseTotals, TABLES } from "./query.ts";

const QUEUE_ID_MAYHEM = 2400;
const MATCH_PAGE = 200;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...CORS,
      ...headers,
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "GET") return json({ error: "GET only" }, 405);

  const url = new URL(req.url);
  const [kind, name, ...extra] = url.pathname
    .replace(/^(\/functions\/v1)?\/data-api/, "")
    .split("/")
    .filter(Boolean);
  const isTotals = kind === "totals" && Object.hasOwn(TABLES, name ?? "");
  const isMatches = kind === "matches" && UUID_RE.test(name ?? "");
  if ((!isTotals && !isMatches) || extra.length > 0) {
    return json({ error: "Unknown endpoint. See https://mayhemstats.com/data/api/" }, 404);
  }

  // Checked before the key is, so a malformed call doesn't use up the limit
  const query = isTotals ? parseTotals(name, url.searchParams) : null;
  if (query && "error" in query) return json({ error: query.error }, 400);
  const after = url.searchParams.get("after");
  if (after !== null && !UUID_RE.test(after))
    return json({ error: "after must be a match_id" }, 400);

  const key = req.headers.get("authorization")?.match(/^Bearer (mhs_[0-9a-f]{64})$/)?.[1];
  if (!key) return json({ error: "Send your API key as: Authorization: Bearer mhs_..." }, 401);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const failed = (what: string, error: any) => {
    console.error(what, error);
    return json({ error: "Something went wrong. Try again in a minute." }, 500);
  };

  const auth = await supabase.rpc("data_api_authorize", {
    p_hash: hash,
    p_endpoint: query ? `totals/${name}/${query.patch}` : `matches/${name}`,
    p_terms: TERMS_VERSION,
  });
  if (auth.error) return failed("authorize", auth.error);
  switch (auth.data.error) {
    case undefined:
      break;
    case "invalid_key":
      return json({ error: "That API key isn't valid. It may have been replaced." }, 401);
    case "not_approved":
      return json(
        { error: "This account doesn't have API access. See mayhemstats.com/data/" },
        403,
      );
    case "terms":
      return json({ error: "The terms changed. Agree at https://mayhemstats.com/data/" }, 403);
    case "rate_limited":
      return json({ error: "Too many requests. Limits: 60 a minute, 2,000 a day." }, 429, {
        "Retry-After": String(auth.data.retry_after),
      });
    default:
      return json({ error: "This account can't use the data API." }, 403);
  }

  if (query) {
    let rows = supabase
      .from(query.view)
      .select(query.columns.join(","))
      .eq("patch", query.patch)
      .eq("queue_id", QUEUE_ID_MAYHEM);
    for (const [column, id] of query.filters) rows = rows.eq(column, id);
    for (const column of query.keys) rows = rows.order(column);
    const { data, error } = await rows.range(query.offset, query.offset + query.limit - 1);
    if (error) return failed("totals", error);
    return json({
      data,
      next_offset: data.length === query.limit ? query.offset + query.limit : null,
    });
  }

  const page = await supabase.rpc("data_request_page", {
    p_request: name,
    p_user: auth.data.user_id,
    p_after: after,
    p_limit: MATCH_PAGE,
  });
  if (page.error) return failed("matches", page.error);
  // The same answer whether it doesn't exist, isn't theirs, or has expired
  if (!page.data.allowed) return json({ error: "No approved request with that id." }, 404);
  const rows = page.data.rows;
  return json({
    data: rows,
    next_after: rows.length === MATCH_PAGE ? rows[rows.length - 1].match_id : null,
  });
});
