// Oldest bucket first. Omit an incomplete series instead of showing false quiet hours.
export function hourlyCalls(calls: { at: string }[], total: number | null, now: number) {
  if (calls.length !== total) return null;
  const buckets = Array<number>(24).fill(0);
  for (const call of calls) {
    const age = Math.floor((now - Date.parse(call.at)) / 3_600_000);
    if (!Number.isFinite(age) || age < 0 || age >= 24) return null;
    buckets[23 - age]++;
  }
  return buckets;
}
