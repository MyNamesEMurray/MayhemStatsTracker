// Which patches the prerendered champion pages are built from.
//
// All of them was the first answer, and it made every build slower than the
// last. This reaches back only until there is enough to go on: at least a few
// patches, then more while the sample is short, up to a limit that keeps the
// download from ever growing past a fixed size.
export const MIN_PATCHES = 5;
export const MAX_PATCHES = 12;
export const ENOUGH_GAMES = 100_000;

// `patches` is newest first
export function patchWindow(patches: string[], gamesOn: (patch: string) => number): string[] {
  const chosen: string[] = [];
  let games = 0;
  for (const patch of patches.slice(0, MAX_PATCHES)) {
    if (chosen.length >= MIN_PATCHES && games >= ENOUGH_GAMES) break;
    chosen.push(patch);
    games += gamesOn(patch);
  }
  return chosen;
}
