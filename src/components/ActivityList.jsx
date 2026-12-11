import { AGENTS, timeAgo } from '../lib/format';

const COLORS = {
  research: 'bg-sky-500',
  enrichment: 'bg-indigo-500',
  outreach: 'bg-violet-500',
  sender: 'bg-blue-500',
  followup: 'bg-fuchsia-500',
  replies: 'bg-amber-500',
  qualification: 'bg-emerald-500',
  scheduling: 'bg-teal-600',
  report: 'bg-slate-500',
  owner: 'bg-ink',
};

export default function ActivityList({ events = [], compact = false }) {
  if (!events.length) return <p className="px-1 py-6 text-center text-sm text-muted">Nothing has happened yet.</p>;
  return (
    <ol className="relative space-y-4 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-line">
      {events.map((e) => (
        <li key={e.id} className="relative pl-6">
          <span className={`absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full ring-4 ring-white ${COLORS[e.agent] || 'bg-slate-400'}`} />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium text-ink">{AGENTS[e.agent] || e.agent}</span>
            <span className="text-xs text-muted">{timeAgo(e.created_at)}</span>
          </div>
          <p className={`text-sm text-ink-2 ${compact ? 'line-clamp-2' : ''}`}>{e.detail || e.action.replace(/_/g, ' ')}</p>
        </li>
      ))}
    </ol>
  );
}
