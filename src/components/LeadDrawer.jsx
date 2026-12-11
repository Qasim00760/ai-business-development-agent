import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { LEAD_STATUS, REPLY_TYPE, dateTime, fullName, initials } from '../lib/format';
import { Avatar, Badge, Drawer, ErrorNote, Spinner, StatusBadge } from './ui';
import ActivityList from './ActivityList';

function Info({ label, children }) {
  if (!children) return null;
  return (
    <div>
      <p className="label">{label}</p>
      <div className="mt-1 text-sm text-ink">{children}</div>
    </div>
  );
}

function BookForm({ lead, onBooked }) {
  const [start, setStart] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function book() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/leads/${lead.id}/book`, { start: new Date(start).toISOString() });
      if (r.error) throw new Error(r.error);
      onBooked();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-medium text-amber-900">This lead asked for a different time.</p>
      <p className="mt-0.5 text-sm text-amber-800">Pick the time you agreed and the agent books it and confirms by email.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input type="datetime-local" className="input w-auto" value={start} onChange={(e) => setStart(e.target.value)} />
        <button type="button" className="btn-primary" disabled={!start || busy} onClick={book}>
          {busy && <Spinner />} Book meeting
        </button>
      </div>
      <div className="mt-2">
        <ErrorNote error={error} />
      </div>
    </div>
  );
}

export default function LeadDrawer({ leadId, onClose }) {
  const { data: lead, loading, reload } = useApi(leadId ? `/leads/${leadId}` : null);
  return (
    <Drawer open={Boolean(leadId)} onClose={onClose} title="Lead">
      {loading || !lead ? (
        <div className="p-6">
          <Spinner className="h-5 w-5 text-muted" />
        </div>
      ) : (
        <div className="space-y-6 p-6">
          <div className="flex items-start gap-3">
            <Avatar text={initials(lead)} className="h-11 w-11 text-sm" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold">{fullName(lead)}</h3>
                <StatusBadge map={LEAD_STATUS} value={lead.status} />
              </div>
              <p className="text-sm text-muted">
                {lead.title}
                {lead.company ? ` at ${lead.company}` : ''}
              </p>
            </div>
          </div>

          {lead.status === 'scheduling' && lead.messages.some((m) => m.direction === 'in' && m.status === 'needs_review') && <BookForm lead={lead} onBooked={reload} />}

          <div className="grid grid-cols-2 gap-4">
            <Info label="Email">{lead.email || 'Not found'}</Info>
            <Info label="Company website">
              {lead.domain && (
                <a href={`https://${lead.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                  {lead.domain} <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </Info>
            <Info label="Location">{lead.location}</Info>
            <Info label="Company size">{lead.company_size}</Info>
            <Info label="Source">{lead.source}</Info>
            <Info label="Priority">{lead.priority ? `${lead.priority} of 5` : ''}</Info>
          </div>

          {lead.summary && (
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="label">Research brief</p>
              <p className="mt-1.5 text-sm leading-relaxed text-ink">{lead.summary}</p>
              {lead.signals && <p className="mt-2 text-sm text-ink-2">Signals: {lead.signals}</p>}
              {lead.enrichment?.priority_reason && <p className="mt-1 text-xs text-muted">{lead.enrichment.priority_reason}</p>}
            </div>
          )}

          {Object.keys(lead.qualification?.answers || {}).length > 0 && (
            <div>
              <p className="label mb-2">Qualifying answers</p>
              <dl className="divide-y divide-line rounded-lg border border-line">
                {Object.entries(lead.qualification.answers).map(([q, a]) => (
                  <div key={q} className="grid grid-cols-[1fr_1fr] gap-3 px-4 py-2.5 text-sm">
                    <dt className="text-muted">{q}</dt>
                    <dd>{a || 'Not answered'}</dd>
                  </div>
                ))}
              </dl>
              {lead.qualification.reason && <p className="mt-2 text-xs text-muted">{lead.qualification.reason}</p>}
            </div>
          )}

          <div>
            <p className="label mb-2">Conversation</p>
            {lead.messages.filter((m) => ['sent', 'received', 'needs_review', 'scheduled'].includes(m.status)).length ? (
              <div className="space-y-3">
                {lead.messages
                  .filter((m) => ['sent', 'received', 'needs_review', 'scheduled'].includes(m.status))
                  .map((m) => (
                    <div key={m.id} className={`rounded-lg border p-4 ${m.direction === 'in' ? 'border-brand/25 bg-brand-soft/40' : 'border-line bg-white'}`}>
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                        <span className="font-medium text-ink">{m.direction === 'in' ? fullName(lead) : 'You'}</span>
                        <span>{dateTime(m.sent_at || m.scheduled_at || m.created_at)}</span>
                        {m.status === 'scheduled' && <Badge tone="blue">Scheduled</Badge>}
                        {m.status === 'needs_review' && <Badge tone="amber">Needs review</Badge>}
                        {m.classification && REPLY_TYPE[m.classification] && <Badge tone={REPLY_TYPE[m.classification].tone}>{REPLY_TYPE[m.classification].label}</Badge>}
                      </div>
                      <p className="text-sm font-medium">{m.subject}</p>
                      <p className="mail-body mt-1 text-sm text-ink-2">{m.body}</p>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="text-sm text-muted">No emails yet.</p>
            )}
          </div>

          <div>
            <p className="label mb-3">Activity</p>
            <ActivityList events={lead.events} />
          </div>
        </div>
      )}
    </Drawer>
  );
}
