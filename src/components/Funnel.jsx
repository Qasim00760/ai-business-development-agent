const STEPS = [
  { key: 'found', label: 'Leads found' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'replied', label: 'Replied' },
  { key: 'interested', label: 'Interested' },
  { key: 'meetings', label: 'Meetings booked' },
];

// Horizontal funnel: each bar is sized against the number of leads found.
export default function Funnel({ funnel }) {
  const top = Math.max(1, funnel?.found || 0);
  return (
    <div className="space-y-3">
      {STEPS.map((s, i) => {
        const value = funnel?.[s.key] || 0;
        const prev = i === 0 ? null : funnel?.[STEPS[i - 1].key] || 0;
        const width = Math.max(value ? 2 : 0, Math.round((value / top) * 100));
        return (
          <div key={s.key} className="grid grid-cols-[120px_1fr_88px] items-center gap-3 text-sm">
            <span className="text-ink-2">{s.label}</span>
            <div className="h-7 rounded-md bg-slate-100">
              {value > 0 && (
                <div className="flex h-7 items-center rounded-md bg-brand px-2 text-xs font-semibold text-white transition-all" style={{ width: `${width}%`, opacity: 1 - i * 0.12 }}>
                  {width > 8 ? value : ''}
                </div>
              )}
            </div>
            <span className="text-right tabular-nums text-muted">
              <span className="font-semibold text-ink">{value}</span>
              {prev !== null && prev > 0 ? ` · ${Math.round((value / prev) * 100)}%` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}
