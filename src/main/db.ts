import Database from "better-sqlite3";
import path from "path";
import { gzipSync, gunzipSync } from "zlib";
import { SCORE_FORMULA_VERSION, computeMatchScores } from "../shared/opScore";
import { AUGMENT_SLOTS, MAYHEM_QUEUE_IDS, QUEUE_ID_MAYHEM_CLASSIC } from "../shared/queues";
import { toYearPatch } from "../shared/patch";
import { getDataDir } from "./paths";
import { getChampionClasses, getChampionDataVersion } from "./dragon";
import { EXCLUDED_ITEM_IDS } from "../shared/items";
import { applyPatchFilter } from "./patch-filter";

let db: Database.Database;

function getDbPath() {
  return path.join(getDataDir(), "matches.db");
}

export function initDatabase() {
  const dbPath = getDbPath();
  // ow-electron runs a newer Electron than the app is built for, so its native
  // binding is a separate file fetched by scripts/dev-ow.mjs
  const nativeBinding = process.env.MAYHEM_OW_SQLITE;
  db = new Database(dbPath, nativeBinding ? { nativeBinding } : undefined);
  db.pragma("journal_mode = WAL");
  // The standard pairing with WAL. FULL fsyncs on every commit, which this
  // workload does not need: the worst case at NORMAL is losing the last
  // transaction if the machine loses power, never a corrupt database, and the
  // last transaction is one game that the next sync re-reads from the client.
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");

  createTables();

  // Refresh stale planner statistics as the tables grow between launches
  db.pragma("optimize");
}

function createTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS games (
      game_id       INTEGER PRIMARY KEY,
      queue_id      INTEGER NOT NULL,
      game_mode     TEXT NOT NULL,
      game_creation INTEGER NOT NULL,
      game_duration INTEGER NOT NULL,
      is_remake     INTEGER NOT NULL DEFAULT 0,
      puuid         TEXT NOT NULL DEFAULT '',
      game_version  TEXT,
      raw_json      TEXT
    );

    CREATE TABLE IF NOT EXISTS player_stats (
      game_id              INTEGER PRIMARY KEY REFERENCES games(game_id),
      champion_id          INTEGER NOT NULL,
      win                  INTEGER NOT NULL,
      kills                INTEGER NOT NULL DEFAULT 0,
      deaths               INTEGER NOT NULL DEFAULT 0,
      assists              INTEGER NOT NULL DEFAULT 0,
      double_kills         INTEGER NOT NULL DEFAULT 0,
      triple_kills         INTEGER NOT NULL DEFAULT 0,
      quadra_kills         INTEGER NOT NULL DEFAULT 0,
      penta_kills          INTEGER NOT NULL DEFAULT 0,
      total_damage_dealt   INTEGER NOT NULL DEFAULT 0,
      total_damage_taken   INTEGER NOT NULL DEFAULT 0,
      gold_earned          INTEGER NOT NULL DEFAULT 0,
      total_heal           INTEGER NOT NULL DEFAULT 0,
      largest_killing_spree INTEGER NOT NULL DEFAULT 0,
      item0 INTEGER, item1 INTEGER, item2 INTEGER,
      item3 INTEGER, item4 INTEGER, item5 INTEGER, item6 INTEGER
    );

    CREATE TABLE IF NOT EXISTS game_augments (
      game_id    INTEGER NOT NULL REFERENCES games(game_id),
      slot       INTEGER NOT NULL,
      augment_id INTEGER NOT NULL,
      PRIMARY KEY (game_id, slot)
    );

    CREATE TABLE IF NOT EXISTS summoner (
      puuid       TEXT PRIMARY KEY,
      game_name   TEXT,
      tag_line    TEXT,
      summoner_id INTEGER,
      account_id  INTEGER,
      updated_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- Games seen during a backfill that aren't Mayhem. Remembering them keeps
    -- repeat backfills from re-fetching every ARAM/Arena game each time.
    CREATE TABLE IF NOT EXISTS ignored_games (
      game_id INTEGER PRIMARY KEY
    );

    -- Games already sent to (or permanently rejected by) the community stats
    -- service, so the opt-in upload only ever sends each game once.
    CREATE TABLE IF NOT EXISTS uploaded_games (
      game_id     INTEGER PRIMARY KEY,
      status      TEXT NOT NULL,
      uploaded_at INTEGER NOT NULL
    );

    -- Every player in every stored game, one row each, extracted from raw_json
    -- at insert time. Global/friends stats aggregate over this instead of
    -- re-parsing raw_json, and its shape is the payload a future opt-in stats
    -- upload would send.
    CREATE TABLE IF NOT EXISTS participants (
      game_id               INTEGER NOT NULL REFERENCES games(game_id),
      participant_id        INTEGER NOT NULL,
      team_id               INTEGER NOT NULL,
      puuid                 TEXT,
      game_name             TEXT,
      tag_line              TEXT,
      profile_icon          INTEGER,
      champion_id           INTEGER NOT NULL,
      win                   INTEGER NOT NULL,
      kills                 INTEGER NOT NULL DEFAULT 0,
      deaths                INTEGER NOT NULL DEFAULT 0,
      assists               INTEGER NOT NULL DEFAULT 0,
      double_kills          INTEGER NOT NULL DEFAULT 0,
      triple_kills          INTEGER NOT NULL DEFAULT 0,
      quadra_kills          INTEGER NOT NULL DEFAULT 0,
      penta_kills           INTEGER NOT NULL DEFAULT 0,
      largest_killing_spree INTEGER NOT NULL DEFAULT 0,
      total_damage_dealt    INTEGER NOT NULL DEFAULT 0,
      total_damage_taken    INTEGER NOT NULL DEFAULT 0,
      gold_earned           INTEGER NOT NULL DEFAULT 0,
      total_heal            INTEGER NOT NULL DEFAULT 0,
      -- Extended combat detail (schema v2). Nullable: the SGP backfill shape
      -- doesn't carry these, so NULL means "not recorded", never zero.
      physical_damage       INTEGER,
      magic_damage          INTEGER,
      true_damage           INTEGER,
      damage_self_mitigated INTEGER,
      damage_to_turrets     INTEGER,
      cc_time               INTEGER,
      longest_time_alive    INTEGER,
      gold_spent            INTEGER,
      minions_killed        INTEGER,
      first_blood           INTEGER,
      spell1_id             INTEGER,
      spell2_id             INTEGER,
      champ_level           INTEGER,
      item0 INTEGER, item1 INTEGER, item2 INTEGER,
      item3 INTEGER, item4 INTEGER, item5 INTEGER, item6 INTEGER,
      score       REAL,
      score_badge TEXT,
      PRIMARY KEY (game_id, participant_id)
    );

    -- champion_id and win are copied from the participant row so augment
    -- aggregates never need the (much wider) participants table.
    CREATE TABLE IF NOT EXISTS participant_augments (
      game_id        INTEGER NOT NULL,
      participant_id INTEGER NOT NULL,
      slot           INTEGER NOT NULL,
      augment_id     INTEGER NOT NULL,
      champion_id    INTEGER NOT NULL DEFAULT 0,
      win            INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (game_id, participant_id, slot)
    );

    -- Build-order events captured live during games (all ten players):
    -- item adds/removes with timestamps, plus spell-slot augment pickups
    CREATE TABLE IF NOT EXISTS item_events (
      game_id        INTEGER NOT NULL,
      participant_id INTEGER NOT NULL,
      game_time      REAL NOT NULL,
      action         TEXT NOT NULL,
      item_id        INTEGER,
      count          INTEGER NOT NULL DEFAULT 1,
      detail         TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_item_events_game ON item_events(game_id);

    CREATE INDEX IF NOT EXISTS idx_games_creation ON games(game_creation DESC);

    -- The two columns every filtered query narrows on, and neither was
    -- indexed. applyPatchFilter emits game_version IN (...), applyQueueFilter
    -- emits queue_id = ?, and getMatchFilterOptions runs SELECT DISTINCT over
    -- game_version every time a filter bar loads. Before these, a player with
    -- a long history scanned all of it to populate a dropdown.
    CREATE INDEX IF NOT EXISTS idx_games_version ON games(game_version);
    CREATE INDEX IF NOT EXISTS idx_games_queue ON games(queue_id);
    CREATE INDEX IF NOT EXISTS idx_player_stats_champion ON player_stats(champion_id);
    CREATE INDEX IF NOT EXISTS idx_game_augments_augment ON game_augments(augment_id);
    CREATE INDEX IF NOT EXISTS idx_participants_champion ON participants(champion_id);
    CREATE INDEX IF NOT EXISTS idx_participants_puuid ON participants(puuid);
    CREATE INDEX IF NOT EXISTS idx_participant_augments_augment ON participant_augments(augment_id);
    CREATE INDEX IF NOT EXISTS idx_participant_augments_champion ON participant_augments(champion_id);
  `);

  // Migration: add is_remake column to existing databases
  try {
    db.exec("ALTER TABLE games ADD COLUMN is_remake INTEGER NOT NULL DEFAULT 0");
    // Retroactively detect remakes for existing games
    const games = db.prepare("SELECT game_id, game_duration, raw_json FROM games").all() as {
      game_id: number;
      game_duration: number;
      raw_json: string | Buffer | null;
    }[];
    const updateStmt = db.prepare("UPDATE games SET is_remake = 1 WHERE game_id = ?");
    for (const game of games) {
      let raw: any = null;
      try {
        raw = unpackRaw(game.raw_json);
      } catch {
        /* ignore parse errors */
      }
      if (detectRemake(game.game_duration, raw)) {
        updateStmt.run(game.game_id);
      }
    }
  } catch {
    // Column already exists
  }

  // Migration: add puuid column to games for multi-account support
  try {
    db.exec("ALTER TABLE games ADD COLUMN puuid TEXT NOT NULL DEFAULT ''");
    db.exec("CREATE INDEX IF NOT EXISTS idx_games_puuid ON games(puuid)");
    // Backfill puuid by matching stored player_stats against raw_json participants
    const gamesToBackfill = db
      .prepare(`
        SELECT g.game_id, g.raw_json,
               ps.champion_id, ps.kills, ps.deaths, ps.assists
        FROM games g
        JOIN player_stats ps ON g.game_id = ps.game_id
        WHERE g.puuid = '' AND g.raw_json IS NOT NULL
      `)
      .all() as {
      game_id: number;
      raw_json: string | Buffer;
      champion_id: number;
      kills: number;
      deaths: number;
      assists: number;
    }[];

    const updateStmt = db.prepare("UPDATE games SET puuid = ? WHERE game_id = ?");
    const upsertStmt = db.prepare(`
      INSERT OR IGNORE INTO summoner (puuid, game_name, tag_line, summoner_id, account_id, updated_at)
      VALUES (?, ?, ?, NULL, NULL, ?)
    `);

    for (const game of gamesToBackfill) {
      try {
        const raw = unpackRaw(game.raw_json);
        const participants = raw.participants || [];
        const identities = raw.participantIdentities || [];

        for (let i = 0; i < participants.length; i++) {
          const p = participants[i];
          const identity = identities[i];
          const s = p.stats || p;
          const championId = p.championId ?? s.championId ?? 0;

          if (
            championId === game.champion_id &&
            (s.kills ?? 0) === game.kills &&
            (s.deaths ?? 0) === game.deaths &&
            (s.assists ?? 0) === game.assists
          ) {
            const pPuuid = p.puuid || identity?.player?.puuid;
            if (pPuuid) {
              updateStmt.run(pPuuid, game.game_id);
              const gameName =
                identity?.player?.gameName ||
                identity?.player?.summonerName ||
                p.summonerName ||
                p.riotIdGameName ||
                null;
              const tagLine = identity?.player?.tagLine || p.riotIdTagline || null;
              upsertStmt.run(pPuuid, gameName, tagLine, Date.now());
            }
            break;
          }
        }
      } catch {
        /* ignore parse errors */
      }
    }
  } catch {
    // Column already exists
  }

  // Migration: add game_version (patch) column and backfill from raw_json
  try {
    db.exec("ALTER TABLE games ADD COLUMN game_version TEXT");
    const games = db
      .prepare("SELECT game_id, raw_json FROM games WHERE raw_json IS NOT NULL")
      .all() as { game_id: number; raw_json: string }[];
    const updateStmt = db.prepare("UPDATE games SET game_version = ? WHERE game_id = ?");
    for (const game of games) {
      try {
        const raw = unpackRaw(game.raw_json);
        const patch = parsePatch(raw.gameVersion);
        if (patch) updateStmt.run(patch, game.game_id);
      } catch {
        /* ignore parse errors */
      }
    }
  } catch {
    // Column already exists
  }

  // Migration: add favorite column for pinning games to the top of match history
  try {
    db.exec("ALTER TABLE games ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0");
  } catch {
    // Column already exists
  }
  // Match history's default order, unfiltered and on one queue and patch. These
  // sit here rather than with the other indexes because they need the column
  // the migration above adds.
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_games_favorite_date
      ON games(favorite DESC, game_creation DESC);
    CREATE INDEX IF NOT EXISTS idx_games_queue_patch_date
      ON games(queue_id, game_version, favorite DESC, game_creation DESC);
  `);

  // Migration: add platform_id (e.g. "NA1") and backfill from raw_json. Game
  // ids are only unique per platform, so it's half of the community upload's
  // dedup key.
  try {
    db.exec("ALTER TABLE games ADD COLUMN platform_id TEXT");
  } catch {
    // Column already exists
  }
  if (getSetting("platform_backfill") !== "1") {
    const games = db
      .prepare(
        "SELECT game_id, raw_json FROM games WHERE platform_id IS NULL AND raw_json IS NOT NULL",
      )
      .all() as { game_id: number; raw_json: string }[];
    const updateStmt = db.prepare("UPDATE games SET platform_id = ? WHERE game_id = ?");
    const tx = db.transaction(() => {
      for (const game of games) {
        try {
          const raw = unpackRaw(game.raw_json);
          if (typeof raw.platformId === "string" && raw.platformId) {
            updateStmt.run(raw.platformId.toUpperCase(), game.game_id);
          }
        } catch {
          /* ignore parse errors */
        }
      }
    });
    tx();
    setSetting("platform_backfill", "1");
  }

  // Migration: add performance score columns to player_stats
  try {
    db.exec("ALTER TABLE player_stats ADD COLUMN score REAL");
    db.exec("ALTER TABLE player_stats ADD COLUMN score_badge TEXT");
  } catch {
    // Columns already exist
  }

  // Backfill bonus augment slots (5+) from raw_json for games stored
  // when only 4 slots were captured.
  if (getSetting("augment_slots") !== String(AUGMENT_SLOTS)) {
    backfillAugmentSlots();
    setSetting("augment_slots", String(AUGMENT_SLOTS));
  }

  // Imported games never upload to community stats - only games fetched
  // from the player's own client are trusted as authentic (data-poisoning
  // hardening; imports remain fully usable locally).
  {
    const gcols = new Set(
      (db.prepare("PRAGMA table_info(games)").all() as { name: string }[]).map((c) => c.name),
    );
    if (!gcols.has("upload_eligible")) {
      db.exec("ALTER TABLE games ADD COLUMN upload_eligible INTEGER NOT NULL DEFAULT 1");
    }
  }

  // One-time raw_json compression (~6x): gzip every plain-text row, then
  // VACUUM to actually hand the space back to the filesystem.
  if (getSetting("raw_json_compressed") !== "1") {
    const ids = db
      .prepare("SELECT game_id FROM games WHERE raw_json IS NOT NULL AND typeof(raw_json) = 'text'")
      .all() as { game_id: number }[];
    if (ids.length > 0) {
      const get = db.prepare("SELECT raw_json FROM games WHERE game_id = ?");
      const set = db.prepare("UPDATE games SET raw_json = ? WHERE game_id = ?");
      const tx = db.transaction((batch: { game_id: number }[]) => {
        for (const r of batch) {
          const row = get.get(r.game_id) as { raw_json: string } | undefined;
          if (row?.raw_json) set.run(packRaw(row.raw_json), r.game_id);
        }
      });
      for (let i = 0; i < ids.length; i += 500) tx(ids.slice(i, i + 500));
    }
    setSetting("raw_json_compressed", "1");
    if (ids.length > 0) db.exec("VACUUM");
  }

  // One-time switch to Riot's year-based patch names ("16.16" -> "26.16"):
  // parsePatch now normalizes on insert, this brings stored rows in line.
  if (getSetting("patch_yearbased") !== "1") {
    const rows = db
      .prepare("SELECT DISTINCT game_version FROM games WHERE game_version IS NOT NULL")
      .all() as { game_version: string }[];
    const upd = db.prepare("UPDATE games SET game_version = ? WHERE game_version = ?");
    const tx = db.transaction(() => {
      for (const r of rows) {
        const mapped = toYearPatch(r.game_version);
        if (mapped !== r.game_version) upd.run(mapped, r.game_version);
      }
    });
    tx();
    setSetting("patch_yearbased", "1");
  }

  // Populate the participants tables from raw_json for databases created
  // before they existed (or when their schema/extraction changes).
  if (getSetting("participants_version") !== PARTICIPANTS_SCHEMA_VERSION) {
    // v1 -> v2 widens the table; ADD COLUMN only for columns not yet present
    // so fresh installs (created with the full DDL) skip straight through
    const existing = new Set(
      (db.prepare("PRAGMA table_info(participants)").all() as { name: string }[]).map(
        (c) => c.name,
      ),
    );
    for (const col of [
      "physical_damage",
      "magic_damage",
      "true_damage",
      "damage_self_mitigated",
      "damage_to_turrets",
      "cc_time",
      "longest_time_alive",
      "gold_spent",
      "minions_killed",
      "first_blood",
      "spell1_id",
      "spell2_id",
      "champ_level",
    ]) {
      if (!existing.has(col)) db.exec(`ALTER TABLE participants ADD COLUMN ${col} INTEGER`);
    }
    backfillParticipants();
    setSetting("participants_version", PARTICIPANTS_SCHEMA_VERSION);
    // Participant scores need champion class data, which isn't loaded this
    // early; clearing the score key makes the startup score backfill run and
    // fill them in.
    db.prepare("DELETE FROM settings WHERE key = 'score_formula_version'").run();
  }
}

