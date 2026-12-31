// The portal's emails. Kept free of Deno and network calls so
// test/data-email.test.mts can import it.
//
// Everything interpolated is escaped: the reasons, notes and GitHub profile
// fields are all strangers' words. Layout is tables and inline styles because
// that is what mail clients agree on.

export const PORTAL = "https://mayhemstats.com/data/";

const DAY = 86_400_000;

export const esc = (s: unknown) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const USES: Record<string, string> = {
  free_tool: "A free tool or app",
  research: "Research or school work",
  content: "A video, article or stream",
  personal: "Just for them",
};

export interface GitHubProfile {
  login: string;
  name: string | null;
  avatar_url: string;
  bio: string | null;
  company: string | null;
  location: string | null;
  blog: string | null;
  created_at: string;
  public_repos: number;
  followers: number;
}

export interface GitHubRepo {
  name: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
}

export const wants = (request: any) =>
  request.kind === "key"
    ? "an API key"
    : request.kind === "matches"
      ? `${request.record_count} matches from ${request.patches.join(", ")} for ${request.project_name}`
      : `other data for ${request.project_name}`;

const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

// 2026-12-31T... to 12-31-2026, for the maintainer's emails
const usDate = (iso: string) => iso.replace(/^(\d{4})-(\d\d-\d\d).*$/s, "$2-$1");

function age(created: string, now: number): string {
  const days = Math.max(0, Math.floor((now - Date.parse(created)) / DAY));
  if (days < 60) return plural(days, "day");
  if (days < 730) return plural(Math.floor(days / 30), "month");
  return plural(Math.floor(days / 365), "year");
}

// Reasons to look twice. None of them means no: plenty of real people have a
// quiet account.
export function thingsToCheck(profile: GitHubProfile, now = Date.now()): string[] {
  const checks: string[] = [];
  if (now - Date.parse(profile.created_at) < 30 * DAY) {
    checks.push(`The account is only ${age(profile.created_at, now)} old`);
  }
  if (profile.public_repos === 0 && profile.followers === 0) {
    checks.push("No public repositories or followers");
  }
  return checks;
}

const TEXT = "color:#e2e8f0;font-size:15px;line-height:1.55";
const MUTED = "color:#94a0b8;font-size:13px;line-height:1.55";
const LABEL =
  "color:#94a0b8;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;padding:0 0 6px";

const panel = (label: string, body: string) => `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#141924;border:1px solid #242c3d;border-radius:12px;margin:0 0 14px">
    <tr><td style="padding:16px 18px">
      ${label ? `<div style="${LABEL}">${esc(label)}</div>` : ""}
      ${body}
    </td></tr>
  </table>`;

const quote = (text: string) =>
  `<div style="${TEXT};white-space:pre-wrap;word-break:break-word">${esc(text)}</div>`;

const row = (label: string, value: string) => `
  <tr>
    <td style="${MUTED};padding:3px 14px 3px 0;vertical-align:top;white-space:nowrap">${esc(label)}</td>
    <td style="${TEXT};font-size:14px;padding:3px 0;word-break:break-word">${esc(value)}</td>
  </tr>`;

const rows = (pairs: [string, string | null | undefined][]) =>
  `<table role="presentation" cellspacing="0" cellpadding="0">${pairs
    .filter(([, value]) => value)
    .map(([label, value]) => row(label, value!))
    .join("")}</table>`;

const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:#c89b3c;color:#0b0e14;text-decoration:none;font-size:15px;font-weight:700;padding:12px 24px;border-radius:8px;margin:4px 0 6px">${esc(label)}</a>`;

// `title` is HTML already
const frame = (title: string, body: string, footer: string) => `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0b0e14">
  <tr><td align="center" style="padding:24px 14px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;text-align:left">
      <tr><td>
        <div style="font-size:15px;font-weight:800;letter-spacing:.03em;color:#e8ecf4;margin:0 0 18px">MAYHEM<span style="color:#c89b3c">STATS</span></div>
        <div style="font-size:22px;font-weight:700;line-height:1.3;color:#e8ecf4;margin:0 0 16px">${title}</div>
        ${body}
        <div style="${MUTED};font-size:12px;margin:16px 0 0">${footer}</div>
      </td></tr>
    </table>
  </td></tr>
</table>`;

function profilePanel(github: { id: string; login: string }, profile: GitHubProfile | null) {
  const link = `https://github.com/${encodeURIComponent(github.login)}`;
  const open = `<a href="${esc(link)}" style="color:#c89b3c;text-decoration:none;font-size:14px">Open their GitHub profile</a>`;
  if (!profile) {
    return panel(
      "GitHub account",
      `${rows([
        ["Username", github.login],
        ["GitHub ID", github.id],
      ])}
      <div style="${MUTED};padding:8px 0">GitHub didn't send the rest of their profile this time.</div>${open}`,
    );
  }
  return panel(
    "GitHub account",
    `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 10px"><tr>
      <td style="padding:0 14px 0 0"><img src="${esc(profile.avatar_url)}" width="52" height="52" alt="" style="display:block;border-radius:26px;border:1px solid #242c3d" /></td>
      <td>
        <div style="color:#e8ecf4;font-size:17px;font-weight:700">${esc(profile.name || profile.login)}</div>
        <div style="${MUTED}">@${esc(profile.login)}</div>
      </td>
    </tr></table>
    ${profile.bio ? `<div style="${TEXT};font-size:14px;margin:0 0 10px">${esc(profile.bio)}</div>` : ""}
    ${rows([
      ["Joined", `${usDate(profile.created_at)} (${age(profile.created_at, Date.now())} ago)`],
      ["Public repos", profile.public_repos.toLocaleString("en-US")],
      ["Followers", profile.followers.toLocaleString("en-US")],
      ["Company", profile.company],
      ["Location", profile.location],
      ["Website", profile.blog],
      ["GitHub ID", github.id],
    ])}
    <div style="padding:10px 0 0">${open}</div>`,
  );
}

