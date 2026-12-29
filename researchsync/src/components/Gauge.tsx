export function Gauge({ value, size = 132, color = "#059669" }: { value: number; size?: number; color?: string }) {
  const v = Math.max(0, Math.min(1, value));
  const r = 52;
  const c = Math.PI * r; // half circle length
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 132 82" aria-label={`Similarity ${Math.round(v * 100)}%`}>
      <path d="M14 70 A52 52 0 0 1 118 70" fill="none" stroke="#e5e7eb" strokeWidth="14" strokeLinecap="round" />
      <path
        d="M14 70 A52 52 0 0 1 118 70"
        fill="none"
        stroke={color}
        strokeWidth="14"
        strokeLinecap="round"
        strokeDasharray={`${c * v} ${c}`}
        style={{ transition: "stroke-dasharray .8s cubic-bezier(.2,.8,.2,1)" }}
      />
      <text x="66" y="66" textAnchor="middle" className="" fontWeight={800} fontSize="26" fill="#111827">
        {Math.round(v * 100)}%
      </text>
    </svg>
  );
}

/** Two-part bar: meaning (semantic) and wording (lexical). */
export function ScoreBars({ semantic, lexical }: { semantic: number; lexical: number }) {
  const row = (label: string, v: number, cls: string) => (
    <div className="flex items-center gap-2">
      <span className="w-16 text-[10px] font-bold uppercase tracking-wide text-mute">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full border border-gray-200 bg-paper">
        <div className={`h-full ${cls}`} style={{ width: `${Math.round(Math.max(0, v) * 100)}%` }} />
      </div>
      <span className="w-9 text-right font-mono text-[11px] font-bold">{Math.round(Math.max(0, v) * 100)}%</span>
    </div>
  );
  return (
    <div className="space-y-1">
      {row("Meaning", semantic, "bg-primary")}
      {row("Wording", lexical, "bg-emerald-300")}
    </div>
  );
}