function backfillAugmentSlots() {
  const games = db
    .prepare("SELECT game_id, puuid, raw_json FROM games WHERE raw_json IS NOT NULL")
    .all() as { game_id: number; puuid: string; raw_json: string }[];
  const insertStmt = db.prepare(
    "INSERT OR IGNORE INTO game_augments (game_id, slot, augment_id) VALUES (?, ?, ?)",
  );
  const tx = db.transaction(() => {
    for (const game of games) {
      try {
        const raw = unpackRaw(game.raw_json);
        const participants = raw.participants || [];
        const identities = raw.participantIdentities || [];
        let participant = participants.find((p: any) => p.puuid === game.puuid);
        if (!participant) {
          const identity = identities.find((pi: any) => pi.player?.puuid === game.puuid);
          if (identity) {
            participant = participants.find((p: any) => p.participantId === identity.participantId);
          }
        }
        if (!participant) continue;
        const s = participant.stats || participant;
        for (let i = 1; i <= AUGMENT_SLOTS; i++) {
          const augId = s[`playerAugment${i}`];
          if (augId && augId > 0) {
            insertStmt.run(game.game_id, i, augId);
          }
        }
      } catch {
        /* ignore parse errors */
      }
    }
  });
  tx();
}

// ---- Participants ----

// Bump when the participants schema or the extraction below changes, so
// existing databases rebuild the tables from raw_json on next launch.
// v2: extended combat detail columns (damage splits, CC, spells, ...)
const PARTICIPANTS_SCHEMA_VERSION = "2";

// Bot/placeholder puuids come through as all zeroes
const PLACEHOLDER_PUUID = /^0+(-0+)*$/;

// raw_json compression: new rows store gzipped BLOBs (~6x smaller); rows
// written before the migration are plain TEXT. unpackRaw reads every shape,
// so no code path ever needs to know which vintage a row is.
function packRaw(json: string): Buffer {
  return gzipSync(json);
}

function unpackRaw(value: string | Buffer | null | undefined): any {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) {
    const text =
      value.length > 2 && value[0] === 0x1f && value[1] === 0x8b
        ? gunzipSync(value).toString("utf8")
        : value.toString("utf8");
    return JSON.parse(text);
  }
  return JSON.parse(value);
}

