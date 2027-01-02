// The augments on offer right now, as Overwolf's game-events feed reports them.
//
// The feed's `augments` info update carries up to three slots:
//   {"augment_1":{"name":"..."},"augment_2":{"name":"..."},"augment_3":{"name":"..."}}
// sometimes as an object and sometimes as that object serialized to a string.
// Slots come back in card order, and an empty name means an empty slot.
export function parseOfferedAugments(value: unknown): string[] {
  let parsed = value;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return [];
    }
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const slots = Object.entries(parsed as Record<string, unknown>)
    .filter(([key]) => /^augment_\d+$/.test(key))
    .sort(([a], [b]) => Number(a.slice(8)) - Number(b.slice(8)));
  const names: string[] = [];
  for (const [, slot] of slots) {
    const name = (slot as { name?: unknown } | null)?.name;
    if (typeof name === "string" && name.trim()) names.push(name.trim());
  }
  return names;
}
