import { useMemo, useState } from "react";
import type { MatchDetail, ParsedParticipant } from "../lib/types";
import { parseParticipants, groupByTeam } from "../lib/participants";
import { getChampionName } from "../hooks/useChampions";
import { formatKDA, kdaRatio, kdaStringColor, scoreRampColor } from "../lib/format";
import { EXCLUDED_ITEM_ID_SET } from "../../shared/items";
import { computeMatchScores, type PlayerScore } from "../../shared/opScore";
import ChampionIcon from "../../shared/ui/ChampionIcon";
import AugmentIcon from "../../shared/ui/AugmentIcon";
import ItemIcon from "./ItemIcon";

export default function MatchScoreboard({
  detail,
  champData,
  puuids,
}: {
  detail: MatchDetail;
  champData: any;
  puuids: string[] | null;
}) {
  const [section, setSection] = useState("Scoreboard");
  const participants = useMemo(
    () => (detail.raw ? parseParticipants(detail.raw, puuids) : []),
    [detail, puuids],
  );
  const teams = useMemo(() => groupByTeam(participants), [participants]);
  const scores = useMemo(() => {
    const classes: Record<number, string | undefined> = {};
    for (const p of participants) classes[p.championId] = champData?.[p.championId]?.class;
    return computeMatchScores(participants, classes);
  }, [participants, champData]);

  const gameMaxStats = useMemo(() => {
    let dmg = 0,
      taken = 0,
      gold = 0,
      heal = 0;
    for (const p of participants) {
      if (p.totalDamageDealtToChampions > dmg) dmg = p.totalDamageDealtToChampions;
      if (p.totalDamageTaken > taken) taken = p.totalDamageTaken;
      if (p.goldEarned > gold) gold = p.goldEarned;
      if (p.totalHeal > heal) heal = p.totalHeal;
    }
    return { dmg: dmg || 1, taken: taken || 1, gold: gold || 1, heal: heal || 1 };
  }, [participants]);

  if (participants.length === 0) {
    return (
      <div className="text-sm text-lol-text text-center py-4">Full game data not available.</div>
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex justify-between items-center flex-wrap gap-3">
        <div className="section-switch">
          {["Scoreboard", "Augments", "Build path"].map((name) => (
            <button key={name} aria-pressed={section === name} onClick={() => setSection(name)}>
              {name}
            </button>
          ))}
        </div>
        {section === "Scoreboard" && (
          <p className="text-xs">Damage to champions · Same scale for both teams</p>
        )}
      </div>
      {section === "Scoreboard" &&
        Array.from(teams.entries()).map(([teamId, players]) => (
          <TeamScoreboard
            key={teamId}
            teamId={teamId}
            players={players}
            maxStats={gameMaxStats}
            champData={champData}
            scores={scores}
            patch={detail.game.game_version}
          />
        ))}
      {section === "Augments" && (
        <div className="rounded-lg bg-lol-card divide-y divide-lol-border">
          {participants.map((p) => (
            <div key={p.participantId} className="flex gap-3 items-center p-3">
              <ChampionIcon championId={p.championId} size={30} />
              <div
                className={
                  "w-32 shrink-0 truncate text-xs " +
                  (p.isSelf ? "text-lol-gold" : "text-lol-text-bright")
                }
              >
                {p.summonerName}
              </div>
              <div className="flex gap-4 flex-wrap">
                {p.augments.length ? (
                  p.augments.map((id, index) => (
                    <AugmentIcon key={index} augmentId={id} size={24} showName />
                  ))
                ) : (
                  <span className="text-xs">No augments recorded</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {section === "Build path" && !detail.itemEvents?.length && (
        <p className="text-sm py-3">
          No purchase timeline recorded. Enable “Watch games while you play” in Settings for future
          matches.
        </p>
      )}
      {section === "Build path" && (detail.itemEvents?.length ?? 0) > 0 && (
        <BuildOrders
          events={detail.itemEvents!}
          participants={participants}
          champData={champData}
          patch={detail.game.game_version}
        />
      )}
    </div>
  );
}

// Timeline of item purchases per player, captured live while the game was
// played - only present on games recorded by the build-order watcher
function BuildOrders({
  events,
  participants,
  champData,
  patch,
}: {
  events: NonNullable<MatchDetail["itemEvents"]>;
  participants: ParsedParticipant[];
  champData: any;
  patch?: string | null;
}) {
  const byParticipant = useMemo(() => {
    const map = new Map<number, typeof events>();
    for (const e of events) {
      if (e.action === "remove") continue;
      if (e.item_id !== null && EXCLUDED_ITEM_ID_SET.has(e.item_id)) continue;
      const list = map.get(e.participant_id) ?? [];
      list.push(e);
      map.set(e.participant_id, list);
    }
    return map;
  }, [events]);

  return (
    <div className="rounded-xl border border-lol-border/60 bg-lol-card overflow-hidden">
      <div className="px-3 py-[7px] border-b border-lol-border/60">
        <span className="text-xs font-bold text-lol-text-bright">Build orders</span>
        <span className="ml-2 text-[11px] text-lol-text">recorded live during the game</span>
      </div>
      <div className="divide-y divide-lol-border/40">
        {participants.map((p) => {
          const list = byParticipant.get(p.participantId);
          if (!list || list.length === 0) return null;
          return (
            <div key={p.participantId} className="flex items-center gap-2.5 px-3 py-2">
              <div className="flex items-center gap-1.5 w-36 shrink-0">
                <ChampionIcon championId={p.championId} size={22} />
                <span className="text-[12px] text-lol-text-bright truncate">
                  {getChampionName(champData, p.championId)}
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-x-1.5 gap-y-1">
                {list.map((e, i) =>
                  e.action === "augment" ? (
                    <span
                      key={i}
                      className="rounded bg-lol-gold/10 border border-lol-gold/25 px-1.5 py-0.5 text-[10px] text-lol-gold"
                      title={`Augment gained at ${Math.floor(e.game_time / 60)}m`}
                    >
                      {e.detail}
                    </span>
                  ) : (
                    <span key={i} className="flex flex-col items-center gap-0.5">
                      <ItemIcon itemId={e.item_id ?? 0} size={20} patch={patch} />
                      <span className="text-[9px] leading-none text-lol-text">
                        {Math.floor(e.game_time / 60)}m
                      </span>
                    </span>
                  ),
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TeamScoreboard({
  teamId,
  players,
  maxStats,
  champData,
  scores,
  patch,
}: {
  teamId: number;
  players: ParsedParticipant[];
  maxStats: { dmg: number; taken: number; gold: number; heal: number };
  champData: any;
  scores: Map<number, PlayerScore>;
  patch?: string | null;
}) {
  const isWin = players[0]?.win ?? false;

  return (
    <div className="rounded-xl border border-lol-border/60 bg-lol-card overflow-hidden">
      {/* Team header */}
      <div
        className={`px-3 py-[7px] border-b border-lol-border/60 ${isWin ? "bg-lol-win/[0.08]" : "bg-lol-loss/[0.08]"}`}
      >
        <span className={`text-xs font-bold ${isWin ? "text-lol-win" : "text-lol-loss"}`}>
          {players.some((p) => p.isSelf) ? "Your team" : "Team " + (teamId === 100 ? "1" : "2")} ·{" "}
          {isWin ? "Victory" : "Defeat"} · {players.reduce((sum, p) => sum + p.kills, 0)} kills
        </span>
      </div>

      {/* Column headers */}
      <div className="scoreboard-grid px-3 py-1.5 border-b border-lol-border/50 text-[10px] text-lol-text uppercase tracking-[0.08em]">
        <span></span>
        <span>Player</span>
        <span className="text-center">Score</span>
        <span className="text-center">KDA</span>
        <span>Damage</span>
        <span className="sb-taken">Taken</span>
        <span className="sb-gold text-right">Gold</span>
        <span className="sb-heal text-right">Heal</span>
        <span>Items</span>
        <span>Augments</span>
      </div>

      {/* Player rows */}
      {players.map((p) => (
        <PlayerRow
          key={p.participantId}
          player={p}
          maxStats={maxStats}
          champData={champData}
          score={scores.get(p.participantId)}
          patch={patch}
        />
      ))}
    </div>
  );
}

function ScoreboardBar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <div className="text-xs tabular-nums text-lol-text-bright">
      {value.toLocaleString()}
      <div className="mt-1 h-1 rounded bg-lol-border">
        <div
          className={color + " h-full rounded"}
          style={{ width: Math.min(100, (value / max) * 100) + "%" }}
        />
      </div>
    </div>
  );
}

function PlayerRow({
  player: p,
  maxStats,
  champData,
  score,
  patch,
}: {
  player: ParsedParticipant;
  maxStats: { dmg: number; taken: number; gold: number; heal: number };
  champData: any;
  score?: PlayerScore;
  patch?: string | null;
}) {
  const kda = kdaRatio(p.kills, p.deaths, p.assists);

  return (
    <div
      className={`scoreboard-grid px-3 py-[7px] border-b border-lol-border/30 last:border-b-0 ${
        p.isSelf ? "shadow-[inset_2px_0_var(--color-lol-gold)] bg-lol-gold/5" : ""
      }`}
    >
      {/* Champion */}
      <ChampionIcon championId={p.championId} size={32} />

      {/* Player name */}
      <div className="min-w-0">
        <div
          title={p.summonerName}
          className={`text-xs truncate ${p.isSelf ? "text-lol-gold font-semibold" : "text-lol-text-bright"}`}
        >
          {p.summonerName}
        </div>
        <div className="text-[10px] text-lol-text truncate">
          {getChampionName(champData, p.championId)}
          {p.isSelf && <span className="ml-2 text-lol-gold font-bold">YOU</span>}
        </div>
      </div>

      {/* Score */}
      <div className="text-center">
        <div
          className={`text-xs font-bold ${score ? scoreRampColor(score.score) : "text-lol-text"}`}
        >
          {score ? score.score.toFixed(1) : "-"}
        </div>
        {score?.badge && (
          <div
            className={`text-[9px] font-bold leading-[15px] px-[5px] rounded w-fit mx-auto ${
              score.badge === "MVP"
                ? "bg-amber-400/20 text-amber-300"
                : "bg-purple-500/20 text-purple-400"
            }`}
          >
            {score.badge}
          </div>
        )}
      </div>

      {/* KDA */}
      <div className="text-center">
        <div className="text-xs text-lol-text-bright">
          {formatKDA(p.kills, p.deaths, p.assists)}
        </div>
        <div className={`text-[10px] font-semibold ${kdaStringColor(kda)}`}>{kda}</div>
      </div>

      {/* Damage dealt */}
      <ScoreboardBar
        value={p.totalDamageDealtToChampions}
        max={maxStats.dmg}
        color={p.isSelf ? "bg-lol-gold" : "bg-[#7392af]"}
      />

      {/* Damage taken */}
      <div className="sb-taken">
        <ScoreboardBar value={p.totalDamageTaken} max={maxStats.taken} color="bg-sky-400/50" />
      </div>

      {/* Gold */}
      <div className="sb-gold text-right text-[11px] text-lol-text-bright">
        {p.goldEarned >= 1000 ? `${(p.goldEarned / 1000).toFixed(1)}k` : p.goldEarned}
      </div>

      {/* Heal */}
      <div className="sb-heal text-right text-[11px] text-lol-text-bright">
        {p.totalHeal >= 1000 ? `${(p.totalHeal / 1000).toFixed(1)}k` : p.totalHeal}
      </div>

      {/* Items */}
      <div className="flex gap-0.5">
        {p.items.slice(0, 6).map((itemId, i) => (
          <ItemIcon key={i} itemId={itemId} size={20} patch={patch} />
        ))}
        <div className="ml-0.5">
          <ItemIcon itemId={p.items[6] ?? 0} size={20} patch={patch} />
        </div>
      </div>

      {/* Augments */}
      <div className="grid grid-cols-[repeat(auto-fill,20px)] gap-0.5">
        {p.augments.map((augId, i) => (
          <AugmentIcon key={i} augmentId={augId} size={20} />
        ))}
      </div>
    </div>
  );
}
