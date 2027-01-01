// The data portal. Talks to Supabase Auth for the GitHub sign-in and to the
// data-portal edge function for everything else.
//
// Text from people is only ever set as text, never as HTML: the review list
// shows strangers' words to a signed-in maintainer.
const SUPABASE_URL = "https://lmzenzxbhotszvwsnhlm.supabase.co";
const ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxtemVuenhiaG90c3p2d3NuaGxtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYyMjU0NDcsImV4cCI6MjEwMTgwMTQ0N30.7FoFD7LFaV5Yin4OnjYjECAYZPa2I9xc6oQa4xPAKpA";

const SESSION = "data-session";
const VERIFIER = "data-verifier";
const USES = {
  free_tool: "A free tool or app",
  research: "Research or school work",
  content: "A video, article or stream",
  personal: "Just for me",
  commercial: "A paid product or service",
};
const STATUS = {
  pending: "Waiting for review",
  approved: "Approved",
  denied: "Not approved",
  revoked: "Access ended",
  cancelled: "Cancelled",
};

// Reasons shorter than this get a second look before they are sent
const SHORT_REASON = 60;

const $ = (id) => document.getElementById(id);
let files = { patches: [], champions: {} };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

function say(text) {
  if (text) requestAnimationFrame(() => $("message").scrollIntoView({ block: "nearest" }));
  $("message").textContent = text;
  $("message").hidden = !text;
}

// Runs a button's work once at a time, and shows what went wrong
function localError(node, text) {
  const error = el("p", { className: "local-error", textContent: text });
  error.setAttribute("role", "alert");
  node.after(error);
  error.scrollIntoView({ block: "nearest" });
}
function button(label, work, className = "") {
  const node = el("button", { type: "button", textContent: label, className });
  node.addEventListener("click", async () => {
    if (node.nextElementSibling?.classList.contains("local-error"))
      node.nextElementSibling.remove();
    node.disabled = true;
    say("");
    try {
      await work();
    } catch (err) {
      if (node.isConnected) localError(node, err.message);
      else say(err.message);
    } finally {
      node.disabled = false;
    }
  });
  return node;
}

const day = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

// ---- Sign-in ----

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function signIn() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  sessionStorage.setItem(VERIFIER, verifier);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const query = new URLSearchParams({
    provider: "github",
    redirect_to: `${location.origin}/data/`,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: "s256",
  });
  location.assign(`${SUPABASE_URL}/auth/v1/authorize?${query}`);
}

async function authRequest(path, body, token) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: "POST",
    headers: {
      apikey: ANON_KEY,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error("Signing in didn't work. Try again.");
  return res.status === 204 ? null : res.json();
}

function keep(session) {
  sessionStorage.setItem(
    SESSION,
    JSON.stringify({
      access: session.access_token,
      refresh: session.refresh_token,
      until: Date.now() + (session.expires_in - 60) * 1000,
    }),
  );
}

// GitHub's answer arrives as ?code=, and only the tab that asked holds the
// verifier that turns it into a session
async function finishSignIn() {
  const query = new URLSearchParams(location.search);
  if (!query.has("code") && !query.has("error")) return;
  history.replaceState(null, "", location.pathname + location.hash);
  const verifier = sessionStorage.getItem(VERIFIER);
  sessionStorage.removeItem(VERIFIER);
  if (!query.has("code") || !verifier) throw new Error("Signing in didn't finish. Try again.");
  keep(
    await authRequest("token?grant_type=pkce", {
      auth_code: query.get("code"),
      code_verifier: verifier,
    }),
  );
}

async function accessToken() {
  const session = JSON.parse(sessionStorage.getItem(SESSION) ?? "null");
  if (!session) return null;
  if (Date.now() < session.until) return session.access;
  try {
    keep(await authRequest("token?grant_type=refresh_token", { refresh_token: session.refresh }));
  } catch {
    sessionStorage.removeItem(SESSION);
    return null;
  }
  return JSON.parse(sessionStorage.getItem(SESSION)).access;
}

async function signOut() {
  const token = await accessToken();
  sessionStorage.removeItem(SESSION);
  if (token) await authRequest("logout?scope=local", {}, token).catch(() => {});
  await render();
}

async function portal(action, body = {}) {
  const token = await accessToken();
  if (!token) {
    showSignIn();
    throw new Error("You've been signed out. Sign in again.");
  }
  const res = await fetch(`${SUPABASE_URL}/functions/v1/data-portal`, {
    method: "POST",
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, ...body }),
  });
  const answer = await res.json().catch(() => ({}));
  if (res.status === 401) {
    sessionStorage.removeItem(SESSION);
    showSignIn();
  }
  if (!res.ok) throw new Error(answer.error ?? "Something went wrong. Try again in a minute.");
  return answer;
}

