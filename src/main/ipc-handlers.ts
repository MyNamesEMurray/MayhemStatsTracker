import { ipcMain, BrowserWindow, dialog, app, shell } from "electron";
import { getMainWindow } from "./window-ref";
import fs from "fs";
import * as db from "./db";
import * as community from "./community";
import * as lcu from "./lcu";
import * as dragon from "./dragon";
import * as updater from "./updater";
import * as upload from "./upload";
import * as liveDebug from "./live-debug";
import * as liveWatcher from "./live-watcher";
import * as startup from "./startup";

// Handlers are window-agnostic (registered once for the app's lifetime) -
// the main window is destroyed while idling in the tray and rebuilt on
// demand, so anything window-shaped resolves at call time.
let registered = false;

export function registerIpcHandlers() {
  if (registered) return;
  registered = true;
  ipcMain.handle(
    "db:match-history",
    (
      _event,
      limit: number,
      offset: number,
      filters?: {
        championId?: number;
        patches?: string[];
        queue?: number;
        sort?: string;
        sortDir?: string;
        multikills?: string[];
      },
    ) => {
      return db.getMatchHistory(limit, offset, filters);
    },
  );

  ipcMain.handle(
    "db:match-filters",
    (_event, filters?: { championId?: number; patches?: string[]; queue?: number }) => {
      return db.getMatchFilterOptions(filters);
    },
  );

  ipcMain.handle("db:match-detail", (_event, gameId: number) => {
    return db.getMatchDetail(gameId);
  });

  ipcMain.handle("db:toggle-favorite", (_event, gameId: number) => {
    return db.toggleFavorite(gameId);
  });

  ipcMain.handle("db:champion-stats", (_event, patches?: string[], queue?: number) => {
    return db.getChampionStatsAll(patches, queue);
  });

  ipcMain.handle(
    "db:augment-stats",
    (_event, championId?: number, patches?: string[], queue?: number) => {
      return db.getAugmentStatsAll(championId, patches, queue);
    },
  );

  ipcMain.handle("db:augment-stats-detailed", (_event, patches?: string[], queue?: number) => {
    return db.getAugmentStatsWithChampions(patches, queue);
  });

  ipcMain.handle(
    "db:dashboard",
    (_event, filters?: { championId?: number; patches?: string[]; queue?: number }) => {
      return db.getDashboardData(filters);
    },
  );

  ipcMain.handle(
    "db:champion-match-history",
    (
      _event,
      championId: number,
      limit: number,
      offset: number,
      patches?: string[],
      queue?: number,
    ) => {
      return db.getChampionMatchHistory(championId, limit, offset, patches, queue);
    },
  );

  ipcMain.handle("lcu:refresh", async () => {
    // Return errors as data instead of throwing, so the renderer gets a clean
    // message rather than Electron's "Error invoking remote method" wrapper
    try {
      return await lcu.fetchNewGames(getMainWindow());
    } catch (err) {
      return { error: lcu.friendlyErrorMessage(err) };
    }
  });

  ipcMain.handle("lcu:backfill", async () => {
    try {
      return await lcu.backfillHistory(getMainWindow());
    } catch (err) {
      return { error: lcu.friendlyErrorMessage(err) };
    }
  });

  ipcMain.handle("lcu:cancel-backfill", () => {
    lcu.cancelBackfill();
  });

  ipcMain.handle("lcu:backfill-running", () => {
    return lcu.isBackfillRunning();
  });

  ipcMain.handle("lcu:status", () => {
    return lcu.getStatus();
  });

  ipcMain.handle("dragon:champions", async () => {
    await dragon.waitForChampionData();
    return dragon.getChampionData();
  });

  ipcMain.handle("dragon:augments", async () => {
    await dragon.waitForAugmentData();
    return dragon.getAugmentDataCache();
  });

  ipcMain.handle("dragon:items", async (_event, patch?: string) => {
    try {
      return await dragon.loadItemData(patch);
    } catch {
      return {};
    }
  });

  ipcMain.handle(
    "db:champion-item-stats",
    (_event, championId: number, patches?: string[], queue?: number) => {
      return db.getChampionItemStats(championId, patches, queue);
    },
  );

  ipcMain.handle("db:teammate-stats", () => {
    return db.getTeammateStats();
  });

  ipcMain.handle("db:teammate-detail", async (_event, key: string) => {
    // Teammate scores are computed on the fly and need champion classes
    await dragon.waitForChampionData();
    return db.getTeammateDetail(key);
  });

  // Community stats: the same aggregates the website reads, cached locally so
  // a build lookup never needs the browser
  ipcMain.handle("community:champion-stats", (_event, patches?: string[], queue?: number) => {
    return community.getCommunityChampionStats(patches, queue);
  });

  ipcMain.handle(
    "community:champion-detail",
    (_event, championId: number, patches?: string[], queue?: number) => {
      return community.getCommunityChampionDetail(championId, patches, queue);
    },
  );

  ipcMain.handle("community:augment-stats", (_e, patches?: string[], queue?: number) =>
    community.getCommunityAugmentStats(patches, queue),
  );

  ipcMain.handle(
    "community:augment-champions",
    (_e, augmentId: number, patches?: string[], queue?: number) =>
      community.getCommunityAugmentChampions(augmentId, patches, queue),
  );

  ipcMain.handle(
    "community:augment-pairs",
    (_e, augmentId: number, patches?: string[], queue?: number) =>
      community.getCommunityAugmentPairs(augmentId, patches, queue),
  );

  ipcMain.handle("contributor:get", () => upload.getContributorId());

  ipcMain.handle("contributor:set", (event, token: string) =>
    upload.setContributorId(token, BrowserWindow.fromWebContents(event.sender)),
  );

  ipcMain.handle("contributor:rotate", (event) =>
    upload.rotateContributorId(BrowserWindow.fromWebContents(event.sender)),
  );

  ipcMain.handle("community:compare", (_e, from: string, to: string, queue?: number) =>
    community.getCommunityCompare(from, to, queue),
  );
  ipcMain.handle("community:patch-games", (_e, queue?: number) =>
    community.getCommunityPatchGames(queue),
  );
  ipcMain.handle("community:impact", () => community.getCommunityImpact());

  ipcMain.handle("community:meta", () => community.getCommunityMeta());

  ipcMain.handle("community:refresh", async () => {
    await community.loadCommunity({ force: true });
    return community.getCommunityMeta();
  });

  ipcMain.handle("db:all-summoner-puuids", () => {
    return db.getAllPuuids();
  });

  ipcMain.handle("db:summoner-puuid", () => {
    const s = db.getSummoner();
    return s?.puuid ?? null;
  });

  // Settings
  ipcMain.handle("settings:get", (_event, key: string) => {
    return db.getSetting(key);
  });

  ipcMain.handle("settings:set", (_event, key: string, value: string) => {
    // The contributor id has its own handlers: replacing it has to clear the
    // upload marks, and rotating it has to withdraw the old contributions
    // first. A bare write here would skip both.
    if (key === "contributor_token") {
      throw new Error("use contributor:set or contributor:rotate");
    }
    db.setSetting(key, value);
    // The build-order watcher runs off this setting; react immediately
    if (key === "live_tracking_enabled") liveWatcher.refreshLiveWatcher();
  });

  // The game in progress, for the in-game augment panel. Answered from the
  // watcher's current session; changes arrive on "live:changed" rather than
  // by polling this.
  ipcMain.handle("live:get", () => liveWatcher.getLiveGame());

  ipcMain.handle("stats:contributed-champions", (_event, patches?: string[], queue?: number) =>
    db.getContributedChampionCounts(patches, queue),
  );

  // Window controls (custom title bar)
  ipcMain.handle("window:minimize", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  ipcMain.handle("window:toggle-maximize", (event) => {
    const w = BrowserWindow.fromWebContents(event.sender);
    if (!w) return;
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
  });

  ipcMain.handle("window:close", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle("window:is-maximized", (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false;
  });

  // Version & updates
  ipcMain.handle("app:version", () => {
    return app.getVersion();
  });

  ipcMain.handle("app:check-update", () => {
    return updater.checkForUpdate();
  });

  ipcMain.handle("app:download-update", (_event, assetUrl: string) => {
    return updater.downloadAndInstall(getMainWindow(), assetUrl);
  });

  // Only ever a web page. openExternal hands the URL to the operating
  // system, which will act on schemes that are not browsing at all, and the
  // update window now draws links parsed out of a release body.
  ipcMain.handle("app:open-url", (_event, url: string) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
    shell.openExternal(parsed.href);
  });

  // Data export/import
  ipcMain.handle("data:export", async () => {
    const result = await dialog.showSaveDialog(getMainWindow()!, {
      title: "Export Mayhem Data",
      defaultPath: `mayhem-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return { success: false };
    const data = db.exportAllData();
    fs.writeFileSync(result.filePath, JSON.stringify(data));
    return { success: true, path: result.filePath };
  });

  ipcMain.handle("data:import", async () => {
    const result = await dialog.showOpenDialog(getMainWindow()!, {
      title: "Import Mayhem Data",
      filters: [{ name: "JSON", extensions: ["json"] }],
      properties: ["openFile"],
    });
    if (result.canceled || !result.filePaths[0]) return { success: false };
    const raw = fs.readFileSync(result.filePaths[0], "utf-8");
    const data = JSON.parse(raw);
    const imported = db.importData(data);
    return { success: true, imported };
  });

  ipcMain.handle("data:repair-puuids", async () => {
    // Repair rescoring needs champion classes; wait so a repair triggered
    // right after launch doesn't score with default weights.
    await dragon.waitForChampionData();
    return db.repairPuuids();
  });

  // Community stats upload
  ipcMain.handle("upload:status", () => {
    return upload.getUploadStatus();
  });

  ipcMain.handle("upload:set-enabled", (_event, enabled: boolean) => {
    return upload.setUploadEnabled(enabled, getMainWindow());
  });

  ipcMain.handle("upload:sync", () => {
    return upload.uploadPendingGames(getMainWindow());
  });

  ipcMain.handle("upload:delete-contributions", () => {
    return upload.deleteContributions(getMainWindow());
  });

  // Sync diagnostics: what the main process has actually done, so a stuck
  // list can be traced without guessing
  ipcMain.handle("diag:snapshot", () => {
    const storage = db.getStorageDiagnostics();
    return {
      version: app.getVersion(),
      lcuStatus: lcu.getStatus(),
      liveTracking: db.getSetting("live_tracking_enabled") !== "false",
      hideClassic: db.getSetting("hide_classic_games") === "true",
      sync: { ...lcu.syncTrace },
      upload: upload.getUploadStatus(),
      storage,
      now: Date.now(),
    };
  });

  // Launch on login (into the tray)
  ipcMain.handle("startup:status", () => {
    return {
      store: startup.isStoreBuild(),
      supported: startup.isStartupSupported(),
      enabled: startup.getStartupEnabled(),
    };
  });

  ipcMain.handle("startup:set-enabled", (_event, enabled: boolean) => {
    const applied = startup.setStartupEnabled(enabled);
    return {
      store: startup.isStoreBuild(),
      supported: startup.isStartupSupported(),
      enabled: applied,
    };
  });

  // Live game debug recorder
  ipcMain.handle("livedebug:status", () => {
    return liveDebug.getLiveDebugStatus();
  });

  ipcMain.handle("livedebug:set-enabled", (_event, enabled: boolean) => {
    db.setSetting("live_debug_enabled", String(enabled));
    liveDebug.refreshLiveDebug();
    return liveDebug.getLiveDebugStatus();
  });

  ipcMain.handle("livedebug:open-folder", () => {
    const dir = liveDebug.recordingsDir();
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
  });
}

// Per-window listeners - re-attached each time the window is rebuilt
export function attachWindowEvents(win: BrowserWindow) {
  win.on("maximize", () => win.webContents.send("window:maximized-changed", true));
  win.on("unmaximize", () => win.webContents.send("window:maximized-changed", false));
}
