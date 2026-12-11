import { Check } from 'lucide-react';

export const STAGES = [
  { id: 'find', label: 'Find leads', statuses: ['draft', 'researching'] },
  { id: 'review', label: 'Review leads', statuses: ['awaiting_lead_approval'] },
  { id: 'research', label: 'Research', statuses: ['enriching'] },
  { id: 'message', label: 'Approve message', statuses: ['awaiting_message_approval'] },
  { id: 'write', label: 'Write emails', statuses: ['drafting', 'ready'] },
  { id: 'send', label: 'Send and follow up', statuses: ['running', 'paused'] },
  { id: 'done', label: 'Finished', statuses: ['completed'] },
];

export function stageIndex(status) {
  const i = STAGES.findIndex((s) => s.statuses.includes(status));
  return i < 0 ? 0 : i;
}

export default function StageRail({ status }) {
  const current = stageIndex(status);
  return (
    <ol className="grid grid-cols-7 gap-1.5">
      {STAGES.map((s, i) => {
        const done = i < current || status === 'completed';
        const active = i === current && status !== 'completed';
        return (
          <li key={s.id} className="min-w-0">
            <div className={`h-1.5 rounded-full ${done ? 'bg-brand' : active ? 'bg-brand/50' : 'bg-slate-200'}`} />
            <div className="mt-2 flex items-center gap-1.5">
              {done ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-brand" />
              ) : (
                <span className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold ${active ? 'bg-brand text-white' : 'bg-slate-200 text-muted'}`}>{i + 1}</span>
              )}
              <span className={`truncate text-xs ${active ? 'font-semibold text-ink' : done ? 'text-ink-2' : 'text-muted'}`}>{s.label}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