interface ParticipantRow {
  participantId: number;
  teamId: number;
  puuid: string | null;
  gameName: string | null;
  tagLine: string | null;
  profileIcon: number | null;
  championId: number;
  win: number;
  kills: number;
  deaths: number;
  assists: number;
  doubleKills: number;
  tripleKills: number;
  quadraKills: number;
  pentaKills: number;
  largestKillingSpree: number;
  totalDamageDealt: number;
  totalDamageTaken: number;
  goldEarned: number;
  totalHeal: number;
  physicalDamage: number | null;
  magicDamage: number | null;
  trueDamage: number | null;
  damageSelfMitigated: number | null;
  damageToTurrets: number | null;
  ccTime: number | null;
  longestTimeAlive: number | null;
  goldSpent: number | null;
  minionsKilled: number | null;
  firstBlood: number | null;
  spell1Id: number | null;
  spell2Id: number | null;
  champLevel: number | null;
  items: (number | null)[];
  augments: { slot: number; augmentId: number }[];
  score: number | null;
  scoreBadge: string | null;
}

// One row per player from a raw game JSON (LCU shape, both the old
// participantIdentities and the new flat variants).
function extractParticipants(raw: any): ParticipantRow[] {
  if (!raw?.participants) return [];
  const identities = raw.participantIdentities || [];
  return raw.participants.map((p: any, i: number) => {
    const s = p.stats || p;
    const identity =
      identities.find((pi: any) => pi.participantId === p.participantId) ?? identities[i];
    const rawPuuid = p.puuid || identity?.player?.puuid || null;
    const icon = identity?.player?.profileIcon;
    const augments: { slot: number; augmentId: number }[] = [];
    for (let slot = 1; slot <= AUGMENT_SLOTS; slot++) {
      const augId = s[`playerAugment${slot}`];
      if (augId && augId > 0) augments.push({ slot, augmentId: augId });
    }
    return {
      participantId: p.participantId ?? i + 1,
      teamId: p.teamId ?? s.teamId ?? 100,
      puuid: rawPuuid && !PLACEHOLDER_PUUID.test(rawPuuid) ? rawPuuid : null,
      gameName:
        identity?.player?.gameName ||
        identity?.player?.summonerName ||
        p.summonerName ||
        p.riotIdGameName ||
        null,
      tagLine: identity?.player?.tagLine || p.riotIdTagline || null,
      profileIcon: typeof icon === "number" && icon > 0 ? icon : null,
      championId: p.championId ?? s.championId ?? 0,
      win: s.win ? 1 : 0,
      kills: s.kills ?? 0,
      deaths: s.deaths ?? 0,
      assists: s.assists ?? 0,
      doubleKills: s.doubleKills ?? 0,
      tripleKills: s.tripleKills ?? 0,
      quadraKills: s.quadraKills ?? 0,
      pentaKills: s.pentaKills ?? 0,
      largestKillingSpree: s.largestKillingSpree ?? 0,
      totalDamageDealt: s.totalDamageDealtToChampions ?? s.totalDamageDealt ?? 0,
      totalDamageTaken: s.totalDamageTaken ?? 0,
      goldEarned: s.goldEarned ?? 0,
      totalHeal: s.totalHeal ?? 0,
      physicalDamage: num(s.physicalDamageDealtToChampions),
      magicDamage: num(s.magicDamageDealtToChampions),
      trueDamage: num(s.trueDamageDealtToChampions),
      damageSelfMitigated: num(s.damageSelfMitigated),
      damageToTurrets: num(s.damageDealtToTurrets),
      ccTime: num(s.timeCCingOthers),
      longestTimeAlive: num(s.longestTimeSpentLiving),
      goldSpent: num(s.goldSpent),
      minionsKilled: num(s.totalMinionsKilled),
      firstBlood: typeof s.firstBloodKill === "boolean" ? (s.firstBloodKill ? 1 : 0) : null,
      spell1Id: num(s.spell1Id),
      spell2Id: num(s.spell2Id),
      champLevel: num(s.champLevel),
      items: [0, 1, 2, 3, 4, 5, 6].map((n) => s[`item${n}`] ?? null),
      augments,
      score: null,
      scoreBadge: null,
    };
  });
}

// Extended fields exist only in the LCU shape - NULL (not zero) when absent
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// Score every participant in place with the current formula and champion
// classes. Not called for remakes - their scores stay null.
function scoreParticipants(rows: ParticipantRow[]) {
  const scores = computeMatchScores(
    rows.map((r) => ({
      participantId: r.participantId,
      teamId: r.teamId,
      championId: r.championId,
      kills: r.kills,
      deaths: r.deaths,
      assists: r.assists,
      doubleKills: r.doubleKills,
      tripleKills: r.tripleKills,
      quadraKills: r.quadraKills,
      pentaKills: r.pentaKills,
      totalDamageDealtToChampions: r.totalDamageDealt,
      totalDamageTaken: r.totalDamageTaken,
      goldEarned: r.goldEarned,
      totalHeal: r.totalHeal,
      win: !!r.win,
    })),
    getChampionClasses(),
  );
  for (const r of rows) {
    const s = scores.get(r.participantId);
    if (s) {
      r.score = s.score;
      r.scoreBadge = s.badge;
    }
  }
}

// The owner's row: puuid match first, then the same stored-stats fallback the
// puuid backfill migration uses for games that predate puuids.
function findOwnerRow(
  rows: ParticipantRow[],
  puuid: string | null,
  fallback?: {
    champion_id: number | null;
    kills: number | null;
    deaths: number | null;
    assists: number | null;
  },
): ParticipantRow | undefined {
  let owner = puuid ? rows.find((r) => r.puuid === puuid) : undefined;
  if (!owner && fallback && fallback.champion_id != null) {
    owner = rows.find(
      (r) =>
        r.championId === fallback.champion_id &&
        r.kills === fallback.kills &&
        r.deaths === fallback.deaths &&
        r.assists === fallback.assists,
    );
  }
  return owner;
}

