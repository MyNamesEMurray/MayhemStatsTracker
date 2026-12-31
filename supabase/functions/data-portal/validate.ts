// What the data portal accepts from a signed-in visitor, and who it takes them
// to be. Kept free of Deno and network calls so test/data-portal.test.mts can
// import it.

// Bump when /data/terms/ changes in a way people have to agree to again. The
// data-api function reads it too, so a key stops working until they do.
export const TERMS_VERSION = "2026-12-31";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PATCH_RE = /^\d{1,4}\.\d{1,4}$/;
export const MAX_RECORDS = 5000;

const USE_TYPES = ["free_tool", "research", "content", "personal"];

export interface GitHubIdentity {
  id: string;
  login: string;
}

// From the identity GitHub vouched for, never from user_metadata: a signed-in
// user can write whatever they like into their own user_metadata, and this
// decides who is the administrator.
export function githubIdentity(user: any): GitHubIdentity | null {
  const identity = user?.identities?.find((i: any) => i?.provider === "github");
  const id = identity?.identity_data?.provider_id ?? identity?.identity_data?.sub;
  const login = identity?.identity_data?.user_name;
  if (!/^\d+$/.test(String(id ?? "")) || typeof login !== "string" || !login) return null;
  return { id: String(id), login };
}

export interface DataRequest {
  kind: "key" | "matches" | "custom";
  use_type: string | null;
  project_name: string;
  project_url: string | null;
  purpose: string;
  patches: string[];
  champion_id: number | null;
  record_count: number | null;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseRequest(body: any): { request: DataRequest } | { error: string } {
  const kind = body?.kind;
  if (kind === "key") {
    // Any reason will do. "Just curious" is a fine one.
    const purpose = text(body?.purpose);
    if (purpose.length < 2) return { error: "Say why you'd like a key. A few words is fine." };
    if (purpose.length > 2000) return { error: "Keep your reason under 2,000 characters." };
    return {
      request: {
        kind,
        use_type: null,
        project_name: "API key",
        project_url: null,
        purpose,
        patches: [],
        champion_id: null,
        record_count: null,
      },
    };
  }
  if (kind !== "matches" && kind !== "custom") return { error: "Choose what you need." };
  if (body?.use_type === "commercial") {
    return { error: "MayhemStats data can't be used in a paid product or service." };
  }
  if (!USE_TYPES.includes(body?.use_type)) return { error: "Choose how you'll use the data." };

  const project_name = text(body?.project_name);
  if (project_name.length < 2 || project_name.length > 100) {
    return { error: "The project name must be 2 to 100 characters." };
  }
  const purpose = text(body?.purpose);
  if (purpose.length < 2) return { error: "Say what data you want, and why." };
  if (purpose.length > 2000) return { error: "Keep your reason under 2,000 characters." };

  let project_url: string | null = null;
  if (text(body?.project_url)) {
    let url: URL;
    try {
      url = new URL(text(body.project_url));
    } catch {
      return { error: "The project link isn't a valid URL." };
    }
    // It becomes a link on the review page
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return { error: "The project link must start with https://." };
    }
    if (url.href.length > 300) return { error: "The project link is too long." };
    project_url = url.href;
  }

  const base = { kind, use_type: body.use_type, project_name, project_url, purpose } as const;
  if (kind === "custom") {
    return { request: { ...base, patches: [], champion_id: null, record_count: null } };
  }

  const patches = Array.isArray(body?.patches) ? [...new Set<string>(body.patches)] : [];
  if (patches.length < 1 || patches.length > 5 || !patches.every((p) => PATCH_RE.test(p))) {
    return { error: "Choose 1 to 5 patches." };
  }
  const record_count = body?.record_count;
  if (!Number.isInteger(record_count) || record_count < 1 || record_count > MAX_RECORDS) {
    return { error: `Ask for 1 to ${MAX_RECORDS.toLocaleString("en-US")} matches.` };
  }
  const champion_id = body?.champion_id ?? null;
  if (champion_id !== null && (!Number.isInteger(champion_id) || champion_id < 1)) {
    return { error: "That champion isn't valid." };
  }
  return { request: { ...base, patches, champion_id, record_count } };
}