// ---- What's on the page ----

// How to sign up and what for, which someone signed in has already done
function showIntro(shown) {
  $("how").hidden = $("which").hidden = !shown;
  $("yours").hidden = shown;
}

function showSignIn() {
  showIntro(true);
  $("identity").textContent = "";
  $("account").replaceChildren();
  $("sign-in").replaceChildren(
    button("Sign in with GitHub", signIn, "main"),
    el(
      "p",
      {},
      "We store your GitHub username, ID and email address. ",
      el("a", { href: "/privacy/#data-portal", textContent: "What we keep and why" }),
    ),
  );
}

function termsCard(me) {
  const box = el("input", { type: "checkbox", id: "agree" });
  return el(
    "div",
    { className: "card" },
    el("h3", { textContent: "Agree to the data terms" }),
    el(
      "p",
      {},
      "Non-commercial use only, credit MayhemStats, don't share the raw files, and don't try to identify players or matches. ",
      el("a", { href: "/data/terms/", target: "_blank", textContent: "Read the full terms" }),
    ),
    el("p", {}, el("label", { className: "check" }, box, "I've read the terms and agree to them")),
    button(
      "Continue",
      async () => {
        if (!box.checked) throw new Error("Tick the box to agree to the terms.");
        await portal("accept_terms", { version: me.terms_version });
        await render();
      },
      "main",
    ),
  );
}

// Before a key request is approved
function askForKeyCard(me) {
  const waiting = me.requests.find((r) => r.kind === "key" && r.status === "pending");
  if (waiting) {
    return el(
      "div",
      { className: "card" },
      el("h3", { textContent: "API key" }),
      el("p", {
        textContent: `Your request is waiting for review. Sent ${day(waiting.created_at)}. You'll usually hear back by email within 24 hours.`,
      }),
      cancelButton(waiting),
    );
  }
  const last = me.requests.find((r) => r.kind === "key");
  const reason = el("textarea", { id: "key_reason", maxLength: 2000, className: "short" });
  reason.setAttribute("aria-describedby", "key_reason_hint");
  return el(
    "div",
    { className: "card" },
    el("h3", { textContent: "API key" }),
    last ? el("p", { textContent: `Your last request: ${STATUS[last.status]}.` }) : null,
    last?.note ? el("p", { className: "purpose", textContent: last.note }) : null,
    el(
      "p",
      {},
      "A key gets you champion, augment, item and matchup totals for every patch. ",
      el("a", { href: "/data/api/#build", textContent: "See the data before you ask" }),
    ),
    field("Why do you want it?", reason),
    el("p", {
      id: "key_reason_hint",
      textContent:
        "API access is free. We ask so we can see how people use it and whether it's worth keeping. “Just curious” is a totally valid reason!",
    }),
    button(
      "Request API key",
      async () => {
        await portal("request", { kind: "key", purpose: reason.value });
        await render();
        say("Request sent! You'll usually hear back by email within 24 hours.");
      },
      "main",
    ),
  );
}

function usageCard(me) {
  const used = me.calls_today;
  const meter = el("progress", { max: 2000, value: used });
  meter.setAttribute("aria-label", "Calls in the last 24 hours");
  const counts = me.hourly_calls;
  const chart =
    Array.isArray(counts) && counts.length === 24 && used > 0
      ? el(
          "div",
          { className: "usage-chart" },
          ...counts.map((value, i) =>
            el("meter", {
              min: 0,
              max: Math.max(...counts),
              value,
              title: 24 - i + " to " + (23 - i) + " hours ago: " + value + " calls",
            }),
          ),
        )
      : null;
  return el(
    "section",
    { className: "card usage" },
    el("h3", {}, "API usage", el("span", { className: "minor", textContent: "Rolling 24 hours" })),
    el(
      "p",
      {},
      el("strong", { className: "number", textContent: used.toLocaleString() }),
      " / 2,000 calls ",
      el("span", {
        className: "available",
        textContent: used >= 2000 ? "Limit reached" : (2000 - used).toLocaleString() + " left",
      }),
    ),
    meter,
    chart,
    chart
      ? el("div", { className: "axis" }, "24h ago", el("span", { textContent: "12h ago" }), "Now")
      : null,
    used >= 2000
      ? el("p", {
          textContent:
            "Wait for older calls to leave the rolling window, or use a public download.",
        })
      : null,
    el(
      "p",
      {},
      "60 calls per minute · ",
      el("a", { href: "/data/api/#limits", textContent: "View limits ↗" }),
    ),
  );
}