function replaceParticipantRows(gameId: number, rows: ParticipantRow[]) {
  db.prepare("DELETE FROM participants WHERE game_id = ?").run(gameId);
  db.prepare("DELETE FROM participant_augments WHERE game_id = ?").run(gameId);
  const insertRow = db.prepare(`
    INSERT OR REPLACE INTO participants (
      game_id, participant_id, team_id, puuid, game_name, tag_line, profile_icon,
      champion_id, win, kills, deaths, assists,
      double_kills, triple_kills, quadra_kills, penta_kills, largest_killing_spree,
      total_damage_dealt, total_damage_taken, gold_earned, total_heal,
      physical_damage, magic_damage, true_damage, damage_self_mitigated,
      damage_to_turrets, cc_time, longest_time_alive, gold_spent,
      minions_killed, first_blood, spell1_id, spell2_id, champ_level,
      item0, item1, item2, item3, item4, item5, item6,
      score, score_badge
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertAug = db.prepare(
    "INSERT OR REPLACE INTO participant_augments (game_id, participant_id, slot, augment_id, champion_id, win) VALUES (?, ?, ?, ?, ?, ?)",
  );
  for (const r of rows) {
    insertRow.run(
      gameId,
      r.participantId,
      r.teamId,
      r.puuid,
      r.gameName,
      r.tagLine,
      r.profileIcon,
      r.championId,
      r.win,
      r.kills,
      r.deaths,
      r.assists,
      r.doubleKills,
      r.tripleKills,
      r.quadraKills,
      r.pentaKills,
      r.largestKillingSpree,
      r.totalDamageDealt,
      r.totalDamageTaken,
      r.goldEarned,
      r.totalHeal,
      r.physicalDamage,
      r.magicDamage,
      r.trueDamage,
      r.damageSelfMitigated,
      r.damageToTurrets,
      r.ccTime,
      r.longestTimeAlive,
      r.goldSpent,
      r.minionsKilled,
      r.firstBlood,
      r.spell1Id,
      r.spell2Id,
      r.champLevel,
      ...r.items,
      r.score,
      r.scoreBadge,
    );
    for (const a of r.augments) {
      insertAug.run(gameId, r.participantId, a.slot, a.augmentId, r.championId, r.win);
    }
  }
}

// One-time migration: fill the participants tables from every stored
// raw_json. Scores are left null - the startup score backfill computes them
// once champion class data is available.
function backfillParticipants() {
  const games = db
    .prepare("SELECT game_id, raw_json FROM games WHERE raw_json IS NOT NULL")
    .all() as { game_id: number; raw_json: string }[];
  const tx = db.transaction(() => {
    for (const game of games) {
      try {
        replaceParticipantRows(game.game_id, extractParticipants(unpackRaw(game.raw_json)));
      } catch {
        /* ignore parse errors */
      }
    }
  });
  tx();
  // Fresh table statistics so the query planner picks good join orders
  db.exec("ANALYZE");
}

// Appends queue conditions to a query's WHERE list. An explicit queue filter
// wins; otherwise the hide-classic setting excludes Mayhem Classic everywhere.
function applyQueueFilter(where: string[], params: any[], queue?: number, alias = "g") {
  if (queue != null) {
    where.push(`${alias}.queue_id = ?`);
    params.push(queue);
  } else if (getSetting("hide_classic_games") === "true") {
    where.push(`${alias}.queue_id != ?`);
    params.push(QUEUE_ID_MAYHEM_CLASSIC);
  }
}

// Score backfills are keyed on formula version + champion data version, so
// stored scores recompute when either changes (new formula, new patch,
// re-tagged champion).
function scoreFormulaKey() {
  return `${SCORE_FORMULA_VERSION}@${getChampionDataVersion()}`;
}

// Recompute stored scores from raw_json. Runs whenever the formula version or
// the champion class data changes (new patch, re-tagged champion) so stored
// scores never go stale. Call after champion data has loaded; returns whether
// a backfill ran so the caller can refresh the renderer.
export function checkScoreBackfill(): boolean {
  if (getSetting("score_formula_version") === scoreFormulaKey()) return false;
  backfillScores();
  setSetting("score_formula_version", scoreFormulaKey());
  return true;
}

// Recompute every stored score (all participants plus the owner's
// player_stats row) from the participants tables - no raw_json parsing.
function backfillScores() {
  const games = db
    .prepare(`
      SELECT g.game_id, g.puuid, g.is_remake,
             ps.champion_id, ps.kills, ps.deaths, ps.assists
      FROM games g
      LEFT JOIN player_stats ps ON g.game_id = ps.game_id
    `)
    .all() as {
    game_id: number;
    puuid: string;
    is_remake: number;
    champion_id: number | null;
    kills: number | null;
    deaths: number | null;
    assists: number | null;
  }[];

  const parts = db
    .prepare(`
      SELECT game_id, participant_id, team_id, puuid, champion_id, win,
             kills, deaths, assists,
             double_kills, triple_kills, quadra_kills, penta_kills,
             total_damage_dealt, total_damage_taken, gold_earned, total_heal
      FROM participants
    `)
    .all() as any[];
  const byGame = new Map<number, any[]>();
  for (const p of parts) {
    let list = byGame.get(p.game_id);
    if (!list) byGame.set(p.game_id, (list = []));
    list.push(p);
  }

  const classes = getChampionClasses();
  const updatePart = db.prepare(
    "UPDATE participants SET score = ?, score_badge = ? WHERE game_id = ? AND participant_id = ?",
  );
  const updateOwner = db.prepare(
    "UPDATE player_stats SET score = ?, score_badge = ? WHERE game_id = ?",
  );
  const tx = db.transaction(() => {
    for (const game of games) {
      const rows = byGame.get(game.game_id);
      if (!rows || rows.length === 0) continue;

      if (game.is_remake) {
        for (const r of rows) updatePart.run(null, null, game.game_id, r.participant_id);
        updateOwner.run(null, null, game.game_id);
        continue;
      }

      const scores = computeMatchScores(
        rows.map((r) => ({
          participantId: r.participant_id,
          teamId: r.team_id,
          championId: r.champion_id,
          kills: r.kills,
          deaths: r.deaths,
          assists: r.assists,
          doubleKills: r.double_kills,
          tripleKills: r.triple_kills,
          quadraKills: r.quadra_kills,
          pentaKills: r.penta_kills,
          totalDamageDealtToChampions: r.total_damage_dealt,
          totalDamageTaken: r.total_damage_taken,
          goldEarned: r.gold_earned,
          totalHeal: r.total_heal,
          win: !!r.win,
        })),
        classes,
      );
      for (const r of rows) {
        const s = scores.get(r.participant_id);
        updatePart.run(s?.score ?? null, s?.badge ?? null, game.game_id, r.participant_id);
      }

      let owner = game.puuid ? rows.find((r) => r.puuid === game.puuid) : undefined;
      if (!owner && game.champion_id != null) {
        owner = rows.find(
          (r) =>
            r.champion_id === game.champion_id &&
            r.kills === game.kills &&
            r.deaths === game.deaths &&
            r.assists === game.assists,
        );
      }
      const ownerScore = owner ? scores.get(owner.participant_id) : undefined;
      updateOwner.run(ownerScore?.score ?? null, ownerScore?.badge ?? null, game.game_id);
    }
  });
  tx();
}

// The raw JSON carries client build versions; we store Riot's year-based
// patch names, so every writer of game_version normalizes here.
function parsePatch(version: unknown): string | null {
  if (typeof version !== "string") return null;
  const m = version.match(/^(\d+)\.(\d+)/);
  return m ? toYearPatch(`${m[1]}.${m[2]}`) : null;
}

function detectRemake(gameDuration: number, raw: any | null): boolean {
  // Very short games are always remakes
  if (gameDuration < 300) return true;
  // Check for early surrender flag in participant data
  if (raw?.participants) {
    for (const p of raw.participants) {
      const s = p.stats || p;
      if (s.gameEndedInEarlySurrender && gameDuration < 600) return true;
    }
  }
  return false;
}

// ---- Helpers ----

// Lobby-wide maxima for a match row's stat bars, from the participants table.
// MAX(..., 1) covers both a missing lobby (NULL) and an all-zero stat.
const MAX_STAT_COLUMNS = `
  MAX(COALESCE((SELECT MAX(p.total_damage_dealt) FROM participants p WHERE p.game_id = g.game_id), 0), 1) AS game_max_dmg,
  MAX(COALESCE((SELECT MAX(p.total_damage_taken) FROM participants p WHERE p.game_id = g.game_id), 0), 1) AS game_max_taken,
  MAX(COALESCE((SELECT MAX(p.total_heal) FROM participants p WHERE p.game_id = g.game_id), 0), 1) AS game_max_heal`;

// ---- Query functions ----

const MATCH_SORT_COLUMNS: Record<string, string> = {
  date: "g.game_creation",
  kda: "(ps.kills + ps.assists) * 1.0 / MAX(ps.deaths, 1)",
  kills: "ps.kills",
  duration: "g.game_duration",
  score: "ps.score",
};

function matchOrderBy(sort?: string, sortDir?: string): string {
  const key = sort && MATCH_SORT_COLUMNS[sort] ? sort : "date";
  const dir = sortDir === "asc" ? "ASC" : "DESC";
  const parts: string[] = [];
  // Games without a score belong at the bottom whichever way we're sorting
  if (key === "score") parts.push("ps.score IS NULL");
  parts.push(`${MATCH_SORT_COLUMNS[key]} ${dir}`);
  if (key !== "date") parts.push("g.game_creation DESC");
  // Ties need a fixed order or a game can repeat or go missing between pages.
  // Ascending because that is the order rowids already have inside the indexes;
  // DESC would make the default view sort.
  parts.push("g.game_id ASC");
  return parts.join(", ");
}

const MULTIKILL_COLUMNS: Record<string, string> = {
  doubles: "ps.double_kills",
  triples: "ps.triple_kills",
  quadras: "ps.quadra_kills",
  pentas: "ps.penta_kills",
};

export function getMatchHistory(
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
): { matches: any[]; total: number } {
  const where: string[] = [];
  const params: any[] = [];
  if (filters?.championId != null) {
    where.push("ps.champion_id = ?");
    params.push(filters.championId);
  }
  applyPatchFilter(where, params, filters?.patches);
  applyQueueFilter(where, params, filters?.queue);
  if (filters?.multikills && filters.multikills.length > 0) {
    const cols = filters.multikills
      .map((k) => MULTIKILL_COLUMNS[k])
      .filter((col): col is string => !!col);
    if (cols.length > 0) {
      where.push(`(${cols.map((col) => `${col} > 0`).join(" OR ")})`);
    }
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const orderBy = matchOrderBy(filters?.sort, filters?.sortDir);

  const total = db
    .prepare(`
    SELECT COUNT(*) as count
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    ${whereSql}
  `)
    .get(...params) as any;
  // The page is picked by id first: sorting the full rows ran the lobby maxima
  // and augment lookups for every game skipped on the way to it.
  const matches = db
    .prepare(`
    SELECT g.game_id, g.queue_id, g.game_creation, g.game_duration, g.is_remake, g.favorite, g.puuid, g.game_version,
           ps.champion_id, ps.win, ps.kills, ps.deaths, ps.assists,
           ps.double_kills, ps.triple_kills, ps.quadra_kills, ps.penta_kills,
           ps.total_damage_dealt, ps.total_damage_taken, ps.total_heal, ps.gold_earned,
           ps.score, ps.score_badge,
           ps.item0, ps.item1, ps.item2, ps.item3, ps.item4, ps.item5,
           (SELECT GROUP_CONCAT(ga.augment_id) FROM game_augments ga WHERE ga.game_id = g.game_id ORDER BY ga.slot) as augment_ids,
           ${MAX_STAT_COLUMNS}
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    WHERE g.game_id IN (
      SELECT g.game_id
      FROM games g
      JOIN player_stats ps ON g.game_id = ps.game_id
      ${whereSql}
      ORDER BY g.favorite DESC, ${orderBy}
      LIMIT ? OFFSET ?
    )
    ORDER BY g.favorite DESC, ${orderBy}
  `)
    .all(...params, limit, offset);
  return { matches, total: total.count };
}

export function getMatchFilterOptions(filters?: {
  championId?: number;
  patches?: string[];
  queue?: number;
}): {
  patches: string[];
  champions: number[];
  queues: number[];
} {
  // Each list is narrowed by the OTHER filters so a dropdown never hides its own selection
  const patchWhere = ["g.game_version IS NOT NULL AND g.game_version != ''"];
  const patchParams: any[] = [];
  if (filters?.championId != null) {
    patchWhere.push("ps.champion_id = ?");
    patchParams.push(filters.championId);
  }
  applyQueueFilter(patchWhere, patchParams, filters?.queue);
  const patchRows = db
    .prepare(`
    SELECT DISTINCT g.game_version
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    WHERE ${patchWhere.join(" AND ")}
  `)
    .all(...patchParams) as { game_version: string }[];
  const patches = patchRows
    .map((r) => r.game_version)
    .sort((a, b) => {
      const [aMajor, aMinor] = a.split(".").map(Number);
      const [bMajor, bMinor] = b.split(".").map(Number);
      return bMajor - aMajor || bMinor - aMinor;
    });

  const champWhere = ["1 = 1"];
  const champParams: any[] = [];
  applyPatchFilter(champWhere, champParams, filters?.patches);
  applyQueueFilter(champWhere, champParams, filters?.queue);
  const champRows = db
    .prepare(`
    SELECT DISTINCT ps.champion_id
    FROM player_stats ps
    JOIN games g ON ps.game_id = g.game_id
    WHERE ${champWhere.join(" AND ")}
    ORDER BY ps.champion_id
  `)
    .all(...champParams) as { champion_id: number }[];

  const queueWhere = ["1 = 1"];
  const queueParams: any[] = [];
  if (filters?.championId != null) {
    queueWhere.push("ps.champion_id = ?");
    queueParams.push(filters.championId);
  }
  applyPatchFilter(queueWhere, queueParams, filters?.patches);
  applyQueueFilter(queueWhere, queueParams, undefined);
  const queueRows = db
    .prepare(`
    SELECT DISTINCT g.queue_id
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    WHERE ${queueWhere.join(" AND ")}
    ORDER BY g.queue_id
  `)
    .all(...queueParams) as { queue_id: number }[];

  return {
    patches,
    champions: champRows.map((r) => r.champion_id),
    queues: queueRows.map((r) => r.queue_id),
  };
}

export function getMatchDetail(gameId: number): any {
  const game = db.prepare("SELECT * FROM games WHERE game_id = ?").get(gameId) as any;
  if (!game) return null;
  const stats = db.prepare("SELECT * FROM player_stats WHERE game_id = ?").get(gameId);
  const augments = db
    .prepare("SELECT * FROM game_augments WHERE game_id = ? ORDER BY slot")
    .all(gameId);
  const itemEvents = db
    .prepare(
      "SELECT participant_id, game_time, action, item_id, count, detail FROM item_events WHERE game_id = ? ORDER BY game_time",
    )
    .all(gameId);
  return {
    game,
    stats,
    augments,
    itemEvents,
    raw: unpackRaw(game.raw_json),
  };
}

// Snapshot of what's actually stored, for the diagnostics panel. Reports the
// newest games with whether each has the rows the different views read, so a
// game that uploads but never appears (or vice versa) is obvious.
export function getStorageDiagnostics(): {
  totalGames: number;
  ownerPuuid: string | null;
  newest: {
    game_id: number;
    queue_id: number;
    patch: string | null;
    created: number;
    inHistory: boolean;
    hasParticipants: boolean;
    uploaded: string | null;
  }[];
} {
  const rows = db
    .prepare(`
    SELECT g.game_id, g.queue_id, g.game_version AS patch, g.game_creation AS created,
           (SELECT COUNT(*) FROM player_stats ps WHERE ps.game_id = g.game_id) AS stats_rows,
           (SELECT COUNT(*) FROM participants p WHERE p.game_id = g.game_id) AS part_rows,
           (SELECT status FROM uploaded_games u WHERE u.game_id = g.game_id) AS upload_status
    FROM games g
    ORDER BY g.game_creation DESC
    LIMIT 5
  `)
    .all() as any[];
  const total = db.prepare("SELECT COUNT(*) AS c FROM games").get() as { c: number };
  const summoner = getSummoner();
  return {
    totalGames: total.c,
    ownerPuuid: summoner?.puuid ?? null,
    newest: rows.map((r) => ({
      game_id: r.game_id,
      queue_id: r.queue_id,
      patch: r.patch,
      created: r.created,
      inHistory: r.stats_rows > 0,
      hasParticipants: r.part_rows > 0,
      uploaded: r.upload_status ?? null,
    })),
  };
}

// Build-order events from the live watcher, written once per game when a
// finished live session is matched to a stored game
export function storeLiveEvents(
  gameId: number,
  events: {
    participantId: number;
    gameTime: number;
    action: string;
    itemId: number | null;
    count: number;
    detail: string | null;
  }[],
): void {
  const existing = db
    .prepare("SELECT COUNT(*) AS n FROM item_events WHERE game_id = ?")
    .get(gameId) as { n: number };
  if (existing.n > 0) return;
  const insert = db.prepare(`
    INSERT INTO item_events (game_id, participant_id, game_time, action, item_id, count, detail)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const e of events) {
      insert.run(gameId, e.participantId, e.gameTime, e.action, e.itemId, e.count, e.detail);
    }
  });
  tx();
}

