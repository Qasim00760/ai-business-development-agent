import { useState } from 'react';
import { Inbox as InboxIcon } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { REPLY_TYPE, fullName, initials, timeAgo } from '../lib/format';
import { Avatar, Badge, Empty, ErrorNote, PageHeader, Spinner } from '../components/ui';
import LeadDrawer from '../components/LeadDrawer';

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'interested', label: 'Interested' },
  { id: 'question', label: 'Questions' },
  { id: 'not_interested', label: 'Not interested' },
  { id: 'out_of_office', label: 'Out of office' },
  { id: 'auto_reply', label: 'Automatic' },
  { id: 'unsubscribe', label: 'Opted out' },
];

export default function Inbox() {
  const [filter, setFilter] = useState('');
  const { data, error, loading } = useApi(`/inbox${filter ? `?type=${filter}` : ''}`, { poll: 30000 });
  const [selected, setSelected] = useState(null);
  const [leadId, setLeadId] = useState(null);
  const current = data?.find((m) => m.id === selected) || data?.[0];

  return (
    <>
      <PageHeader title="Inbox" subtitle="Every reply, already sorted by the reply agent." />
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => {
              setFilter(f.id);
              setSelected(null);
            }}
            className={`rounded-full border px-3 py-1 text-sm transition ${filter === f.id ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink-2 hover:bg-slate-50'}`}
          >
            {f.label}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
      {loading && !data && <Spinner className="h-5 w-5 text-muted" />}
      {data && !data.length && (
        <div className="card">
          <Empty icon={InboxIcon} title="No replies here" text="Replies are checked every few minutes once a campaign is sending." />
        </div>
      )}
      {data?.length > 0 && (
        <div className="card grid min-h-[480px] overflow-hidden md:grid-cols-[340px_1fr]">
          <ul className="divide-y divide-line border-b border-line md:border-b-0 md:border-r">
            {data.map((m) => {
              const type = REPLY_TYPE[m.classification];
              return (
                <li key={m.id}>
                  <button type="button" onClick={() => setSelected(m.id)} className={`flex w-full gap-3 px-4 py-3 text-left transition ${current?.id === m.id ? 'bg-brand-soft/50' : 'hover:bg-slate-50'}`}>
                    <Avatar text={initials(m.lead)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium">{fullName(m.lead)}</p>
                        <span className="shrink-0 text-xs text-muted">{timeAgo(m.created_at)}</span>
                      </div>
                      <p className="truncate text-xs text-muted">{m.lead?.company}</p>
                      <p className="mt-1 line-clamp-1 text-sm text-ink-2">{m.body}</p>
                      {type && (
                        <div className="mt-1.5">
                          <Badge tone={type.tone}>{type.label}</Badge>
                        </div>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          {current && (
            <div className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-semibold">{current.subject}</p>
                  <p className="text-sm text-muted">
                    From {fullName(current.lead)} ({current.lead?.email}) · {current.campaign_name}
                  </p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => setLeadId(current.lead_id)}>
                  Open lead
                </button>
              </div>
              {current.classification_note && (
                <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-ink-2">
                  <span className="font-medium text-ink">Agent note: </span>
                  {current.classification_note}
                </p>
              )}
              <p className="mail-body mt-5 text-sm leading-relaxed">{current.body}</p>
            </div>
          )}
        </div>
      )}
      <LeadDrawer leadId={leadId} onClose={() => setLeadId(null)} />
    </>
  );
}