function keyCard(me) {
  if (!me.access) return askForKeyCard(me);
  const card = el("section", { className: "card welcome" });
  const make = async () => {
    if (me.key && !confirm("Your current key will stop working. Make a new one?")) return;
    const { key } = await portal("create_key");
    me.key = { key_hint: key.slice(-4), created_at: new Date().toISOString() };
    const code = el("code", { textContent: key });
    const copy = button(
      "Copy key",
      async () => {
        try {
          await navigator.clipboard.writeText(key);
          copy.textContent = "Copied";
        } catch {
          window.getSelection()?.selectAllChildren(code);
          throw new Error("Copy the selected key manually.");
        }
      },
      "main",
    );
    card.replaceChildren(
      el("h3", { textContent: "Save your key now" }),
      el("p", {
        textContent:
          "This is the only time the full key is shown. Save it privately before continuing.",
      }),
      el("pre", {}, code),
      copy,
      button("I’ve saved it", async () => {
        card.replaceWith(keyCard(me));
      }),
    );
    copy.focus();
  };
  const manage = el(
    "div",
    { hidden: true },
    button("Replace key", make),
    button(
      "Turn off key",
      async () => {
        if (!confirm("Anything using this key will stop working. Turn it off?")) return;
        await portal("revoke_key");
        await render();
      },
      "danger",
    ),
  );
  const toggle = button("Manage key", async () => {
    manage.hidden = !manage.hidden;
    toggle.setAttribute("aria-expanded", String(!manage.hidden));
  });
  toggle.setAttribute("aria-expanded", "false");
  if (me.key)
    card.append(
      el("h3", {}, "API key", el("span", { className: "available", textContent: "● Active" })),
      el("p", { className: "masked", textContent: "••••  ••••  ••••  " + me.key.key_hint }),
      el("p", { textContent: "Created " + day(me.key.created_at) }),
      el(
        "div",
        { className: "key-actions" },
        el("a", {
          className: "button gold",
          href: "/data/api/#build",
          textContent: "Build a call",
        }),
        toggle,
      ),
      manage,
    );
  else
    card.append(
      el("h3", { textContent: "Your access is approved" }),
      el("p", {
        textContent:
          "Create your key when you are ready to save it. The full key is only shown once.",
      }),
      button("Create key", make, "main"),
    );
  return card;
}

const field = (label, input) => el("div", {}, el("label", { htmlFor: input.id }, label), input);
const option = (value, textContent) => el("option", { value, textContent });

// A short answer is allowed, but only after a second look at it. Resolves to
// whether to send it; closing the pop-up any other way means not yet.
function sendShortReason() {
  const more = el("button", { type: "button", className: "main", textContent: "Add more" });
  const anyway = el("button", { type: "button", textContent: "Send anyway" });
  const dialog = el(
    "dialog",
    {},
    el("h3", { id: "short-title", textContent: "Is this enough to go on?" }),
    el("p", {
      textContent:
        "Someone reads every request, and one that doesn't say what the data is for will probably be denied. A sentence or two about your project helps a lot.",
    }),
    more,
    anyway,
  );
  dialog.setAttribute("aria-labelledby", "short-title");
  more.addEventListener("click", () => dialog.close());
  anyway.addEventListener("click", () => dialog.close("send"));
  document.body.append(dialog);
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "send");
    });
  });
}

