// Match History once refetched its filter options and dashboard forever while
// it was open, because each answer changed the dependencies of the effect that
// asked. Nothing on screen gives that away, so this counts the calls.

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { createElement } from "react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { createServer, type ViteDevServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));

const calls: Record<string, number> = {};
const gamesUpdated = new Set<() => void>();
const count = (name: string) => calls[name] ?? 0;
const WATCHED = ["getMatchFilterOptions", "getDashboard", "getMatchHistory"];
const snapshot = () => WATCHED.map(count);

const answers: Record<string, () => unknown> = {
  // New arrays every time, as they are when they arrive over IPC
  getMatchFilterOptions: () => ({
    patches: ["26.24", "26.23"],
    champions: [1, 103],
    queues: [2400],
  }),
  getMatchHistory: () => ({ matches: [], total: 0 }),
  getAllSummonerPuuids: () => [],
  getChampionData: () => ({}),
};

// Waits for the counts to hold still, and gives up rather than hanging when
// they never do
async function settle() {
  let last = snapshot();
  for (let i = 0; i < 12; i++) {
    await sleep(250);
    const now = snapshot();
    if (now.every((n, j) => n === last[j])) return now;
    last = now;
  }
  assert.fail(`still querying after 3s: ${WATCHED.map((n) => `${n}=${count(n)}`).join(" ")}`);
}

let vite: ViteDevServer;

before(async () => {
  vite = await createServer({
    configFile: false,
    root,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
  });
  GlobalRegistrator.register();
});

after(async () => {
  await vite.close();
  await GlobalRegistrator.unregister();
});

test("Match History stops querying once it has settled", { timeout: 30_000 }, async () => {
  Object.assign(window, {
    api: new Proxy({} as Record<string, unknown>, {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          if (name === "onGamesUpdated") {
            const listener = args[0] as () => void;
            gamesUpdated.add(listener);
            return () => gamesUpdated.delete(listener);
          }
          if (/^on[A-Z]/.test(name)) return () => {};
          calls[name] = count(name) + 1;
          return sleep(1).then(() => answers[name]?.() ?? null);
        },
    }),
  });

  const { default: MatchHistory } = await vite.ssrLoadModule(
    "/src/renderer/pages/MatchHistory.tsx",
  );
  const { createRoot } = await import("react-dom/client");
  const { MemoryRouter } = await import("react-router-dom");
  const container = document.body.appendChild(document.createElement("div"));
  const app = createRoot(container);
  app.render(createElement(MemoryRouter, null, createElement(MatchHistory)));

  // How many calls opening the page takes is not the point, only that it asked
  // for everything and then stopped
  const opened = await settle();
  for (const name of WATCHED) assert.ok(count(name) > 0, `${name} was never called`);

  for (const listener of [...gamesUpdated]) listener();
  assert.deepEqual(
    await settle(),
    opened.map((n) => n + 1),
    "a recorded game refreshes each query once",
  );

  const champion = [...container.querySelectorAll("select")].find((s) =>
    s.textContent?.includes("All Champions"),
  )!;
  const beforeFilter = snapshot();
  champion.value = "103";
  champion.dispatchEvent(new Event("change", { bubbles: true }));
  const filtered = await settle();
  filtered.forEach((n, i) => assert.ok(n > beforeFilter[i], `${WATCHED[i]} ignored the filter`));

  app.unmount();
  await sleep(50);
  assert.equal(gamesUpdated.size, 0, "unmounting removes every subscription");
});
