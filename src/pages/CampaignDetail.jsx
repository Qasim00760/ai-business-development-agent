import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Papa from 'papaparse';
import { ArrowLeft, Check, FileUp, Pause, Play, RefreshCw, Search, Send, Trash2, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { CAMPAIGN_STATUS, LEAD_STATUS, REPLY_TYPE, dateTime, fullName, initials, tickSummary } from '../lib/format';
import { Avatar, Badge, Empty, ErrorNote, PageHeader, Spinner, StatusBadge, Tabs } from '../components/ui';
import StageRail from '../components/StageRail';
import Funnel from '../components/Funnel';
import ActivityList from '../components/ActivityList';
import LeadDrawer from '../components/LeadDrawer';

function Panel({ title, text, children, actions }) {
  return (
    <section className="card p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="label text-brand">Next step</p>
          <h2 className="mt-1 text-lg font-semibold">{title}</h2>
          {text && <p className="mt-1 max-w-2xl text-sm text-muted">{text}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

const SOURCE = { csv: 'CSV', apollo: 'Apollo', hunter: 'Hunter', manual: 'Manual' };

function TargetSummary({ campaign }) {
  const t = campaign.target || {};
  const rows = [
    ['Job titles', (t.titles || []).join(', ')],
    ['Industry', t.industry],
    ['Company size', (t.companySizes || []).join(', ')],
    ['Locations', (t.locations || []).join(', ')],
    ['Keywords', (t.keywords || []).join(', ')],
    ['Leads wanted', t.leadCount],
  ].filter(([, v]) => v);
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="label">{k}</dt>
          <dd className="mt-1 text-sm">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function CsvButton({ campaignId, onDone, label = 'Import CSV' }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (res) => {
        try {
          const r = await api.post(`/campaigns/${campaignId}/import`, { rows: res.data });
          onDone(r);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
          e.target.value = '';
        }
      },
      error: (err) => {
        setError(err);
        setBusy(false);
      },
    });
  }
  return (
    <>
      <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={pick} />
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Spinner /> : <FileUp className="h-4 w-4" />} {label}
      </button>
      {error && <span className="text-sm text-red-700">{error.message}</span>}
    </>
  );
}

function FindLeads({ campaign, session, reload }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const canSearch = session?.sources?.apollo || session?.sources?.hunter;
  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/campaigns/${campaign.id}/research`);
      setResult(r);
      reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title="Find matching leads"
      text={canSearch ? 'The research agent searches the lead database with your target list. You review the list before anything else happens.' : 'No lead database key is set yet. Import a CSV with first name, last name, title, company, website and email columns.'}
      actions={
        <>
          <CsvButton campaignId={campaign.id} onDone={reload} />
          {canSearch && (
            <button type="button" className="btn-primary" disabled={busy || campaign.status === 'researching'} onClick={run}>
              {busy ? <Spinner /> : <Search className="h-4 w-4" />} Find leads
            </button>
          )}
        </>
      }
    >
      <TargetSummary campaign={campaign} />
      <div className="mt-4 space-y-2">
        <ErrorNote error={error} />
        {result?.errors?.length ? <ErrorNote error={result.errors.join(' ')} /> : null}
        {result && !result.added && !result.errors?.length && <p className="text-sm text-muted">No new leads matched. Try wider titles or more company sizes.</p>}
      </div>
    </Panel>
  );
}

function ReviewLeads({ campaign, reload, openLead }) {
  const { data: leads, reload: reloadLeads } = useApi(`/campaigns/${campaign.id}/leads?status=found,approved,rejected`);
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (leads && picked === null) setPicked(new Set(leads.filter((l) => l.status !== 'rejected').map((l) => l.id)));
  }, [leads, picked]);

  if (!leads || !picked) return <Spinner className="h-5 w-5 text-muted" />;
  const toggle = (id) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  async function approve() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/campaigns/${campaign.id}/leads/review`, {
        approve: [...picked],
        reject: leads.filter((l) => !picked.has(l.id)).map((l) => l.id),
        finish: true,
      });
      reload();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }
  return (
    <Panel
      title={`Review ${leads.length} leads`}
      text="Untick anyone who is not a fit. Only the ticked leads are researched and contacted."
      actions={
        <>
          <CsvButton campaignId={campaign.id} onDone={() => reloadLeads()} label="Add from CSV" />
          <button type="button" className="btn-primary" disabled={!picked.size || busy} onClick={approve}>
            {busy ? <Spinner /> : <Check className="h-4 w-4" />} Approve {picked.size} leads
          </button>
        </>
      }
    >
      <ErrorNote error={error} />
      <div className="-mx-6 overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead className="border-y border-line bg-slate-50/70">
            <tr>
              <th className="table-head w-10 pl-6">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={picked.size === leads.length}
                  onChange={(e) => setPicked(new Set(e.target.checked ? leads.map((l) => l.id) : []))}
                  className="h-4 w-4 accent-[var(--color-brand)]"
                />
              </th>
              <th className="table-head">Person</th>
              <th className="table-head">Company</th>
              <th className="table-head">Email</th>
              <th className="table-head">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {leads.map((l) => (
              <tr key={l.id} className={picked.has(l.id) ? '' : 'bg-slate-50/60 text-muted'}>
                <td className="table-cell pl-6">
                  <input type="checkbox" aria-label={`Select ${fullName(l)}`} checked={picked.has(l.id)} onChange={() => toggle(l.id)} className="h-4 w-4 accent-[var(--color-brand)]" />
                </td>
                <td className="table-cell">
                  <button type="button" className="text-left font-medium hover:text-brand" onClick={() => openLead(l.id)}>
                    {fullName(l)}
                  </button>
                  <p className="text-xs text-muted">{l.title}</p>
                </td>
                <td className="table-cell">
                  {l.company}
                  <p className="text-xs text-muted">{l.domain}</p>
                </td>
                <td className="table-cell text-ink-2">{l.email || <span className="text-muted">Found during research</span>}</td>
                <td className="table-cell text-muted">{SOURCE[l.source] || l.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

// Runs a batch endpoint again and again until nothing is left, showing progress.
function useBatchRunner(url, active, onFinish, attempt = 0) {
  const [state, setState] = useState({ running: false, done: 0, remaining: null, error: null });
  const stop = useRef(false);
  useEffect(() => {
    if (!active) return undefined;
    stop.current = false;
    let done = 0;
    (async () => {
      setState({ running: true, done: 0, remaining: null, error: null });
      for (let i = 0; i < 60 && !stop.current; i++) {
        try {
          const r = await api.post(url);
          done += r.processed || 0;
          setState({ running: true, done, remaining: r.remaining, error: null });
          if (!r.remaining) break;
        } catch (err) {
          setState((s) => ({ ...s, running: false, error: err }));
          return;
        }
      }
      if (!stop.current) {
        setState((s) => ({ ...s, running: false }));
        onFinish();
      }
    })();
    return () => {
      stop.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, active, attempt]);
  return state;
}

function Progress({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-muted">
        {done} of {total} done
      </p>
    </div>
  );
}

function Enriching({ campaign, reload }) {
  const total = campaign.report.funnel.approved;
  const [attempt, setAttempt] = useState(0);
  const state = useBatchRunner(`/campaigns/${campaign.id}/enrich`, true, reload, attempt);
  const done = state.remaining === null ? 0 : Math.max(0, total - state.remaining);
  return (
    <Panel title="Researching each lead" text="The enrichment agent finds work emails, reads each company's website and recent news, and writes a short brief for the outreach agent.">
      <Progress done={done} total={total} />
      <div className="mt-3">
        <ErrorNote error={state.error} />
        {state.error && (
          <button type="button" className="btn-secondary mt-3" onClick={() => setAttempt((n) => n + 1)}>
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        )}
      </div>
    </Panel>
  );
}

function SampleReview({ campaign, reload }) {
  const sample = campaign.sample;
  const [subject, setSubject] = useState(sample?.subject || '');
  const [body, setBody] = useState(sample?.body || '');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    setSubject(sample?.subject || '');
    setBody(sample?.body || '');
  }, [sample?.id, sample?.subject, sample?.body]);

  if (!sample) {
    return (
      <Panel title="Write a sample email" text="The outreach agent writes one email first so you can check the style.">
        <button type="button" className="btn-primary" onClick={() => api.post(`/campaigns/${campaign.id}/sample`).then(reload)}>
          Write sample
        </button>
      </Panel>
    );
  }
  const lead = sample.lead || {};
  async function act(kind) {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'approve') await api.post(`/campaigns/${campaign.id}/sample/approve`, { subject, body });
      else await api.post(`/campaigns/${campaign.id}/sample`, { feedback });
      setFeedback('');
      reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Panel title="Check the sample email" text="Every lead gets an email written in this style. Edit it, or tell the agent what to change and it writes it again.">
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <aside className="rounded-lg bg-slate-50 p-4">
          <div className="flex items-center gap-3">
            <Avatar text={initials(lead)} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{fullName(lead)}</p>
              <p className="truncate text-xs text-muted">
                {lead.title} at {lead.company}
              </p>
            </div>
          </div>
          {lead.summary && <p className="mt-4 text-sm leading-relaxed text-ink-2">{lead.summary}</p>}
          {lead.enrichment?.hooks?.length ? (
            <div className="mt-4">
              <p className="label">Details used</p>
              <ul className="mt-1.5 space-y-1 text-sm text-ink-2">
                {lead.enrichment.hooks.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
        <div>
          <div className="rounded-lg border border-line">
            <div className="flex items-center gap-3 border-b border-line px-4 py-2.5 text-sm">
              <span className="w-14 text-muted">To</span>
              <span>{lead.email}</span>
            </div>
            <div className="flex items-center gap-3 border-b border-line px-4 py-1.5 text-sm">
              <span className="w-14 text-muted">Subject</span>
              <input className="flex-1 border-0 py-1 outline-none" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <textarea className="min-h-[260px] w-full resize-y rounded-b-lg px-4 py-3 text-sm leading-relaxed outline-none" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input className="input min-w-[220px] flex-1" placeholder="What should change? For example: shorter, less formal, mention their new store" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
            <button type="button" className="btn-secondary" disabled={!feedback.trim() || busy} onClick={() => act('retry')}>
              {busy === 'retry' ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Write again
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => act('approve')}>
              {busy === 'approve' ? <Spinner /> : <Check className="h-4 w-4" />} Approve this style
            </button>
          </div>
          <div className="mt-3">
            <ErrorNote error={error} />
          </div>
        </div>
      </div>
    </Panel>
  );
}

function Drafting({ campaign, reload }) {
  const [attempt, setAttempt] = useState(0);
  const state = useBatchRunner(`/campaigns/${campaign.id}/draft`, true, reload, attempt);
  const waiting = state.remaining ?? campaign.report.statusCounts.enriched ?? 0;
  const drafted = (campaign.report.statusCounts.drafted || 0) + state.done;
  return (
    <Panel title="Writing an email for every lead" text="Each email follows the style you approved and uses that lead's research brief.">
      <Progress done={drafted} total={drafted + waiting} />
      <div className="mt-3">
        <ErrorNote error={state.error} />
        {state.error && (
          <button type="button" className="btn-secondary mt-3" onClick={() => setAttempt((n) => n + 1)}>
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
        )}
      </div>
    </Panel>
  );
}

function Ready({ campaign, reload, setTab }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const s = campaign.settings || {};
  const ready = campaign.report.statusCounts.drafted || 0;
  async function launch() {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/campaigns/${campaign.id}/launch`);
      reload();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }
  return (
    <Panel
      title={`${ready} emails are ready`}
      text={`They go out between ${s.sendWindowStart}:00 and ${s.sendWindowEnd}:00 (${s.timeZone}), at most ${s.dailyLimit} a day, a few minutes apart. Leads who do not reply get one follow up after ${s.followupDays} days.`}
      actions={
        <>
          <button type="button" className="btn-secondary" onClick={() => setTab('emails')}>
            Read the emails
          </button>
          <button type="button" className="btn-primary" disabled={busy || !ready} onClick={launch}>
            {busy ? <Spinner /> : <Send className="h-4 w-4" />} Start sending
          </button>
        </>
      }
    >
      {campaign.approvals > 0 && (
        <p className="mb-3 text-sm text-amber-800">
          {campaign.approvals} drafts need a look first. <Link to="/approvals" className="font-medium underline">Open approvals</Link>
        </p>
      )}
      <ErrorNote error={error} />
    </Panel>
  );
}

function Running({ campaign, reload }) {
  const { data: messages, reload: reloadMessages } = useApi(`/campaigns/${campaign.id}/messages`, { poll: 30000 });
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);
  const upcoming = (messages || []).filter((m) => m.status === 'scheduled').sort((a, b) => (a.scheduled_at < b.scheduled_at ? -1 : 1));
  const failed = (messages || []).filter((m) => m.status === 'failed');
  async function act(kind) {
    setBusy(kind);
    setNote(null);
    try {
      if (kind === 'run') {
        const r = await api.post('/worker/tick');
        const { text, errors } = tickSummary(r);
        setNote(errors.length ? { tone: 'error', text: errors.join(' ') } : { tone: 'info', text: `Agents ran. ${text}` });
      } else if (kind === 'retry') {
        const r = await api.post(`/campaigns/${campaign.id}/retry-failed`);
        setNote({ tone: 'info', text: `${r.queued} ${r.queued === 1 ? 'email is' : 'emails are'} back in the queue.` });
      } else {
        await api.post(`/campaigns/${campaign.id}/${kind}`);
      }
      reload();
      reloadMessages();
    } catch (err) {
      setNote({ tone: 'error', text: err.message });
    } finally {
      setBusy(null);
    }
  }
  const paused = campaign.status === 'paused';
  return (
    <Panel
      title={paused ? 'Campaign is paused' : campaign.status === 'completed' ? 'Campaign finished' : 'Campaign is running'}
      text={paused ? 'No emails go out until you resume.' : 'The agents send on schedule, check replies every few minutes, follow up once, and book meetings with interested leads.'}
      actions={
        campaign.status !== 'completed' && (
          <>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => act('run')}>
              {busy === 'run' ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Run agents now
            </button>
            {paused ? (
              <button type="button" className="btn-primary" disabled={busy} onClick={() => act('resume')}>
                <Play className="h-4 w-4" /> Resume
              </button>
            ) : (
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => act('pause')}>
                <Pause className="h-4 w-4" /> Pause
              </button>
            )}
          </>
        )
      }
    >
      {note && (
        <p className={`mb-4 rounded-lg px-3 py-2 text-sm ${note.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-ink-2'}`}>{note.text}</p>
      )}
      {failed.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-100 bg-red-50/60 px-4 py-3 text-sm">
          <p className="text-red-700">
            {failed.length} {failed.length === 1 ? 'email' : 'emails'} could not be sent. {/535|invalid login/i.test(failed[0].error || '') ? 'Gmail did not accept the login. Fix the App Password in Settings, then send them again.' : failed[0].error}
          </p>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => act('retry')}>
            {busy === 'retry' ? <Spinner /> : <Send className="h-4 w-4" />} Send again
          </button>
        </div>
      )}
      {upcoming.length > 0 && (
        <div>
          <p className="label mb-2">Next emails</p>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {upcoming.slice(0, 5).map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="truncate">{m.subject}</span>
                <span className="shrink-0 text-muted">
                  {m.kind === 'followup' ? 'Follow up · ' : ''}
                  {dateTime(m.scheduled_at)}
                </span>
              </li>
            ))}
          </ul>
          {upcoming.length > 5 && <p className="mt-2 text-xs text-muted">{upcoming.length - 5} more scheduled.</p>}
        </div>
      )}
    </Panel>
  );
}

function LeadsTab({ campaignId, openLead }) {
  const { data: leads } = useApi(`/campaigns/${campaignId}/leads`, { poll: 30000 });
  if (!leads) return <Spinner className="m-6 h-5 w-5 text-muted" />;
  if (!leads.length) return <Empty icon={Users} title="No leads yet" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px]">
        <thead className="border-b border-line bg-slate-50/70">
          <tr>
            <th className="table-head">Person</th>
            <th className="table-head">Company</th>
            <th className="table-head">Stage</th>
            <th className="table-head">Priority</th>
            <th className="table-head text-right">Last contact</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {leads.map((l) => (
            <tr key={l.id} className="cursor-pointer hover:bg-slate-50/60" onClick={() => openLead(l.id)}>
              <td className="table-cell">
                <p className="font-medium">{fullName(l)}</p>
                <p className="text-xs text-muted">{l.title}</p>
              </td>
              <td className="table-cell">
                {l.company}
                <p className="text-xs text-muted">{l.email}</p>
              </td>
              <td className="table-cell">
                <StatusBadge map={LEAD_STATUS} value={l.status} />
              </td>
              <td className="table-cell">
                {l.priority ? (
                  <span className="inline-flex gap-0.5" aria-label={`Priority ${l.priority} of 5`}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <span key={i} className={`h-1.5 w-3 rounded-full ${i <= l.priority ? 'bg-brand' : 'bg-slate-200'}`} />
                    ))}
                  </span>
                ) : (
                  <span className="text-muted">-</span>
                )}
              </td>
              <td className="table-cell text-right text-muted">{dateTime(l.last_contacted_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const MSG_STATUS = {
  draft: { label: 'Draft', tone: 'slate' },
  approved: { label: 'Ready', tone: 'blue' },
  needs_review: { label: 'Needs review', tone: 'amber' },
  scheduled: { label: 'Scheduled', tone: 'blue' },
  paused: { label: 'On hold', tone: 'slate' },
  sent: { label: 'Sent', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
  discarded: { label: 'Discarded', tone: 'slate' },
  received: { label: 'Received', tone: 'violet' },
};
const KIND = { first: 'First email', followup: 'Follow up', qualify: 'Questions', booking: 'Meeting times', confirm: 'Confirmation', answer: 'Answer', close: 'Close', reply: 'Reply' };

function EmailsTab({ campaignId }) {
  const { data } = useApi(`/campaigns/${campaignId}/messages`, { poll: 30000 });
  const [open, setOpen] = useState(null);
  if (!data) return <Spinner className="m-6 h-5 w-5 text-muted" />;
  if (!data.length) return <Empty icon={Send} title="No emails yet" />;
  return (
    <ul className="divide-y divide-line">
      {data.map((m) => (
        <li key={m.id}>
          <button type="button" className="flex w-full items-center gap-4 px-6 py-3 text-left hover:bg-slate-50/60" onClick={() => setOpen(open === m.id ? null : m.id)}>
            <span className="w-28 shrink-0 text-xs font-medium text-muted">{m.direction === 'in' ? 'Reply' : KIND[m.kind] || m.kind}</span>
            <span className="min-w-0 flex-1 truncate text-sm">{m.subject}</span>
            {m.classification && REPLY_TYPE[m.classification] && <Badge tone={REPLY_TYPE[m.classification].tone}>{REPLY_TYPE[m.classification].label}</Badge>}
            <StatusBadge map={MSG_STATUS} value={m.status} />
            <span className="hidden w-32 shrink-0 text-right text-xs text-muted sm:block">{dateTime(m.sent_at || m.scheduled_at || m.created_at)}</span>
          </button>
          {open === m.id && (
            <div className="bg-slate-50/70 px-6 py-4">
              <p className="mail-body text-sm text-ink-2">{m.body}</p>
              {m.error && <p className="mt-2 text-xs text-red-700">{m.error}</p>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function ReportTab({ campaign }) {
  const r = campaign.report;
  const rows = [
    ['Emails sent', r.emails.sent],
    ['First emails', r.emails.firstEmails],
    ['Follow ups', r.emails.followUps],
    ['Waiting to send', r.emails.scheduled],
    ['Failed to send', r.emails.failed],
    ['Replies received', r.emails.received],
  ];
  return (
    <div className="grid gap-8 p-6 lg:grid-cols-[1.4fr_1fr]">
      <div>
        <h3 className="mb-4 text-sm font-semibold">Funnel</h3>
        <Funnel funnel={r.funnel} />
        <div className="mt-6 grid grid-cols-3 gap-3">
          {[
            ['Reply rate', r.rates.replyRate],
            ['Interested', r.rates.positiveRate],
            ['Meeting rate', r.rates.meetingRate],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg bg-slate-50 px-4 py-3">
              <p className="label">{k}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums">{v}%</p>
            </div>
          ))}
        </div>
      </div>
      <div>
        <h3 className="mb-4 text-sm font-semibold">Emails</h3>
        <dl className="divide-y divide-line rounded-lg border border-line">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between px-4 py-2.5 text-sm">
              <dt className="text-ink-2">{k}</dt>
              <dd className="font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {Object.keys(r.replyTypes).length > 0 && (
          <>
            <h3 className="mb-3 mt-6 text-sm font-semibold">Replies by type</h3>
            <div className="flex flex-wrap gap-2">
              {Object.entries(r.replyTypes).map(([k, v]) => (
                <Badge key={k} tone={REPLY_TYPE[k]?.tone}>
                  {REPLY_TYPE[k]?.label || k}: {v}
                </Badge>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function EventsTab({ campaignId }) {
  const { data } = useApi(`/campaigns/${campaignId}/events`, { poll: 30000 });
  if (!data) return <Spinner className="m-6 h-5 w-5 text-muted" />;
  return (
    <div className="p-6">
      <ActivityList events={data} />
    </div>
  );
}

export default function CampaignDetail({ onChange }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: campaign, error, reload } = useApi(`/campaigns/${id}`, { poll: 20000 });
  const { data: session } = useApi('/session');
  const [tab, setTab] = useState('leads');
  const [leadId, setLeadId] = useState(null);

  const refresh = () => {
    reload();
    onChange?.();
  };

  if (error && !campaign) return <ErrorNote error={error} />;
  if (!campaign) return <Spinner className="h-5 w-5 text-muted" />;
  const s = campaign.status;

  async function remove() {
    if (!window.confirm(`Delete "${campaign.name}" and all of its leads and emails? This cannot be undone.`)) return;
    await api.del(`/campaigns/${campaign.id}`);
    navigate('/campaigns');
  }

  let step = null;
  if (s === 'draft' || s === 'researching') step = <FindLeads campaign={campaign} session={session} reload={refresh} />;
  else if (s === 'awaiting_lead_approval') step = <ReviewLeads campaign={campaign} reload={refresh} openLead={setLeadId} />;
  else if (s === 'enriching') step = <Enriching campaign={campaign} reload={refresh} />;
  else if (s === 'awaiting_message_approval') step = <SampleReview campaign={campaign} reload={refresh} />;
  else if (s === 'drafting') step = <Drafting campaign={campaign} reload={refresh} />;
  else if (s === 'ready') step = <Ready campaign={campaign} reload={refresh} setTab={setTab} />;
  else step = <Running campaign={campaign} reload={refresh} />;

  return (
    <>
      <Link to="/campaigns" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Campaigns
      </Link>
      <PageHeader
        title={campaign.name}
        subtitle={campaign.offer.length > 140 ? `${campaign.offer.slice(0, 140)}...` : campaign.offer}
        actions={
          <>
            <StatusBadge map={CAMPAIGN_STATUS} value={s} />
            <button type="button" className="btn-ghost px-2 text-muted" onClick={remove} aria-label="Delete campaign">
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        }
      />
      <div className="card mb-5 px-6 py-5">
        <StageRail status={s} />
      </div>
      {step}
      <section className="card mt-6 overflow-hidden">
        <div className="px-4">
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'leads', label: 'Leads', count: campaign.report.funnel.found },
              { id: 'emails', label: 'Emails', count: campaign.report.emails.sent },
              { id: 'report', label: 'Report' },
              { id: 'activity', label: 'Activity' },
            ]}
          />
        </div>
        {tab === 'leads' && <LeadsTab key={`${campaign.status}-${campaign.report.funnel.found}-${campaign.updated_at}`} campaignId={campaign.id} openLead={setLeadId} />}
        {tab === 'emails' && <EmailsTab key={`${campaign.status}-${campaign.report.emails.sent}-${campaign.sample_message_id}-${campaign.updated_at}`} campaignId={campaign.id} />}
        {tab === 'report' && <ReportTab campaign={campaign} />}
        {tab === 'activity' && <EventsTab campaignId={campaign.id} />}
      </section>
      <LeadDrawer leadId={leadId} onClose={() => setLeadId(null)} />
    </>
  );
}