function requestForm() {
  const kind = el(
    "select",
    { id: "kind" },
    option("matches", "Match records"),
    option("custom", "Something else"),
  );
  const name = el("input", { id: "project_name", required: true, maxLength: 100 });
  const url = el("input", { id: "project_url", type: "url", maxLength: 300 });
  const use = el(
    "select",
    { id: "use_type" },
    ...Object.entries(USES).map(([value, label]) => option(value, label)),
  );
  const purpose = el("textarea", {
    id: "purpose",
    required: true,
    maxLength: 2000,
  });
  const patches = files.patches.map((p) =>
    el("input", { type: "checkbox", value: p.patch, checked: p === files.patches[0] }),
  );
  const champion = el(
    "select",
    { id: "champion" },
    option("", "Any champion"),
    ...Object.entries(files.champions)
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([id, label]) => option(id, label)),
  );
  const count = el("input", {
    id: "record_count",
    type: "number",
    min: 1,
    max: 5000,
    value: 1000,
    required: true,
  });
  const matchFields = el(
    "div",
    {},
    el(
      "fieldset",
      {},
      el("legend", { textContent: "Patches, up to 5" }),
      ...patches.map((box) => el("label", { className: "check" }, box, box.value)),
    ),
    el(
      "div",
      { className: "fields" },
      field("Only games with this champion", champion),
      field("How many matches, up to 5,000", count),
    ),
    el("p", {
      textContent:
        "You get a random sample. Each match has its patch, length in minutes, and for each player the champion, team, result, kills, deaths, assists, gold, items and augments.",
    }),
  );
  kind.addEventListener("change", () => {
    matchFields.hidden = kind.value !== "matches";
    count.disabled = matchFields.hidden;
  });
  const send = el("button", { type: "submit", className: "main", textContent: "Send request" });
  const form = el(
    "form",
    { className: "card" },
    el("h3", { textContent: "Ask for other data" }),
    el(
      "p",
      {},
      "For individual matches, or totals the API doesn't have. If it's in the ",
      el("a", { href: "/data/api/#endpoints", textContent: "list of what the API covers" }),
      ", you only need a key.",
    ),
    el(
      "div",
      { className: "fields" },
      field("What do you need?", kind),
      field("What is it for?", use),
      field("Project name", name),
      field("Project link, if you have one", url),
    ),
    field("What data do you want, and why?", purpose),
    matchFields,
    send,
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    form.querySelector(".local-error")?.remove();
    if (
      kind.value === "matches" &&
      ![1, 2, 3, 4, 5].includes(patches.filter((box) => box.checked).length)
    ) {
      localError(send, "Select between one and five patches.");
      return;
    }
    if (purpose.value.trim().length < SHORT_REASON && !(await sendShortReason())) {
      purpose.focus();
      return;
    }
    send.disabled = true;
    say("");
    try {
      await portal("request", {
        kind: kind.value,
        project_name: name.value,
        project_url: url.value,
        use_type: use.value,
        purpose: purpose.value,
        patches: patches.filter((box) => box.checked).map((box) => box.value),
        champion_id: champion.value ? Number(champion.value) : null,
        record_count: Number(count.value),
      });
      await render();
      say("Request sent! You'll usually hear back by email within 24 hours.");
    } catch (err) {
      if (send.isConnected) {
        send.textContent = "Retry request";
        localError(send, err.message);
      } else say(err.message);
    } finally {
      send.disabled = false;
    }
  });
  return form;
}

const cancelButton = (r) =>
  button("Cancel request", async () => {
    await portal("cancel_request", { id: r.id });
    await render();
  });

function wants(r) {
  if (r.kind === "key") return "API key";
  if (r.kind !== "matches") return "Something else";
  const champion = r.champion_id ? ` with ${files.champions[r.champion_id] ?? r.champion_id}` : "";
  return `${r.record_count.toLocaleString()} matches${champion} from ${r.patches.join(", ")}`;
}

function requestCard(r) {
  const expired = r.status === "approved" && new Date(r.expires_at) < new Date();
  const live = r.status === "approved" && !expired;
  return el(
    "div",
    { className: "card request-entry" },
    el(
      "div",
      { className: "request-heading" },
      el("h3", { textContent: r.project_name }),
      el("strong", {
        className: "decision " + (expired ? "expired" : r.status),
        textContent: expired ? "Expired" : STATUS[r.status],
      }),
    ),
    el("p", {
      textContent: `${wants(r)} · sent ${day(r.created_at)}`,
    }),
    r.note ? el("p", { className: "purpose", textContent: r.note }) : null,
    live && r.kind === "matches"
      ? el(
          "p",
          {},
          `${r.delivered.toLocaleString()} of ${r.record_count.toLocaleString()} matches, available until ${day(r.expires_at)}: `,
          el("code", { textContent: `/matches/${r.id}` }),
        )
      : null,
    r.status === "pending" ? cancelButton(r) : null,
  );
}