export function getChampionStatsAll(patches?: string[], queue?: number): any[] {
  const where = ["g.is_remake = 0"];
  const params: any[] = [];
  applyPatchFilter(where, params, patches);
  applyQueueFilter(where, params, queue);
  return db
    .prepare(`
    SELECT
      ps.champion_id,
      COUNT(*) as games,
      SUM(ps.win) as wins,
      SUM(ps.kills) as kills,
      SUM(ps.deaths) as deaths,
      SUM(ps.assists) as assists,
      ROUND(AVG(ps.kills), 1) as avg_kills,
      ROUND(AVG(ps.deaths), 1) as avg_deaths,
      ROUND(AVG(ps.assists), 1) as avg_assists,
      ROUND(AVG(ps.total_damage_dealt)) as avg_damage,
      ROUND(AVG(ps.gold_earned)) as avg_gold,
      SUM(ps.double_kills) as double_kills,
      SUM(ps.triple_kills) as triple_kills,
      SUM(ps.quadra_kills) as quadra_kills,
      SUM(ps.penta_kills) as penta_kills
    FROM player_stats ps
    JOIN games g ON ps.game_id = g.game_id
    WHERE ${where.join(" AND ")}
    GROUP BY ps.champion_id
    ORDER BY games DESC
  `)
    .all(...params);
}

// How many of your games on each champion are in the community pool.
//
// The app has always been able to tell a contributor their id and let them
// withdraw, which is the right baseline, but it never told them what their
// sharing produced. This is the number that closes that loop: your games are
// part of the count the community board is drawn from, and here is how many.
//
// Only games the server actually accepted are counted. A rejected or
// still-pending upload is not in anyone's stats, and saying otherwise would
// be the one kind of wrong this number cannot afford to be.
export function getContributedChampionCounts(
  patches?: string[],
  queue?: number,
): { champion_id: number; contributed: number }[] {
  const where = ["g.is_remake = 0", "u.status = 'done'"];
  const params: any[] = [];
  applyPatchFilter(where, params, patches);
  applyQueueFilter(where, params, queue);
  return db
    .prepare(`
    SELECT ps.champion_id, COUNT(*) as contributed
    FROM player_stats ps
    JOIN games g ON ps.game_id = g.game_id
    JOIN uploaded_games u ON u.game_id = g.game_id
    WHERE ${where.join(" AND ")}
    GROUP BY ps.champion_id
  `)
    .all(...params) as { champion_id: number; contributed: number }[];
}

export function getAugmentStatsAll(championId?: number, patches?: string[], queue?: number): any[] {
  const where = ["g.is_remake = 0"];
  const params: any[] = [];
  if (championId !== undefined) {
    where.push("ps.champion_id = ?");
    params.push(championId);
  }
  applyPatchFilter(where, params, patches);
  applyQueueFilter(where, params, queue);
  return db
    .prepare(`
    SELECT ga.augment_id, COUNT(*) as picks, SUM(ps.win) as wins,
           SUM(ps.kills) as kills, SUM(ps.deaths) as deaths, SUM(ps.assists) as assists,
           SUM(ps.total_damage_dealt) as damage
    FROM game_augments ga
    JOIN player_stats ps ON ga.game_id = ps.game_id
    JOIN games g ON ga.game_id = g.game_id
    WHERE ${where.join(" AND ")}
    GROUP BY ga.augment_id
    ORDER BY picks DESC
  `)
    .all(...params);
}

export function getDashboardData(filters?: {
  championId?: number;
  patches?: string[];
  queue?: number;
}): any {
  const where: string[] = ["g.is_remake = 0"];
  const params: any[] = [];
  if (filters?.championId != null) {
    where.push("ps.champion_id = ?");
    params.push(filters.championId);
  }
  applyPatchFilter(where, params, filters?.patches);
  applyQueueFilter(where, params, filters?.queue);
  const whereSql = `WHERE ${where.join(" AND ")}`;

  const totals = db
    .prepare(`
    SELECT COUNT(*) as totalGames,
           SUM(ps.win) as wins,
           SUM(ps.kills) as totalKills,
           SUM(ps.deaths) as totalDeaths,
           SUM(ps.assists) as totalAssists,
           SUM(ps.double_kills) as doubles,
           SUM(ps.triple_kills) as triples,
           SUM(ps.quadra_kills) as quadras,
           SUM(ps.penta_kills) as pentas
    FROM player_stats ps
    JOIN games g ON ps.game_id = g.game_id
    ${whereSql}
  `)
    .get(...params) as any;

  const recentForm = db
    .prepare(`
    SELECT ps.win, g.game_id
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    ${whereSql}
    ORDER BY g.game_creation DESC
    LIMIT 10
  `)
    .all(...params);

  const topChampions = db
    .prepare(`
    SELECT
      ps.champion_id,
      COUNT(*) as games,
      SUM(ps.win) as wins,
      ROUND(AVG(ps.kills), 1) as avg_kills,
      ROUND(AVG(ps.deaths), 1) as avg_deaths,
      ROUND(AVG(ps.assists), 1) as avg_assists
    FROM player_stats ps
    JOIN games g ON ps.game_id = g.game_id
    ${whereSql}
    GROUP BY ps.champion_id
    ORDER BY games DESC
    LIMIT 5
  `)
    .all(...params);

  const topAugments = db
    .prepare(`
    SELECT ga.augment_id, COUNT(*) as picks, SUM(ps.win) as wins
    FROM game_augments ga
    JOIN player_stats ps ON ga.game_id = ps.game_id
    JOIN games g ON ga.game_id = g.game_id
    ${whereSql}
    GROUP BY ga.augment_id
    ORDER BY picks DESC
    LIMIT 5
  `)
    .all(...params);

  return {
    totalGames: totals.totalGames ?? 0,
    wins: totals.wins ?? 0,
    totalKills: totals.totalKills ?? 0,
    totalDeaths: totals.totalDeaths ?? 0,
    totalAssists: totals.totalAssists ?? 0,
    recentForm,
    topChampions,
    multikills: {
      doubles: totals.doubles ?? 0,
      triples: totals.triples ?? 0,
      quadras: totals.quadras ?? 0,
      pentas: totals.pentas ?? 0,
    },
    topAugments,
  };
}

export function getAugmentStatsWithChampions(
  patches?: string[],
  queue?: number,
): {
  augment_id: number;
  picks: number;
  wins: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  champions: { champion_id: number; picks: number; wins: number }[];
}[] {
  const where = ["g.is_remake = 0"];
  const params: any[] = [];
  applyPatchFilter(where, params, patches);
  applyQueueFilter(where, params, queue);
  const augments = db
    .prepare(`
    SELECT ga.augment_id, COUNT(*) as picks, SUM(ps.win) as wins
    FROM game_augments ga
    JOIN player_stats ps ON ga.game_id = ps.game_id
    JOIN games g ON ga.game_id = g.game_id
    WHERE ${where.join(" AND ")}
    GROUP BY ga.augment_id
    ORDER BY picks DESC
  `)
    .all(...params) as {
    augment_id: number;
    picks: number;
    wins: number;
    kills: number;
    deaths: number;
    assists: number;
    damage: number;
  }[];

  const champBreakdown = db
    .prepare(`
    SELECT ga.augment_id, ps.champion_id, COUNT(*) as picks, SUM(ps.win) as wins
    FROM game_augments ga
    JOIN player_stats ps ON ga.game_id = ps.game_id
    JOIN games g ON ga.game_id = g.game_id
    WHERE ${where.join(" AND ")}
    GROUP BY ga.augment_id, ps.champion_id
    ORDER BY picks DESC
  `)
    .all(...params) as { augment_id: number; champion_id: number; picks: number; wins: number }[];

  const champMap = new Map<number, { champion_id: number; picks: number; wins: number }[]>();
  for (const row of champBreakdown) {
    if (!champMap.has(row.augment_id)) champMap.set(row.augment_id, []);
    champMap
      .get(row.augment_id)!
      .push({ champion_id: row.champion_id, picks: row.picks, wins: row.wins });
  }

  return augments.map((a) => ({
    ...a,
    champions: champMap.get(a.augment_id) ?? [],
  }));
}

