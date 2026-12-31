// The call builder: choose a table, a patch and columns, see real rows, and
// copy the call that fetches them.
//
// The preview reads the same public views the site itself does, so it works
// without a key. The tables here must match supabase/functions/data-api/query.ts,
// which test/data-api.test.mts checks.
const SUPABASE_URL = "https://lmzenzxbhotszvwsnhlm.supabase.co";
const ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxtemVuenhiaG90c3p2d3NuaGxtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYyMjU0NDcsImV4cCI6MjEwMTgwMTQ0N30.7FoFD7LFaV5Yin4OnjYjECAYZPa2I9xc6oQa4xPAKpA";
const API = `${SUPABASE_URL}/functions/v1/data-api`;
const PREVIEW_ROWS = 5;
const PAGE = 1000;

const COMBAT = ["kills", "deaths", "assists", "damage"];
export const TABLES = {
  champions: {
    label: "Champions",
    view: "champion_stats",
    keys: ["champion_id"],
    columns: ["games", "wins", ...COMBAT, "damage_taken", "heal", "gold", "pentas"],
  },
  augments: {
    label: "Augments",
    view: "augment_totals",
    keys: ["augment_id"],
    columns: ["picks", "wins", ...COMBAT],
  },
  "champion-augments": {
    label: "Augments by champion",
    view: "augment_stats",
    keys: ["augment_id", "champion_id"],
    columns: ["picks", "wins", ...COMBAT],
  },
  "champion-items": {
    label: "Items by champion",
    view: "item_stats",
    keys: ["champion_id", "item_id"],
    columns: ["picks", "wins"],
  },
  matchups: {
    label: "Matchups",
    view: "champion_matchups",
    keys: ["champion_id", "opponent_id"],
    columns: ["games", "wins"],
  },
};

export const columnsOf = (name) => [
  "patch",
  "queue_id",
  ...TABLES[name].keys,
  ...TABLES[name].columns,
];

export function callUrl({ table, patch, champion, columns }) {
  const parts = [`patch=${patch}`];
  if (champion) parts.push(`champion_id=${champion}`);
  // Leaving it out means every column, in this order
  if (columns.join() !== columnsOf(table).join()) parts.push(`columns=${columns.join(",")}`);
  return `${API}/totals/${table}?${parts.join("&")}`;
}