function reviewCard(r) {
  const note = el("textarea", { id: `note-${r.id}`, maxLength: 1000, value: r.note ?? "" });
  const count = el("input", {
    id: `count-${r.id}`,
    type: "number",
    min: 1,
    max: r.record_count,
    value: r.record_count,
  });
  const decide = (decision) => async () => {
    await portal("review_decide", {
      id: r.id,
      decision,
      note: note.value,
      count: decision === "approve" && r.kind === "matches" ? Number(count.value) : null,
    });
    await render();
  };
  const pending = r.status === "pending";
  return el(
    "div",
    { className: "card" },
    el("h3", { textContent: r.project_name }),
    el(
      "p",
      {},
      el("a", {
        href: `https://github.com/${encodeURIComponent(r.account.github_login)}`,
        target: "_blank",
        rel: "noreferrer",
        textContent: r.account.github_login,
      }),
      ` · ${STATUS[r.status]} · ${wants(r)}${r.use_type ? ` · ${USES[r.use_type]}` : ""} · ${day(r.created_at)}`,
    ),
    r.project_url
      ? el(
          "p",
          {},
          el("a", {
            href: r.project_url,
            target: "_blank",
            rel: "noreferrer",
            textContent: r.project_url,
          }),
        )
      : null,
    el("p", { className: "purpose", textContent: r.purpose }),
    pending && r.kind === "matches" ? field("Matches to share", count) : null,
    field("Note to them", note),
    pending ? button("Approve", decide("approve"), "main") : null,
    pending ? button("Deny", decide("deny")) : null,
    pending
      ? null
      : button("End access", async () => {
          if (confirm("They'll lose this access straight away. Continue?")) {
            await decide("revoke")();
          }
        }),
    button("Block account", async () => {
      if (!confirm(`Block ${r.account.github_login} from the portal and API?`)) return;
      await portal("review_block", { github_id: r.account.github_id });
      say("Blocked.");
    }),
  );
}

async function render() {
  if (!(await accessToken())) return showSignIn();
  const me = await portal("me");
  const review = me.admin ? (await portal("review_list")).requests : [];
  // The key's own request shows in its card
  const other = me.requests.filter((r) => r.kind !== "key");
  const pending = other.some((r) => r.status === "pending");
  showIntro(false);
  $("identity").textContent = me.login;
  const newRequest = el(
    "details",
    { className: "new-request" },
    el("summary", { textContent: "+ New request" }),
  );
  newRequest.addEventListener("toggle", async () => {
    if (!newRequest.open || newRequest.children.length > 1) return;
    const slot = el("div", { textContent: "Loading patch options…" });
    newRequest.append(slot);
    const show = async () => {
      try {
        await loadFiles();
        slot.replaceChildren(requestForm());
      } catch {
        slot.replaceChildren(
          "Could not load patch options. ",
          button("Retry", show),
          button("Request other data", async () => {
            files = { patches: [], champions: {} };
            const form = requestForm();
            const kind = form.querySelector("#kind");
            kind.options[0].disabled = true;
            kind.value = "custom";
            kind.dispatchEvent(new Event("change"));
            slot.replaceChildren(form);
          }),
        );
      }
    };
    await show();
  });
  $("account").replaceChildren(
    me.agreed
      ? el(
          "div",
          { className: "access-grid" },
          keyCard(me),
          me.access
            ? usageCard(me)
            : el(
                "section",
                { className: "card" },
                el("h3", { textContent: "Explore before applying" }),
                el("p", { textContent: "Preview data and build a sample call without a key." }),
                el("a", { href: "/data/api/#build", textContent: "Open the API explorer →" }),
              ),
        )
      : termsCard(me),
    me.agreed || other.length
      ? el(
          "section",
          { className: "requests" },
          el("h2", { textContent: "Data requests" }),
          me.agreed && !pending ? newRequest : null,
          pending
            ? el("p", {
                textContent: "You can send another request once the current review is complete.",
              })
            : null,
          ...other.map(requestCard),
        )
      : document.createDocumentFragment(),
    ...(me.admin
      ? [
          el("h2", { id: "review", textContent: "Requests to review" }),
          review.length
            ? el("div", { className: "cols" }, ...review.map(reviewCard))
            : el("p", { textContent: "None waiting." }),
        ]
      : []),
    el(
      "details",
      { className: "account-options" },
      el("summary", { textContent: "Account settings · " + me.login }),
      button("Sign out", signOut),
      button(
        "Delete my account",
        async () => {
          if (!confirm("This deletes your account, key, requests and usage history. Continue?"))
            return;
          await portal("delete_account");
          sessionStorage.removeItem(SESSION);
          await render();
          say("Your account was deleted.");
        },
        "danger",
      ),
    ),
  );
}

// The patches and champions the request form offers
async function loadFiles() {
  const res = await fetch("/data/files/index.json").catch(() => null);
  if (!res?.ok) throw new Error("Index unavailable");
  files = await res.json();
  if (!files.patches?.length) throw new Error("No patches available");
}

try {
  if (sessionStorage.getItem(SESSION) || location.search) $("how").hidden = true;
  await finishSignIn();
  await render();
  if (location.hash === "#review") $("review")?.scrollIntoView();
} catch (err) {
  if (!(await accessToken())) showSignIn();
  else {
    showIntro(false);
    $("account").replaceChildren(button("Try again", render), button("Sign out", signOut));
  }
  say(err.message);
}
