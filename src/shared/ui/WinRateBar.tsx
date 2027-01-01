import { MIN_SAMPLE } from "../score";

// The rate meter, shared by the desktop app and mayhemstats.com: a 6px bar on
// a neutral track. Fill and label both carry outcome colours - green
// at 50% and above, red below - so a losing record reads as one at a glance.
// Small samples mute the label (with a "*") and halve the fill's opacity, so a
// lucky 3-0 never wears a confident green.
export default function WinRateBar({
  wins,
  total,
  meterFrom,
}: {
  wins: number;
  total: number;
  // Where the meter starts being drawn. In the packed champion-page tables a
  // phone's width is worth more to the entry's name than to a 32px bar, so
  // those pass "sm" and show the percentage alone until there is room.
  meterFrom?: "sm";
}) {
  const rate = total > 0 ? (wins / total) * 100 : 0;
  const lowSample = total < MIN_SAMPLE;
  const winning = rate >= 50;

  return (
    <div
      className="win-meter flex items-center gap-2"
      title={lowSample ? `Only ${total} game${total === 1 ? "" : "s"} - small sample` : undefined}
    >
      {/* The track floors at 32px rather than 64: flex-1 gives it the room
          wherever there is any, and the wider floor overflowed the narrower
          cells in the app's friend and champion panels. (Tailwind scans
          comments as well as code, so no class name is spelled out here.) */}
      <div
        className={`win-track flex-1 h-1.5 rounded bg-lol-border min-w-8 ${
          meterFrom === "sm" ? "hidden sm:block" : ""
        }`}
      >
        <div
          className={`h-full rounded transition-all ${winning ? "bg-lol-win" : "bg-lol-loss"} ${
            lowSample ? "opacity-50" : ""
          }`}
          style={{ width: `${rate}%` }}
        />
      </div>
      <span
        className={`text-xs font-medium w-[3.25rem] shrink-0 inline-flex justify-end whitespace-nowrap ${
          lowSample ? "text-lol-text" : winning ? "text-lol-win" : "text-lol-loss"
        }`}
      >
        {/* The asterisk gets a slot of its own, occupied or not, so the %
            signs line up down the column instead of every starred row
            shunting its number a character to the left. Tabular figures keep
            the digits in step too. */}
        <span className="tabular-nums">{rate.toFixed(1)}%</span>
        <span className="w-2 text-left" aria-hidden={!lowSample}>
          {lowSample ? "*" : ""}
        </span>
      </span>
    </div>
  );
}
