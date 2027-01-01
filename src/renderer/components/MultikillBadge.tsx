interface MultikillBadgeProps {
  doubles: number;
  triples: number;
  quadras: number;
  pentas: number;
}

export default function MultikillBadge({ doubles, triples, quadras, pentas }: MultikillBadgeProps) {
  const badges: { label: string; count: number; color: string }[] = [];

  if (doubles > 0)
    badges.push({ label: "DOUBLE", count: doubles, color: "bg-sky-500/20 text-sky-400" });
  if (triples > 0)
    badges.push({ label: "TRIPLE", count: triples, color: "bg-violet-500/20 text-violet-300" });
  if (quadras > 0)
    badges.push({ label: "QUADRA", count: quadras, color: "bg-fuchsia-500/20 text-fuchsia-300" });
  if (pentas > 0)
    badges.push({ label: "PENTA", count: pentas, color: "bg-red-500/20 text-red-400" });

  if (badges.length === 0) return null;

  return (
    <div className="flex gap-1 flex-wrap">
      {badges.map(({ label, count, color }) => (
        <span key={label} className={`achievement ${color}`}>
          {label}
          {count > 1 ? ` ×${count}` : ""}
        </span>
      ))}
    </div>
  );
}
