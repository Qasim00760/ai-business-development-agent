import { useState } from 'react';
import { CheckCircle2, CircleDashed, RefreshCw, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { tickSummary, timeAgo } from '../lib/format';
import { ErrorNote, PageHeader, Spinner } from '../components/ui';

const ITEMS = [
  { key: 'database', name: 'Supabase database', env: 'SUPABASE_URL, SUPABASE_SECRET_KEY', use: 'Stores campaigns, leads, emails and meetings. Without it, data stays in a local file.' },
  { key: 'groq', name: 'Groq', env: 'GROQ_API_KEY', use: 'Main language model for research briefs, emails and reply sorting.' },
  { key: 'gemini', name: 'Gemini', env: 'GEMINI_API_KEY', use: 'Backup model when Groq is busy or out of free quota.' },
  { key: 'apollo', name: 'Apollo.io', env: 'APOLLO_API_KEY', use: 'Searches people by title, industry, company size and location.' },
  { key: 'hunter', name: 'Hunter.io', env: 'HUNTER_API_KEY', use: 'Finds companies and work emails when Apollo has no email.' },
  { key: 'email', name: 'Outreach Gmail', env: 'GMAIL_ADDRESS, GMAIL_APP_PASSWORD', use: 'Sends every email and reads replies.' },
  { key: 'calendar', name: 'Cal.com', env: 'CALCOM_API_KEY, CALCOM_EVENT_TYPE_ID', use: 'Reads open times and books meetings on the rep calendar.' },
  { key: 'bookingLink', name: 'Booking link', env: 'CALCOM_BOOKING_URL', use: 'Sent to leads when none of the offered times work.' },
  { key: 'salesRep', name: 'Sales rep email', env: 'SALES_REP_EMAIL', use: 'Gets a note with the research and answers for every booked meeting.' },
];

export default function Settings() {
  const { data, error, reload } = useApi('/session');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [check, setCheck] = useState(null);
  const [checking, setChecking] = useState(false);
  async function checkEmail() {
    setChecking(true);
    setCheck(null);
    try {
      setCheck(await api.post('/email/check'));
    } catch (err) {
      setCheck({ error: err.message });
    } finally {
      setChecking(false);
    }
  }
  async function runNow() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await api.post('/worker/tick'));
      reload();
    } catch (err) {
      setResult({ error: err.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title="Settings" subtitle="Connections are set in the server's environment variables. Keys are never shown here." />
      <ErrorNote error={error} />
      {!data ? (
        <Spinner className="h-5 w-5 text-muted" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <section className="card divide-y divide-line">
            {ITEMS.map((i) => {
              const on = data.connections[i.key];
              return (
                <div key={i.key} className="flex gap-3 px-5 py-4">
                  {on ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-brand" /> : <CircleDashed className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {i.name} <span className="ml-1 text-xs font-normal text-muted">{on ? 'Connected' : 'Not set'}</span>
                    </p>
                    <p className="text-sm text-muted">{i.use}</p>
                    <p className="mt-1 font-mono text-xs text-slate-500">{i.env}</p>
                  </div>
                </div>
              );
            })}
          </section>
          <section className="space-y-6">
            <div className="card p-5">
              <h2 className="text-sm font-semibold">Background agents</h2>
              <p className="mt-1 text-sm text-muted">A cron job runs them every 5 minutes: send due emails, read replies, write follow ups.</p>
              <p className="mt-3 text-sm">
                Last run: <span className="font-medium">{data.lastTick ? timeAgo(data.lastTick.at) : 'never'}</span>
              </p>
              <button type="button" className="btn-secondary mt-4" disabled={busy} onClick={runNow}>
                {busy ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Run now
              </button>
              {result && <RunResult result={result} />}
            </div>
            <div className="card p-5 text-sm">
              <h2 className="font-semibold">Sending account</h2>
              <p className="mt-1 text-muted">{data.senderEmail || 'Not set'}</p>
              {data.connections.email && (
                <>
                  <button type="button" className="btn-secondary mt-4" disabled={checking} onClick={checkEmail}>
                    {checking ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Check Gmail login
                  </button>
                  {check?.error && <p className="mt-3 text-sm text-red-700">{check.error}</p>}
                  {check?.sending && (
                    <ul className="mt-3 space-y-2">
                      <CheckLine label="Sending email" item={check.sending} />
                      <CheckLine label="Reading replies" item={check.reading} />
                    </ul>
                  )}
                </>
              )}
              <p className="mt-4 text-muted">Storage: {data.database === 'supabase' ? 'Supabase' : 'Local file (for trying the app only)'}</p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function CheckLine({ label, item }) {
  return (
    <li className="flex gap-2">
      {item.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}
      <span>
        <span className="font-medium">{label}:</span> <span className={item.ok ? 'text-muted' : 'text-red-700'}>{item.ok ? 'works' : item.error}</span>
      </span>
    </li>
  );
}

function RunResult({ result }) {
  const { text, errors } = tickSummary(result);
  return (
    <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
      {text && <p className="text-ink-2">{text}</p>}
      {errors.map((e) => (
        <p key={e} className="mt-1 text-red-700">
          {e}
        </p>
      ))}
    </div>
  );
}
