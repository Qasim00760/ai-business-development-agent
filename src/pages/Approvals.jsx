import { useEffect, useState } from 'react';
import { Check, ListChecks, Send, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { dateTime, fullName } from '../lib/format';
import { Badge, Empty, ErrorNote, PageHeader, Spinner } from '../components/ui';
import LeadDrawer from '../components/LeadDrawer';

const KIND_TEXT = {
  answer: 'Answer to a question',
  first: 'First email',
};

function ApprovalCard({ item, onDone, openLead }) {
  const [subject, setSubject] = useState(item.subject || '');
  const [body, setBody] = useState(item.body || '');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const incoming = item.direction === 'in';

  async function act(kind) {
    setBusy(kind);
    setError(null);
    try {
      await api.post(`/messages/${item.id}/${kind}`, incoming ? {} : { subject, body });
      onDone();
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  }

  return (
    <article className="card p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone={incoming ? 'violet' : 'amber'}>{incoming ? 'Reply to handle' : KIND_TEXT[item.kind] || 'Email to check'}</Badge>
        <button type="button" className="text-sm font-medium hover:text-brand" onClick={() => openLead(item.lead_id)}>
          {fullName(item.lead)}
        </button>
        <span className="text-sm text-muted">
          {item.lead?.company} · {item.campaign_name}
        </span>
        <span className="ml-auto text-xs text-muted">{dateTime(item.created_at)}</span>
      </div>
      {item.classification_note && <p className="mb-3 text-sm text-ink-2">{item.classification_note}</p>}
      {incoming ? (
        <div className="rounded-lg bg-slate-50 p-4">
          <p className="text-sm font-medium">{item.subject}</p>
          <p className="mail-body mt-1 text-sm text-ink-2">{item.body}</p>
        </div>
      ) : (
        <div className="rounded-lg border border-line">
          <input className="w-full border-b border-line px-4 py-2.5 text-sm font-medium outline-none" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" />
          <textarea className="min-h-[170px] w-full resize-y rounded-b-lg px-4 py-3 text-sm leading-relaxed outline-none" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Email body" />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <ErrorNote error={error} />
        {incoming ? (
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => act('approve')}>
            {busy ? <Spinner /> : <Check className="h-4 w-4" />} Mark as handled
          </button>
        ) : (
          <>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => act('discard')}>
              <X className="h-4 w-4" /> Discard
            </button>
            <button type="button" className="btn-primary" disabled={busy || !body.trim()} onClick={() => act('approve')}>
              {busy === 'approve' ? <Spinner /> : item.kind === 'first' ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
              {item.kind === 'first' ? 'Approve' : `Send to ${item.lead?.first_name || 'lead'}`}
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export default function Approvals({ onChange }) {
  const { data, error, loading, reload } = useApi('/approvals', { poll: 30000 });
  const [leadId, setLeadId] = useState(null);
  useEffect(() => {
    if (data) onChange?.(data.length);
  }, [data, onChange]);
  return (
    <>
      <PageHeader title="Approvals" subtitle="Anything the agents will not send or decide without you." />
      {loading && !data && <Spinner className="h-5 w-5 text-muted" />}
      <ErrorNote error={error} />
      {data && !data.length && (
        <div className="card">
          <Empty icon={ListChecks} title="Nothing to review" text="Answers to questions, unclear replies and drafts that need a check land here." />
        </div>
      )}
      <div className="space-y-4">
        {data?.map((item) => (
          <ApprovalCard key={item.id} item={item} onDone={reload} openLead={setLeadId} />
        ))}
      </div>
      <LeadDrawer leadId={leadId} onClose={() => setLeadId(null)} />
    </>
  );
}

