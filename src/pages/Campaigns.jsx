import { Link } from 'react-router-dom';
import { Plus, Target } from 'lucide-react';
import { useApi } from '../lib/useApi';
import { CAMPAIGN_STATUS, dateTime } from '../lib/format';
import { Empty, ErrorNote, PageHeader, Spinner, StatusBadge } from '../components/ui';

function Count({ label, value }) {
  return (
    <div>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  );
}

export default function Campaigns() {
  const { data, error, loading } = useApi('/campaigns', { poll: 30000 });
  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle="Each campaign is one target list moving through the agents."
        actions={
          <Link to="/campaigns/new" className="btn-primary">
            <Plus className="h-4 w-4" /> New campaign
          </Link>
        }
      />
      {loading && !data && <Spinner className="h-5 w-5 text-muted" />}
      <ErrorNote error={error} />
      {data && !data.length && (
        <div className="card">
          <Empty
            icon={Target}
            title="No campaigns yet"
            text="Create one to start finding leads."
            action={
              <Link to="/campaigns/new" className="btn-primary">
                <Plus className="h-4 w-4" /> New campaign
              </Link>
            }
          />
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {data?.map((c) => (
          <Link key={c.id} to={`/campaigns/${c.id}`} className="card block p-5 transition hover:border-brand/40 hover:shadow-sm">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate font-semibold">{c.name}</h2>
                <p className="mt-0.5 truncate text-sm text-muted">
                  {(c.target?.titles || []).join(', ')}
                  {c.target?.industry ? ` in ${c.target.industry}` : ''}
                </p>
              </div>
              <StatusBadge map={CAMPAIGN_STATUS} value={c.status} />
            </div>
            <div className="mt-5 grid grid-cols-4 gap-3 border-t border-line pt-4">
              <Count label="Found" value={c.report.funnel.found} />
              <Count label="Contacted" value={c.report.funnel.contacted} />
              <Count label="Replied" value={c.report.funnel.replied} />
              <Count label="Meetings" value={c.report.funnel.meetings} />
            </div>
            <p className="mt-4 text-xs text-muted">Created {dateTime(c.created_at)}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
