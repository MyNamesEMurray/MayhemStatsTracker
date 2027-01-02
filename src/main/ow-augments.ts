import { app } from "electron";
import { parseOfferedAugments } from "../shared/offered-augments";

// Prototype: read the augments being offered from Overwolf's game-events feed.
//
// Riot's own Live Client Data API never says which three augments are on the
// selection screen. Overwolf's feed does, as the `augments` info update, but
// only when the app runs on ow-electron (`npm run dev:ow`). Under plain
// Electron `app.overwolf` does not exist and none of this does anything.

const LOL_GAME_ID = 5426;
const FEATURES = ["augments", "match_info", "gameMode"];

// The slice of ow-electron's API this file touches, so the plain Electron
// build does not need Overwolf's type packages.
interface Gep {
  on(event: string, listener: (...args: any[]) => void): this;
  setRequiredFeatures(gameId: number, features: string[]): Promise<void>;
}
interface OverwolfApi {
  packages: {
    gep: Gep;
    on(event: string, listener: (...args: any[]) => void): unknown;
  };
}

let offered: string[] = [];

export function getOfferedAugments(): string[] {
  return offered;
}

export function startOverwolfAugments(onChange: () => void): void {
  const ow = (app as unknown as { overwolf?: OverwolfApi }).overwolf;
  if (!ow?.packages) return;
  console.log("[ow] running on ow-electron, waiting for the game events package");

  const set = (next: string[]) => {
    if (next.join("\n") === offered.join("\n")) return;
    offered = next;
    console.log(`[ow] offered augments: ${next.length ? next.join(" | ") : "(none)"}`);
    onChange();
  };

  ow.packages.on("failed-to-initialize", (_e, name) =>
    console.error(`[ow] package ${name} failed to initialize`),
  );
  ow.packages.on("ready", (_e, name, version) => {
    console.log(`[ow] package ${name} ready (${version})`);
    if (name !== "gep") return;
    const gep = ow.packages.gep;

    gep.on("game-detected", (e, gameId, gameName) => {
      console.log(`[ow] game detected: ${gameName} (${gameId})`);
      if (gameId !== LOL_GAME_ID) return;
      e.enable();
      gep
        .setRequiredFeatures(LOL_GAME_ID, FEATURES)
        .then(() => console.log(`[ow] features set: ${FEATURES.join(", ")}`))
        .catch((err) => console.error("[ow] setRequiredFeatures failed:", err));
    });
    gep.on("elevated-privileges-required", (_e, gameId) =>
      console.error(
        `[ow] game ${gameId} runs as administrator, so events need this app elevated too`,
      ),
    );
    gep.on("error", (_e, gameId, error) => console.error(`[ow] gep error (${gameId}):`, error));
    gep.on("game-exit", (_e, gameId) => {
      if (gameId === LOL_GAME_ID) set([]);
    });
    gep.on("new-game-event", (_e, gameId, data) => {
      if (gameId === LOL_GAME_ID) console.log("[ow] event:", JSON.stringify(data));
    });
    gep.on("new-info-update", (_e, gameId, data) => {
      if (gameId !== LOL_GAME_ID) return;
      // Logged raw: the point of the prototype is to see what the feed sends
      console.log("[ow] info:", JSON.stringify(data));
      if (data?.key === "augments") set(parseOfferedAugments(data.value));
      // A pick ends the offer; the next one arrives as a new `augments` update
      else if (data?.key === "picked_augment") set([]);
    });
  });
}