export function codeFor(language, url, manyPages) {
  if (language === "curl") return `curl -H "Authorization: Bearer YOUR_KEY" \\\n  "${url}"`;
  if (language === "python") {
    return manyPages
      ? `import requests  # pip install requests

url = "${url}"
headers = {"Authorization": "Bearer YOUR_KEY"}

rows, offset = [], 0
while offset is not None:
    response = requests.get(url, headers=headers, params={"offset": offset})
    response.raise_for_status()
    page = response.json()
    rows += page["data"]
    offset = page["next_offset"]

print(len(rows), rows[0])`
      : `import requests  # pip install requests

url = "${url}"
response = requests.get(url, headers={"Authorization": "Bearer YOUR_KEY"})
response.raise_for_status()
rows = response.json()["data"]

print(len(rows), rows[0])`;
  }
  return manyPages
    ? `// Node 18 or newer. Save as a .mjs file.
const url = "${url}";
const headers = { Authorization: "Bearer YOUR_KEY" };

const rows = [];
let offset = 0;
while (offset !== null) {
  const response = await fetch(\`\${url}&offset=\${offset}\`, { headers });
  const page = await response.json();
  if (!response.ok) throw new Error(page.error);
  rows.push(...page.data);
  offset = page.next_offset;
}

console.log(rows.length, rows[0]);`
    : `// Node 18 or newer. Save as a .mjs file.
const url = "${url}";
const response = await fetch(url, { headers: { Authorization: "Bearer YOUR_KEY" } });
const page = await response.json();
if (!response.ok) throw new Error(page.error);

console.log(page.data.length, page.data[0]);`;
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

async function start(root) {
  const res = await fetch("/data/files/index.json");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const files = await res.json();
  const defaults = (table) => [...TABLES[table].keys, ...TABLES[table].columns.slice(0, 2)];
  const state = {
    table: "champions",
    patch: files.patches[0].patch,
    champion: "",
    columns: defaults("champions"),
    language: "curl",
  };
  let total = 0;
  let latest = 0;
  let timer;

  const tables = el("div", { className: "chips" });
  const chips = el("div", { className: "chips" });
  const languages = el("div", { className: "chips" });
  const code = el("code");
  const status = el("p");
  status.setAttribute("role", "status");
  const preview = el("div", { className: "scroll" });
  const patch = el(
    "select",
    { id: "patch" },
    ...files.patches.map((p) => el("option", { value: p.patch, textContent: p.patch })),
  );
  const champion = el(
    "select",
    { id: "champion" },
    el("option", { value: "", textContent: "All champions" }),
    ...Object.entries(files.champions)
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([id, name]) => el("option", { value: id, textContent: `${name} (${id})` })),
  );
  const championField = el(
    "div",
    {},
    el("label", { htmlFor: "champion", textContent: "Champion" }),
    champion,
  );

  // Redrawing replaces the button that was just pressed, so focus is put back
  // on the one that took its place
  function toggles(box, options, isOn, press) {
    const focused = [...box.children].indexOf(document.activeElement);
    box.replaceChildren(
      ...options.map(([value, label]) => {
        const node = el("button", { type: "button", textContent: label });
        node.setAttribute("aria-pressed", String(isOn(value)));
        node.addEventListener("click", () => press(value));
        return node;
      }),
    );
    if (focused >= 0) box.children[focused]?.focus();
  }

  function move(from, to) {
    if (to < 0 || to >= state.columns.length) return;
    state.columns.splice(to, 0, ...state.columns.splice(from, 1));
    draw();
  }

  function showCode() {
    const url = callUrl(state);
    code.textContent = codeFor(state.language, url, total > PAGE);
  }

  function showRows(rows) {
    const head = el(
      "tr",
      {},
      ...state.columns.map((column, i) => {
        const left = el("button", { type: "button", textContent: "←", disabled: i === 0 });
        const right = el("button", {
          type: "button",
          textContent: "→",
          disabled: i === state.columns.length - 1,
        });
        left.setAttribute("aria-label", `Move ${column} left`);
        right.setAttribute("aria-label", `Move ${column} right`);
        left.addEventListener("click", () => move(i, i - 1));
        right.addEventListener("click", () => move(i, i + 1));
        const cell = el(
          "th",
          { draggable: true, title: "Drag to reorder" },
          el("span", { textContent: column }),
          el("span", { className: "arrows" }, left, right),
        );
        cell.addEventListener("dragstart", (e) => e.dataTransfer.setData("text/plain", String(i)));
        cell.addEventListener("dragover", (e) => e.preventDefault());
        cell.addEventListener("drop", (e) => {
          e.preventDefault();
          const from = Number.parseInt(e.dataTransfer.getData("text/plain"), 10);
          if (from >= 0 && from < state.columns.length) move(from, i);
        });
        return cell;
      }),
    );
    const names = (column, value) =>
      column === "champion_id" || column === "opponent_id" ? files.champions[value] : null;
    preview.replaceChildren(
      el(
        "table",
        {},
        el("thead", {}, head),
        el(
          "tbody",
          {},
          ...rows.map((row) =>
            el(
              "tr",
              {},
              ...state.columns.map((column) => {
                const name = names(column, row[column]);
                return el(
                  "td",
                  {},
                  String(row[column]),
                  name ? el("span", { className: "hint", textContent: ` ${name}` }) : null,
                );
              }),
            ),
          ),
        ),
      ),
    );
  }

  async function load() {
    const mine = ++latest;
    const { view, keys } = TABLES[state.table];
    const query = [
      `select=${columnsOf(state.table).join(",")}`,
      `patch=eq.${state.patch}`,
      "queue_id=eq.2400",
      `order=${keys.join(",")}`,
      ...(state.champion ? [`champion_id=eq.${state.champion}`] : []),
    ].join("&");
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${view}?${query}`, {
        headers: {
          apikey: ANON_KEY,
          Range: `0-${PREVIEW_ROWS - 1}`,
          Prefer: "count=exact",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      if (mine !== latest) return;
      total = Number(res.headers.get("content-range")?.split("/")[1]) || rows.length;
      const calls = Math.max(1, Math.ceil(total / PAGE));
      state.rows = rows;
      status.textContent = total
        ? `${rows.length} sample rows of ${total.toLocaleString()}. Getting them all takes ${calls} ${calls === 1 ? "call" : "calls"} with your key.`
        : "No rows for this choice.";
      showRows(rows);
      showCode();
    } catch {
      if (mine === latest) status.textContent = "The preview didn't load. The code still works.";
    }
  }

  function draw() {
    toggles(
      tables,
      Object.entries(TABLES).map(([name, t]) => [name, t.label]),
      (name) => name === state.table,
      (name) => {
        state.table = name;
        state.columns = defaults(name);
        if (!TABLES[name].keys.includes("champion_id")) state.champion = champion.value = "";
        refresh();
      },
    );
    toggles(
      chips,
      columnsOf(state.table).map((c) => [c, c]),
      (column) => state.columns.includes(column),
      (column) => {
        const at = state.columns.indexOf(column);
        if (at < 0) state.columns.push(column);
        else if (state.columns.length > 1) state.columns.splice(at, 1);
        draw();
      },
    );
    toggles(
      languages,
      [
        ["curl", "curl"],
        ["js", "JavaScript"],
        ["python", "Python"],
      ],
      (language) => language === state.language,
      (language) => {
        state.language = language;
        draw();
      },
    );
    championField.hidden = !TABLES[state.table].keys.includes("champion_id");
    if (state.rows) showRows(state.rows);
    showCode();
  }

  // Everything but the columns changes which rows there are
  function refresh() {
    state.rows = null;
    total = 0;
    status.textContent = "Loading…";
    preview.replaceChildren();
    draw();
    clearTimeout(timer);
    timer = setTimeout(load, 200);
  }

  patch.addEventListener("change", () => {
    state.patch = patch.value;
    refresh();
  });
  champion.addEventListener("change", () => {
    state.champion = champion.value;
    refresh();
  });

  const copy = el("button", { type: "button", className: "main", textContent: "Copy code" });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select the code to copy it";
    }
    setTimeout(() => (copy.textContent = "Copy code"), 2000);
  });

  const group = (label, box) => {
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", label);
    return el("div", {}, el("p", { className: "step", textContent: label }), box);
  };
  root.replaceChildren(
    group("1. What do you want?", tables),
    el(
      "div",
      { className: "pair" },
      el("div", {}, el("label", { htmlFor: "patch", textContent: "Patch" }), patch),
      championField,
    ),
    group("2. Tap the columns you want", chips),
    el("p", { className: "step", textContent: "3. See what comes back" }),
    status,
    preview,
    group("4. Copy the code to run yourself", languages),
    el("pre", {}, code),
    copy,
  );
  refresh();
}

if (typeof document !== "undefined") {
  const root = document.getElementById("builder");
  start(root).catch(() => {
    root.replaceChildren(el("p", { textContent: "The builder didn't load. Reload to try again." }));
  });
}
