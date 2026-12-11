import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck, ListChecks, Plus, Target } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { CAMPAIGN_STATUS, dateTime, fullName } from '../lib/format';
import { Empty, ErrorNote, PageHeader, Spinner, StatusBadge } from '../components/ui';
import Funnel from '../components/Funnel';
import ActivityList from '../components/ActivityList';

function Stat({ label, value, note }) {
  return (
    <div className="card px-5 py-4">
      <p className="label">{label}</p>
      <p className="mt-2 text-[28px] font-semibold leading-none tabular-nums">{value}</p>
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
    </div>
  );
}

export default function Overview() {
  const { data, error, loading } = useApi('/overview', { poll: 30000 });
  if (loading && !data) return <Spinner className="h-5 w-5 text-muted" />;
  if (error && !data) return <ErrorNote error={error} />;
  const { report, campaigns, events, approvals, upcoming } = data;
  const f = report.funnel;

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="Where every lead stands across your campaigns."
        actions={
          <Link to="/campaigns/new" className="btn-primary">
            <Plus className="h-4 w-4" /> New campaign
          </Link>
        }
      />

      {approvals > 0 && (
        <Link to="/approvals" className="mb-6 flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900 transition hover:bg-amber-100">
          <span className="flex items-center gap-2">
            <ListChecks className="h-4 w-4" />
            {approvals === 1 ? '1 item is waiting for your review.' : `${approvals} items are waiting for your review.`}
          </span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Leads found" value={f.found} note={`${f.approved} approved by you`} />
        <Stat label="Contacted" value={f.contacted} note={`${report.emails.sent} emails sent`} />
        <Stat label="Replied" value={f.replied} note={`${report.rates.replyRate}% reply rate`} />
        <Stat label="Meetings booked" value={f.meetings} note={`${report.rates.meetingRate}% of contacted`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <section className="card p-6">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Pipeline</h2>
            <span className="text-xs text-muted">All campaigns</span>
          </div>
          <Funnel funnel={f} />
        </section>

        <section className="card p-6">
          <h2 className="mb-4 text-sm font-semibold">Upcoming meetings</h2>
          {upcoming.length ? (
            <ul className="divide-y divide-line">
              {upcoming.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-3 first:pt-0">
                  <div className="flex h-10 w-10 flex-col items-center justify-center rounded-lg bg-brand-soft text-brand-dark">
                    <span className="text-[10px] font-semibold uppercase">{new Date(m.start_time).toLocaleString(undefined, { month: 'short' })}</span>
                    <span className="text-sm font-semibold leading-none">{new Date(m.start_time).getDate()}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{fullName(m.lead)}</p>
                    <p className="truncate text-xs text-muted">
                      {m.lead?.company} · {dateTime(m.start_time)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CalendarCheck} title="No meetings yet" text="Booked calls show up here." />
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4">
            <h2 className="text-sm font-semibold">Campaigns</h2>
            <Link to="/campaigns" className="text-sm font-medium text-brand hover:underline">
              See all
            </Link>
          </div>
          {campaigns.length ? (
            <table className="w-full border-t border-line">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className="table-head">Name</th>
                  <th className="table-head">Stage</th>
                  <th className="table-head text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {campaigns.slice(0, 6).map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/60">
                    <td className="table-cell">
                      <Link to={`/campaigns/${c.id}`} className="font-medium hover:text-brand">
                        {c.name}
                      </Link>
                      <p className="text-xs text-muted">{(c.target?.titles || []).join(', ')}</p>
                    </td>
                    <td className="table-cell">
                      <StatusBadge map={CAMPAIGN_STATUS} value={c.status} />
                    </td>
                    <td className="table-cell text-right text-muted">{dateTime(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty
              icon={Target}
              title="No campaigns yet"
              text="Start with a target list: the kind of company and the people you want to reach."
              action={
                <Link to="/campaigns/new" className="btn-primary">
                  <Plus className="h-4 w-4" /> New campaign
                </Link>
              }
            />
          )}
        </section>

        <section className="card p-6">
          <h2 className="mb-4 text-sm font-semibold">Recent activity</h2>
          <ActivityList events={(events || []).slice(0, 8)} compact />
        </section>
      </div>
    </>
  );
}