export function getChampionMatchHistory(
  championId: number,
  limit: number,
  offset: number,
  patches?: string[],
  queue?: number,
): { matches: any[]; total: number } {
  const where = ["ps.champion_id = ?"];
  const params: any[] = [championId];
  applyPatchFilter(where, params, patches);
  applyQueueFilter(where, params, queue);
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const total = db
    .prepare(`
    SELECT COUNT(*) as count
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    ${whereSql}
  `)
    .get(...params) as any;
  const matches = db
    .prepare(`
    SELECT g.game_id, g.game_creation, g.game_duration, g.is_remake, g.favorite, g.puuid,
           ps.champion_id, ps.win, ps.kills, ps.deaths, ps.assists,
           ps.double_kills, ps.triple_kills, ps.quadra_kills, ps.penta_kills,
           ps.total_damage_dealt, ps.total_damage_taken, ps.total_heal, ps.gold_earned,
           ps.score, ps.score_badge,
           ps.item0, ps.item1, ps.item2, ps.item3, ps.item4, ps.item5,
           (SELECT GROUP_CONCAT(ga.augment_id) FROM game_augments ga WHERE ga.game_id = g.game_id ORDER BY ga.slot) as augment_ids,
           ${MAX_STAT_COLUMNS}
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    ${whereSql}
    ORDER BY g.game_creation DESC, g.game_id ASC
    LIMIT ? OFFSET ?
  `)
    .all(...params, limit, offset);
  return { matches, total: total.count };
}

export function toggleFavorite(gameId: number): boolean {
  db.prepare("UPDATE games SET favorite = 1 - favorite WHERE game_id = ?").run(gameId);
  const row = db.prepare("SELECT favorite FROM games WHERE game_id = ?").get(gameId) as
    | { favorite: number }
    | undefined;
  return !!row?.favorite;
}

export function gameExists(gameId: number): boolean {
  const row = db.prepare("SELECT 1 FROM games WHERE game_id = ?").get(gameId);
  return !!row;
}

// Every game id we've already made a decision about - stored or deliberately
// skipped. One query beats a lookup per id when a backfill checks hundreds.
export function getKnownGameIds(): Set<number> {
  const rows = db
    .prepare("SELECT game_id FROM games UNION SELECT game_id FROM ignored_games")
    .all() as { game_id: number }[];
  return new Set(rows.map((r) => r.game_id));
}

export function markIgnoredGame(gameId: number): void {
  db.prepare("INSERT OR IGNORE INTO ignored_games (game_id) VALUES (?)").run(gameId);
}

