import { useState } from 'react';
import { CalendarCheck, ExternalLink } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { dateTime, fullName } from '../lib/format';
import { Badge, Empty, ErrorNote, PageHeader, Spinner } from '../components/ui';
import LeadDrawer from '../components/LeadDrawer';

export default function Meetings() {
  const { data, error, loading } = useApi('/meetings', { poll: 60000 });
  const [leadId, setLeadId] = useState(null);
  const now = Date.now();
  return (
    <>
      <PageHeader title="Meetings" subtitle="Calls the scheduling agent booked on the sales rep's calendar." />
      {loading && !data && <Spinner className="h-5 w-5 text-muted" />}
      <ErrorNote error={error} />
      {data && !data.length && (
        <div className="card">
          <Empty icon={CalendarCheck} title="No meetings booked yet" text="Qualified leads pick a time and it shows up here." />
        </div>
      )}
      {data?.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[680px]">
            <thead className="border-b border-line bg-slate-50/70">
              <tr>
                <th className="table-head">When</th>
                <th className="table-head">With</th>
                <th className="table-head">Campaign</th>
                <th className="table-head">Call link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/60">
                  <td className="table-cell">
                    <p className="font-medium">{dateTime(m.start_time)}</p>
                    {new Date(m.start_time).getTime() < now ? <Badge tone="slate">Past</Badge> : <Badge tone="brand">Upcoming</Badge>}
                  </td>
                  <td className="table-cell">
                    <button type="button" className="font-medium hover:text-brand" onClick={() => setLeadId(m.lead_id)}>
                      {fullName(m.lead)}
                    </button>
                    <p className="text-xs text-muted">
                      {m.lead?.title} at {m.lead?.company}
                    </p>
                  </td>
                  <td className="table-cell text-ink-2">{m.campaign_name}</td>
                  <td className="table-cell">
                    {m.meeting_url ? (
                      <a href={m.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                        Join <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-muted">In the invite</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LeadDrawer leadId={leadId} onClose={() => setLeadId(null)} />
    </>
  );
}