const LABELS: Record<string, string> = {
  key: "API key",
  matches: "Match records",
  custom: "Other data",
};

// The maintainer's own time zone, since only they get this email
const askedAt = (iso: string) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).formatToParts(new Date(iso));
  const at = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${at("month")}-${at("day")}-${at("year")} at ${at("hour")}:${at("minute")} ${at("dayPeriod")} ${at("timeZoneName")}`;
};

function requestPanel(request: any) {
  const details =
    request.kind === "key"
      ? ""
      : `<div style="height:10px"></div>${rows([
          ["Project", request.project_name],
          ["Link", request.project_url],
          ["Use", USES[request.use_type]],
          ["Matches", request.record_count?.toLocaleString("en-US")],
          ["Patches", request.patches.join(", ")],
          ["Champion ID", request.champion_id && String(request.champion_id)],
        ])}`;
  const asked = `Requested ${askedAt(request.created_at)}${request.notified_at ? " · still waiting from an earlier email" : ""}`;
  return panel(
    LABELS[request.kind],
    `${quote(request.purpose)}${details}<div style="${MUTED};margin:10px 0 0">${esc(asked)}</div>`,
  );
}

// Everything one person has waiting. When some of it was in an earlier email,
// this one takes that one's place.
export function requestEmail({
  github,
  profile,
  repos,
  requests,
  past,
}: {
  github: { id: string; login: string };
  profile: GitHubProfile | null;
  repos: GitHubRepo[];
  requests: any[];
  past: { status: string }[];
}): { subject: string; html: string } {
  const checks = profile ? thingsToCheck(profile) : [];
  const count = (status: string) => past.filter((r) => r.status === status).length;
  const history = ["approved", "denied", "revoked", "cancelled"]
    .filter((status) => count(status) > 0)
    .map((status) => `${count(status)} ${status}`)
    .join(", ");
  const updated = requests.some((r) => r.notified_at);
  const kinds = [...new Set(requests.map((r) => LABELS[r.kind].toUpperCase()))];

  const repoList = repos.length
    ? panel(
        "Recently updated repos",
        repos
          .map(
            (r) =>
              `<div style="${TEXT};font-size:14px;margin:0 0 6px"><strong>${esc(r.name)}</strong><span style="color:#94a0b8">${esc(
                [r.language, r.stargazers_count ? plural(r.stargazers_count, "star") : null]
                  .filter(Boolean)
                  .map((s) => ` · ${s}`)
                  .join(""),
              )}</span>${r.description ? `<br /><span style="${MUTED}">${esc(r.description)}</span>` : ""}</div>`,
          )
          .join(""),
      )
    : "";
  const warning = checks.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#3b2b12;border-radius:12px;margin:0 0 14px"><tr><td style="padding:12px 18px;color:#fbbf24;font-size:14px;line-height:1.55"><strong>Worth a closer look</strong><br />${checks.map(esc).join("<br />")}</td></tr></table>`
    : "";

  return {
    subject: `${updated ? "Updated: " : ""}${github.login} requested: ${kinds.join(" + ")}`,
    html: frame(
      `<span style="font-size:16px;font-weight:600;color:#94a0b8">${esc(github.login)} requested:</span><br />
      <span style="color:#c89b3c">${kinds.map(esc).join("<br />")}</span>`,
      `${updated ? `<div style="${TEXT};margin:0 0 16px">This replaces the earlier email about ${esc(github.login)}.</div>` : ""}
      ${requests.map(requestPanel).join("")}
      ${button(`${PORTAL}#review`, requests.length === 1 ? "Review the request" : `Review all ${requests.length} requests`)}
      <div style="height:14px"></div>
      ${warning}
      ${profilePanel(github, profile)}
      ${repoList}
      ${panel("With you before", quote(history || "Nothing before this."))}`,
      "Nothing happens until you approve or deny on the data portal. GitHub verified the username and ID. The rest of the profile is whatever they wrote there.",
    ),
  };
}

export function decisionEmail(request: any): { subject: string; html: string } {
  const key = request.kind === "key";
  const until = request.expires_at ? String(request.expires_at).slice(0, 10) : null;
  const decided = {
    approved: {
      title: key ? "You're in. Your API access is approved" : "Your request was approved",
      line: key
        ? "Sign in to create your key. You'll only see it once, so copy it somewhere safe."
        : request.kind === "matches"
          ? `You asked for ${wants(request)}. ${Number(request.delivered ?? 0).toLocaleString("en-US")} matches are ready${until ? `, until ${until}` : ""}. The data portal shows the address to fetch them from.`
          : `You asked for ${wants(request)}, and it's approved.`,
      action: key ? "Create your API key" : "Open the data portal",
    },
    denied: {
      title: "About your request",
      line: `You asked for ${wants(request)}. We can't share that this time.`,
      action: "Open the data portal",
    },
    revoked: {
      title: "Your access has ended",
      line: `Your access to ${wants(request)} has ended.`,
      action: "Open the data portal",
    },
  }[request.status as "approved" | "denied" | "revoked"];
  return {
    subject: `MayhemStats: ${decided.title}`,
    html: frame(
      esc(decided.title),
      `<div style="${TEXT};margin:0 0 16px">${esc(decided.line)}</div>
      ${request.note ? panel("A note from MayhemStats", quote(request.note)) : ""}
      ${button(PORTAL, decided.action)}`,
      `You're getting this because you sent a request on the MayhemStats data portal. Everything there is for non-commercial use, with credit. <a href="${PORTAL}terms/" style="color:#c89b3c">Data terms</a>`,
    ),
  };
}