export function insertGameFull(gameData: any, puuid: string, uploadEligible = true): boolean {
  const rows = extractParticipants(gameData);
  const owner = findOwnerRow(rows, puuid);
  if (!owner) return false;

  const isRemake = detectRemake(gameData.gameDuration, gameData) ? 1 : 0;
  if (!isRemake) scoreParticipants(rows);

  const insertGameStmt = db.prepare(`
    INSERT OR IGNORE INTO games (game_id, queue_id, game_mode, game_creation, game_duration, is_remake, puuid, game_version, raw_json, platform_id, upload_eligible)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertStatsStmt = db.prepare(`
    INSERT OR IGNORE INTO player_stats (
      game_id, champion_id, win, kills, deaths, assists,
      double_kills, triple_kills, quadra_kills, penta_kills,
      total_damage_dealt, total_damage_taken, gold_earned, total_heal,
      largest_killing_spree, item0, item1, item2, item3, item4, item5, item6,
      score, score_badge
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAugmentStmt = db.prepare(`
    INSERT OR IGNORE INTO game_augments (game_id, slot, augment_id) VALUES (?, ?, ?)
  `);

  const tx = db.transaction(() => {
    const result = insertGameStmt.run(
      gameData.gameId,
      gameData.queueId,
      gameData.gameMode,
      gameData.gameCreation,
      gameData.gameDuration,
      isRemake,
      puuid,
      parsePatch(gameData.gameVersion),
      packRaw(JSON.stringify(gameData)),
      typeof gameData.platformId === "string" && gameData.platformId
        ? gameData.platformId.toUpperCase()
        : null,
      uploadEligible ? 1 : 0,
    );

    if (result.changes === 0) return false; // duplicate

    insertStatsStmt.run(
      gameData.gameId,
      owner.championId,
      owner.win,
      owner.kills,
      owner.deaths,
      owner.assists,
      owner.doubleKills,
      owner.tripleKills,
      owner.quadraKills,
      owner.pentaKills,
      owner.totalDamageDealt,
      owner.totalDamageTaken,
      owner.goldEarned,
      owner.totalHeal,
      owner.largestKillingSpree,
      ...owner.items,
      owner.score,
      owner.scoreBadge,
    );

    for (const a of owner.augments) {
      insertAugmentStmt.run(gameData.gameId, a.slot, a.augmentId);
    }

    replaceParticipantRows(gameData.gameId, rows);

    return true;
  });

  return tx() as boolean;
}

export function upsertSummoner(summoner: any): void {
  db.prepare(`
    INSERT OR REPLACE INTO summoner (puuid, game_name, tag_line, summoner_id, account_id, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    summoner.puuid,
    summoner.displayName || summoner.gameName || summoner.internalName || summoner.game_name,
    summoner.tagLine || summoner.tag_line || null,
    summoner.summonerId ?? summoner.summoner_id,
    summoner.accountId ?? summoner.account_id,
    Date.now(),
  );
}

export function getSummoner(): any {
  return db.prepare("SELECT * FROM summoner ORDER BY updated_at DESC LIMIT 1").get();
}

export function getAllPuuids(): string[] {
  const rows = db.prepare("SELECT puuid FROM summoner").all() as { puuid: string }[];
  return rows.map((r) => r.puuid);
}

// Someone we queued with once is a stranger, not a friend - the list only
// counts players we've shared at least this many games with.
const MIN_SHARED_GAMES = 2;

// "name#tag", bare name, or a slot placeholder when the game predates names
function participantDisplayName(row: {
  game_name: string | null;
  tag_line: string | null;
  participant_id: number;
}): string {
  if (row.game_name) return row.tag_line ? `${row.game_name}#${row.tag_line}` : row.game_name;
  return `Player ${row.participant_id}`;
}

// The id the Friends list keys a teammate on - puuid when we know it, so name
// changes don't split a player in two.
function teammateKey(entry: { puuid: string | null; name: string }): string {
  return entry.puuid || entry.name;
}

// SQL fragments for teammate queries: join every participant who shared a team
// with one of our accounts, excluding the accounts themselves. Params: tracked
// puuids twice (the me-join, then the exclusion), then any queue params.
function teammateJoinSql(placeholders: string): { join: string; where: string } {
  return {
    join: `
    JOIN participants me ON me.game_id = g.game_id AND me.puuid IN (${placeholders})
    JOIN participants t ON t.game_id = g.game_id AND t.team_id = me.team_id
         AND t.participant_id != me.participant_id`,
    where: `(t.puuid IS NULL OR t.puuid NOT IN (${placeholders}))`,
  };
}

export function getTeammateStats(): any[] {
  const tracked = getAllPuuids().filter(Boolean);
  if (tracked.length === 0) return [];
  const ph = tracked.map(() => "?").join(", ");
  const { join, where } = teammateJoinSql(ph);

  const queueWhere: string[] = [];
  const queueParams: any[] = [];
  applyQueueFilter(queueWhere, queueParams, undefined);

  const rows = db
    .prepare(`
    SELECT t.game_id, t.participant_id, t.puuid, t.game_name, t.tag_line, t.profile_icon,
           t.champion_id, t.win, t.kills, t.deaths, t.assists,
           g.game_creation
    FROM games g
    ${join}
    WHERE g.is_remake = 0 AND ${where}
      ${queueWhere.length > 0 ? `AND ${queueWhere.join(" AND ")}` : ""}
  `)
    .all(...tracked, ...tracked, ...queueParams) as any[];

  const playerMap = new Map<
    string,
    {
      name: string;
      puuid: string | null;
      profileIcon: number | null;
      games: number;
      wins: number;
      kills: number;
      deaths: number;
      assists: number;
      champions: Map<number, number>;
      lastPlayed: number;
    }
  >();

  // Two tracked accounts in one lobby would join a teammate twice
  const seen = new Set<string>();

  for (const r of rows) {
    const rowKey = `${r.game_id}:${r.participant_id}`;
    if (seen.has(rowKey)) continue;
    seen.add(rowKey);

    const name = participantDisplayName(r);
    const t = { puuid: r.puuid as string | null, name };
    const key = teammateKey(t);

    // If we now have a puuid but previously tracked this player by name, merge
    if (t.puuid && !playerMap.has(t.puuid) && playerMap.has(t.name)) {
      const old = playerMap.get(t.name)!;
      if (!old.puuid) {
        playerMap.set(t.puuid, old);
        old.puuid = t.puuid;
        playerMap.delete(t.name);
      }
    }

    if (!playerMap.has(key)) {
      playerMap.set(key, {
        name: t.name,
        puuid: t.puuid,
        profileIcon: null,
        games: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        champions: new Map(),
        lastPlayed: 0,
      });
    }

    const entry = playerMap.get(key)!;
    // Update name and icon to the most recent version
    if (r.game_creation > entry.lastPlayed) {
      entry.name = t.name;
      if (r.profile_icon != null) entry.profileIcon = r.profile_icon;
    }
    entry.games++;
    if (r.win) entry.wins++;
    entry.kills += r.kills;
    entry.deaths += r.deaths;
    entry.assists += r.assists;
    entry.lastPlayed = Math.max(entry.lastPlayed, r.game_creation);

    entry.champions.set(r.champion_id, (entry.champions.get(r.champion_id) || 0) + 1);
  }

  return Array.from(playerMap.entries())
    .filter(([, p]) => p.games >= MIN_SHARED_GAMES)
    .map(([key, p]) => ({
      key,
      name: p.name,
      puuid: p.puuid,
      profileIcon: p.profileIcon,
      games: p.games,
      wins: p.wins,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      champions: Array.from(p.champions.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([champion_id, games]) => ({ champion_id, games })),
      lastPlayed: p.lastPlayed,
    }))
    .sort((a, b) => b.games - a.games);
}

// Every game we played alongside one teammate, from both sides: our stored
// stats for the row plus the teammate's own line in that game.
export function getTeammateDetail(key: string): { player: any; matches: any[] } | null {
  const tracked = getAllPuuids().filter(Boolean);
  if (tracked.length === 0) return null;
  const ph = tracked.map(() => "?").join(", ");
  const { join, where } = teammateJoinSql(ph);

  const queueWhere: string[] = [];
  const queueParams: any[] = [];
  applyQueueFilter(queueWhere, queueParams, undefined);

  const rows = db
    .prepare(`
    SELECT g.game_id, g.queue_id, g.game_creation, g.game_duration, g.is_remake, g.favorite,
           g.puuid, g.game_version,
           ps.champion_id, ps.win, ps.kills, ps.deaths, ps.assists,
           ps.double_kills, ps.triple_kills, ps.quadra_kills, ps.penta_kills,
           ps.total_damage_dealt, ps.total_damage_taken, ps.total_heal, ps.gold_earned,
           ps.score, ps.score_badge,
           ps.item0, ps.item1, ps.item2, ps.item3, ps.item4, ps.item5,
           (SELECT GROUP_CONCAT(ga.augment_id) FROM game_augments ga WHERE ga.game_id = g.game_id ORDER BY ga.slot) as augment_ids,
           ${MAX_STAT_COLUMNS},
           t.participant_id AS f_participant_id, t.puuid AS f_puuid,
           t.game_name AS f_game_name, t.tag_line AS f_tag_line, t.profile_icon AS f_profile_icon,
           t.champion_id AS f_champion_id, t.win AS f_win,
           t.kills AS f_kills, t.deaths AS f_deaths, t.assists AS f_assists,
           t.total_damage_dealt AS f_total_damage_dealt,
           t.total_damage_taken AS f_total_damage_taken,
           t.total_heal AS f_total_heal,
           t.score AS f_score, t.score_badge AS f_score_badge
    FROM games g
    JOIN player_stats ps ON g.game_id = ps.game_id
    ${join}
    WHERE g.is_remake = 0 AND ${where}
      ${queueWhere.length > 0 ? `AND ${queueWhere.join(" AND ")}` : ""}
    ORDER BY g.game_creation DESC, t.participant_id
  `)
    .all(...tracked, ...tracked, ...queueParams) as any[];

  interface ChampionTotals {
    games: number;
    wins: number;
    kills: number;
    deaths: number;
    assists: number;
  }

  const matches: any[] = [];
  const champions = new Map<number, ChampionTotals>();
  const player = {
    key,
    name: key,
    puuid: null as string | null,
    profileIcon: null as number | null,
    games: 0,
    wins: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    champions: [] as ({ champion_id: number } & ChampionTotals)[],
    lastPlayed: 0,
  };

  const matchedGames = new Set<number>();
  for (const row of rows) {
    if (matchedGames.has(row.game_id)) continue;

    const name = participantDisplayName({
      game_name: row.f_game_name,
      tag_line: row.f_tag_line,
      participant_id: row.f_participant_id,
    });
    const entry = { puuid: row.f_puuid as string | null, name };
    // Older games can be missing puuids; once we know who we're looking at,
    // match those on name too - the same merge the Friends list does.
    const isMatch =
      teammateKey(entry) === key ||
      (player.games > 0 && entry.puuid == null && entry.name === player.name);
    if (!isMatch) continue;
    matchedGames.add(row.game_id);

    // Rows are newest-first, so the first hit carries the current name and icon
    if (player.games === 0) {
      player.name = name;
      player.puuid = entry.puuid;
      player.profileIcon = row.f_profile_icon;
      player.lastPlayed = row.game_creation;
    } else if (player.profileIcon == null) {
      player.profileIcon = row.f_profile_icon;
    }

    player.games++;
    if (row.f_win) player.wins++;
    player.kills += row.f_kills;
    player.deaths += row.f_deaths;
    player.assists += row.f_assists;

    if (!champions.has(row.f_champion_id)) {
      champions.set(row.f_champion_id, { games: 0, wins: 0, kills: 0, deaths: 0, assists: 0 });
    }
    const champ = champions.get(row.f_champion_id)!;
    champ.games++;
    if (row.f_win) champ.wins++;
    champ.kills += row.f_kills;
    champ.deaths += row.f_deaths;
    champ.assists += row.f_assists;

    const {
      f_participant_id,
      f_puuid,
      f_game_name,
      f_tag_line,
      f_profile_icon,
      f_champion_id,
      f_win,
      f_kills,
      f_deaths,
      f_assists,
      f_total_damage_dealt,
      f_total_damage_taken,
      f_total_heal,
      f_score,
      f_score_badge,
      ...rest
    } = row;
    matches.push({
      ...rest,
      friend: {
        champion_id: f_champion_id,
        win: f_win ? 1 : 0,
        kills: f_kills,
        deaths: f_deaths,
        assists: f_assists,
        total_damage_dealt: f_total_damage_dealt,
        total_damage_taken: f_total_damage_taken,
        total_heal: f_total_heal,
        score: f_score ?? null,
        score_badge: f_score_badge ?? null,
      },
    });
  }

  if (player.games === 0) return null;

  player.champions = Array.from(champions.entries())
    .map(([champion_id, totals]) => ({ champion_id, ...totals }))
    .sort((a, b) => b.games - a.games);

  return { player, matches };
}

export function getChampionItemStats(
  championId: number,
  patches?: string[],
  queue?: number,
): { item_id: number; picks: number; wins: number }[] {
  const extraWhere: string[] = [];
  const extraParams: any[] = [];
  applyPatchFilter(extraWhere, extraParams, patches);
  applyQueueFilter(extraWhere, extraParams, queue);
  const extraSql = extraWhere.length > 0 ? ` AND ${extraWhere.join(" AND ")}` : "";
  const itemCols = ["item0", "item1", "item2", "item3", "item4", "item5", "item6"];
  const excludedList = EXCLUDED_ITEM_IDS.join(", ");
  const subquery = (col: string) =>
    `SELECT ps.${col} as item_id, ps.win FROM player_stats ps JOIN games g ON ps.game_id = g.game_id WHERE ps.champion_id = ? AND ps.${col} IS NOT NULL AND ps.${col} > 0 AND ps.${col} NOT IN (${excludedList}) AND g.is_remake = 0${extraSql}`;
  const params = itemCols.flatMap(() => [championId, ...extraParams]);
  return db
    .prepare(`
    SELECT item_id, COUNT(*) as picks, SUM(win) as wins
    FROM (
      ${itemCols.map(subquery).join("\n      UNION ALL\n      ")}
    )
    GROUP BY item_id
    ORDER BY picks DESC
  `)
    .all(...params) as any[];
}

export function getDatabase(): Database.Database {
  return db;
}

// ---- Community upload ----

// A game is uploadable once it has a platform (dedup key), a patch, and
// extracted participant rows, and hasn't been sent or rejected before.
// Remakes carry no stat value and are skipped entirely.
const PENDING_UPLOAD_WHERE = `
  g.is_remake = 0
  AND g.platform_id IS NOT NULL
  AND g.game_version IS NOT NULL
  AND g.queue_id IN (${MAYHEM_QUEUE_IDS.join(", ")})
  AND g.upload_eligible = 1
  AND g.game_id NOT IN (SELECT game_id FROM uploaded_games)
  AND EXISTS (SELECT 1 FROM participants p WHERE p.game_id = g.game_id)`;

export interface PendingUploadGame {
  game_id: number;
  platform_id: string;
  queue_id: number;
  game_version: string;
  game_duration: number;
  game_creation: number;
  participants: {
    participant_id: number;
    team_id: number;
    champion_id: number;
    win: number;
    kills: number;
    deaths: number;
    assists: number;
    double_kills: number;
    triple_kills: number;
    quadra_kills: number;
    penta_kills: number;
    largest_killing_spree: number;
    total_damage_dealt: number;
    total_damage_taken: number;
    gold_earned: number;
    total_heal: number;
    item0: number | null;
    item1: number | null;
    item2: number | null;
    item3: number | null;
    item4: number | null;
    item5: number | null;
    item6: number | null;
    augments: { slot: number; augment_id: number }[];
    itemEvents: { game_time: number; action: string; item_id: number; count: number }[];
  }[];
}

// The next batch of games for the anonymous community upload. Identity
// columns (puuid, names, icons) are deliberately never selected here - this
// is the complete set of data that leaves the machine.
export function getPendingUploadGames(limit: number): PendingUploadGame[] {
  const games = db
    .prepare(`
    SELECT g.game_id, g.platform_id, g.queue_id, g.game_version, g.game_duration, g.game_creation
    FROM games g
    WHERE ${PENDING_UPLOAD_WHERE}
    ORDER BY g.game_creation
    LIMIT ?
  `)
    .all(limit) as any[];

  const partStmt = db.prepare(`
    SELECT participant_id, team_id, champion_id, win, kills, deaths, assists,
           double_kills, triple_kills, quadra_kills, penta_kills, largest_killing_spree,
           total_damage_dealt, total_damage_taken, gold_earned, total_heal,
           item0, item1, item2, item3, item4, item5, item6
    FROM participants WHERE game_id = ? ORDER BY participant_id
  `);
  const augStmt = db.prepare(`
    SELECT participant_id, slot, augment_id
    FROM participant_augments WHERE game_id = ? ORDER BY participant_id, slot
  `);

  // Free handouts never belong in the community build paths, so they're
  // dropped here rather than filtered by every consumer downstream
  const eventStmt = db.prepare(`
    SELECT participant_id, game_time, action, item_id, count
    FROM item_events
    WHERE game_id = ? AND action IN ('add', 'remove')
      AND item_id NOT IN (${EXCLUDED_ITEM_IDS.join(", ")})
    ORDER BY participant_id, game_time
  `);

  return games.map((g) => {
    const participants = partStmt.all(g.game_id) as any[];
    const augments = augStmt.all(g.game_id) as {
      participant_id: number;
      slot: number;
      augment_id: number;
    }[];
    const byParticipant = new Map<number, { slot: number; augment_id: number }[]>();
    for (const a of augments) {
      let list = byParticipant.get(a.participant_id);
      if (!list) byParticipant.set(a.participant_id, (list = []));
      list.push({ slot: a.slot, augment_id: a.augment_id });
    }
    // Build-order events (live-tracked games only) ride along with the
    // upload; augment-name events stay local
    const events = eventStmt.all(g.game_id) as {
      participant_id: number;
      game_time: number;
      action: string;
      item_id: number;
      count: number;
    }[];
    const eventsByParticipant = new Map<number, typeof events>();
    for (const e of events) {
      let list = eventsByParticipant.get(e.participant_id);
      if (!list) eventsByParticipant.set(e.participant_id, (list = []));
      list.push(e);
    }
    for (const p of participants) {
      p.augments = byParticipant.get(p.participant_id) ?? [];
      p.itemEvents = eventsByParticipant.get(p.participant_id) ?? [];
    }
    return { ...g, participants };
  });
}

export function markGameUploads(results: { gameId: number; status: "done" | "rejected" }[]): void {
  const stmt = db.prepare(
    "INSERT OR REPLACE INTO uploaded_games (game_id, status, uploaded_at) VALUES (?, ?, ?)",
  );
  const tx = db.transaction(() => {
    for (const r of results) stmt.run(r.gameId, r.status, Date.now());
  });
  tx();
}

export function getUploadCounts(): { uploaded: number; rejected: number; pending: number } {
  const uploaded = db
    .prepare("SELECT COUNT(*) as c FROM uploaded_games WHERE status = 'done'")
    .get() as { c: number };
  const rejected = db
    .prepare("SELECT COUNT(*) as c FROM uploaded_games WHERE status = 'rejected'")
    .get() as { c: number };
  const pending = db
    .prepare(`SELECT COUNT(*) as c FROM games g WHERE ${PENDING_UPLOAD_WHERE}`)
    .get() as { c: number };
  return { uploaded: uploaded.c, rejected: rejected.c, pending: pending.c };
}

// Forget what was uploaded, so a future opt-in starts a fresh full upload -
// used after the user deletes their remote contributions.
export function clearUploadMarks(): void {
  db.prepare("DELETE FROM uploaded_games").run();
}

// ---- Settings ----

export function getSetting(key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value);
}

// ---- Export / Import ----

export function exportAllData(): {
  version: number;
  summoner?: any | null;
  summoners?: any[];
  games: any[];
} {
  const summoners = db.prepare("SELECT * FROM summoner").all();
  const rows = db.prepare("SELECT raw_json, puuid FROM games WHERE raw_json IS NOT NULL").all() as {
    raw_json: string | Buffer;
    puuid: string;
  }[];
  const games = rows.map((r) => {
    const game = unpackRaw(r.raw_json);
    game._ownerPuuid = r.puuid;
    return game;
  });
  return { version: 3, summoners, games };
}

export function importData(data: any): number {
  if (data.version >= 3) {
    for (const s of data.summoners ?? []) {
      upsertSummoner(s);
    }
    let imported = 0;
    for (const game of data.games ?? []) {
      const puuid = game._ownerPuuid || data.summoners?.[0]?.puuid;
      if (!puuid) continue;
      if (insertGameFull(game, puuid, false)) imported++;
    }
    return imported;
  }
  // v2 fallback: single summoner
  const puuid = data.summoner?.puuid;
  if (!puuid) return 0;
  upsertSummoner(data.summoner);
  let imported = 0;
  for (const game of data.games ?? []) {
    if (insertGameFull(game, puuid, false)) imported++;
  }
  return imported;
}

// ---- Repair ----

// Rebuild everything derived from raw_json for each game's current owner:
// player_stats (champion, KDA, items), augments, the remake flag, and the
// score under the current formula. Heals games whose owner puuid changed
// during repair (their stored stats still described the old participant) and
// doubles as a manual "rescore now" for formula changes.
function rebuildDerivedStats(): number {
  const rows = db
    .prepare(`
      SELECT g.game_id, g.puuid, g.game_duration, g.raw_json,
             ps.champion_id, ps.kills, ps.deaths, ps.assists
      FROM games g
      LEFT JOIN player_stats ps ON g.game_id = ps.game_id
      WHERE g.raw_json IS NOT NULL
    `)
    .all() as {
    game_id: number;
    puuid: string;
    game_duration: number;
    raw_json: string | Buffer;
    champion_id: number | null;
    kills: number | null;
    deaths: number | null;
    assists: number | null;
  }[];

  const upsertStats = db.prepare(`
    INSERT OR REPLACE INTO player_stats (
      game_id, champion_id, win, kills, deaths, assists,
      double_kills, triple_kills, quadra_kills, penta_kills,
      total_damage_dealt, total_damage_taken, gold_earned, total_heal,
      largest_killing_spree, item0, item1, item2, item3, item4, item5, item6,
      score, score_badge
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const updateRemake = db.prepare("UPDATE games SET is_remake = ? WHERE game_id = ?");
  const deleteAugments = db.prepare("DELETE FROM game_augments WHERE game_id = ?");
  const insertAugment = db.prepare(
    "INSERT OR IGNORE INTO game_augments (game_id, slot, augment_id) VALUES (?, ?, ?)",
  );

  let rebuilt = 0;
  const tx = db.transaction(() => {
    for (const row of rows) {
      try {
        const raw = unpackRaw(row.raw_json);
        const parts = extractParticipants(raw);
        // Owner puuid unknown (old imports): findOwnerRow falls back to
        // matching the stored stats row, same as the puuid backfill migration.
        const owner = findOwnerRow(parts, row.puuid || null, row);
        if (!owner) continue;

        const isRemake = detectRemake(row.game_duration, raw) ? 1 : 0;
        updateRemake.run(isRemake, row.game_id);
        if (!isRemake) scoreParticipants(parts);

        upsertStats.run(
          row.game_id,
          owner.championId,
          owner.win,
          owner.kills,
          owner.deaths,
          owner.assists,
          owner.doubleKills,
          owner.tripleKills,
          owner.quadraKills,
          owner.pentaKills,
          owner.totalDamageDealt,
          owner.totalDamageTaken,
          owner.goldEarned,
          owner.totalHeal,
          owner.largestKillingSpree,
          ...owner.items,
          owner.score,
          owner.scoreBadge,
        );

        deleteAugments.run(row.game_id);
        for (const a of owner.augments) {
          insertAugment.run(row.game_id, a.slot, a.augmentId);
        }

        replaceParticipantRows(row.game_id, parts);
        rebuilt++;
      } catch {
        /* ignore parse errors */
      }
    }
  });
  tx();

  // Stamp the startup-backfill keys - the rebuild just did their work
  setSetting("score_formula_version", scoreFormulaKey());
  setSetting("augment_slots", String(AUGMENT_SLOTS));
  setSetting("participants_version", PARTICIPANTS_SCHEMA_VERSION);
  return rebuilt;
}

export function repairPuuids(): {
  repairedGames: number;
  discoveredAccounts: number;
  rebuiltGames: number;
} {
  // Step 1: Parse all games and collect participant puuids per game
  const games = db
    .prepare("SELECT game_id, raw_json FROM games WHERE raw_json IS NOT NULL")
    .all() as { game_id: number; raw_json: string }[];

  const puuidToGames = new Map<string, Set<number>>();
  const gameToPuuids = new Map<number, Set<string>>();

  for (const game of games) {
    try {
      const raw = unpackRaw(game.raw_json);
      const participants = raw.participants || [];
      const identities = raw.participantIdentities || [];
      const puuidsInGame = new Set<string>();

      for (let i = 0; i < participants.length; i++) {
        const p = participants[i];
        const identity = identities[i];
        const pPuuid = p.puuid || identity?.player?.puuid;
        if (pPuuid && !/^0+(-0+)*$/.test(pPuuid)) {
          puuidsInGame.add(pPuuid);
          if (!puuidToGames.has(pPuuid)) {
            puuidToGames.set(pPuuid, new Set());
          }
          puuidToGames.get(pPuuid)!.add(game.game_id);
        }
      }

      gameToPuuids.set(game.game_id, puuidsInGame);
    } catch {
      continue;
    }
  }

  // Step 2: Sort puuids by frequency (most games first)
  const sortedPuuids = Array.from(puuidToGames.entries()).sort((a, b) => b[1].size - a[1].size);

  // Step 3: Greedily identify user accounts - a puuid is a user account if it
  // never co-occurs in the same game as an already-identified user account.
  // This filters out friends (who always appear alongside a user account)
  // while correctly identifying alt accounts (which never share a game).
  const userPuuids = new Set<string>();

  for (const [puuid, gameIds] of sortedPuuids) {
    let coOccurs = false;
    for (const gameId of gameIds) {
      const puuidsInGame = gameToPuuids.get(gameId)!;
      for (const userPuuid of userPuuids) {
        if (puuidsInGame.has(userPuuid)) {
          coOccurs = true;
          break;
        }
      }
      if (coOccurs) break;
    }

    if (!coOccurs) {
      userPuuids.add(puuid);
    }
  }

  // Step 4: For each game, find which user account is present and update puuid
  const updateStmt = db.prepare("UPDATE games SET puuid = ? WHERE game_id = ?");
  let repairedGames = 0;

  for (const game of games) {
    try {
      const raw = unpackRaw(game.raw_json);
      const participants = raw.participants || [];
      const identities = raw.participantIdentities || [];

      for (let i = 0; i < participants.length; i++) {
        const p = participants[i];
        const identity = identities[i];
        const pPuuid = p.puuid || identity?.player?.puuid;
        if (pPuuid && userPuuids.has(pPuuid)) {
          updateStmt.run(pPuuid, game.game_id);
          repairedGames++;
          break;
        }
      }
    } catch {
      continue;
    }
  }

  // Step 5: Upsert discovered summoners using the most recent name from raw_json
  const upsertStmt = db.prepare(`
    INSERT OR IGNORE INTO summoner (puuid, game_name, tag_line, summoner_id, account_id, updated_at)
    VALUES (?, ?, ?, NULL, NULL, ?)
  `);

  for (const puuid of userPuuids) {
    const gameIds = puuidToGames.get(puuid)!;
    let latestName: string | null = null;
    let latestTagLine: string | null = null;
    let latestCreation = 0;

    for (const game of games) {
      if (!gameIds.has(game.game_id)) continue;
      try {
        const raw = unpackRaw(game.raw_json);
        const creation = raw.gameCreation || 0;
        if (creation <= latestCreation) continue;

        const participants = raw.participants || [];
        const identities = raw.participantIdentities || [];
        for (let i = 0; i < participants.length; i++) {
          const p = participants[i];
          const identity = identities[i];
          const pPuuid = p.puuid || identity?.player?.puuid;
          if (pPuuid === puuid) {
            const name =
              identity?.player?.gameName ||
              identity?.player?.summonerName ||
              p.summonerName ||
              p.riotIdGameName ||
              null;
            if (name) {
              latestName = name;
              latestTagLine = identity?.player?.tagLine || p.riotIdTagline || null;
              latestCreation = creation;
            }
            break;
          }
        }
      } catch {
        continue;
      }
    }

    upsertStmt.run(puuid, latestName, latestTagLine, Date.now());
  }

  // Step 6: Rebuild stats, augments, remake flags, and scores from raw_json
  // now that game ownership is settled.
  const rebuiltGames = rebuildDerivedStats();

  return { repairedGames, discoveredAccounts: userPuuids.size, rebuiltGames };
}

// ── Augment analytics (extended stats, schema v2) ───────────────────────────
