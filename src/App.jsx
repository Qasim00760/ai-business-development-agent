import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { CalendarCheck, Inbox, LayoutGrid, ListChecks, LogOut, Settings2, Target } from 'lucide-react';
import { api, getOwnerKey, setOwnerKey } from './lib/api';
import { clearApiCache } from './lib/useApi';
import { Spinner } from './components/ui';
import Overview from './pages/Overview';
import Campaigns from './pages/Campaigns';
import NewCampaign from './pages/NewCampaign';
import CampaignDetail from './pages/CampaignDetail';
import InboxPage from './pages/Inbox';
import Approvals from './pages/Approvals';
import Meetings from './pages/Meetings';
import Settings from './pages/Settings';
import SignIn from './pages/SignIn';

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/campaigns', label: 'Campaigns', icon: Target },
  { to: '/approvals', label: 'Approvals', icon: ListChecks, badge: 'approvals' },
  { to: '/inbox', label: 'Inbox', icon: Inbox },
  { to: '/meetings', label: 'Meetings', icon: CalendarCheck },
  { to: '/settings', label: 'Settings', icon: Settings2 },
];

function Sidebar({ counts, authRequired, onSignOut }) {
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-white md:flex">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand">
          <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
            <path d="M7 21.5h5l3.5-11 3.5 11H25" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <div className="leading-tight">
          <p className="text-sm font-semibold">BD Agent</p>
          <p className="text-xs text-muted">Business development</p>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 px-3">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                isActive ? 'bg-brand-soft text-brand-dark' : 'text-ink-2 hover:bg-slate-50 hover:text-ink'
              }`
            }
          >
            <n.icon className="h-4 w-4" />
            <span className="flex-1">{n.label}</span>
            {n.badge && counts[n.badge] ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{counts[n.badge]}</span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      {authRequired && (
        <div className="border-t border-line p-3">
          <button type="button" className="btn-ghost w-full justify-start" onClick={onSignOut}>
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </aside>
  );
}

function MobileNav() {
  return (
    <nav className="sticky top-0 z-30 flex gap-1 overflow-x-auto border-b border-line bg-white px-3 py-2 md:hidden">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `whitespace-nowrap rounded-md px-3 py-1.5 text-sm ${isActive ? 'bg-brand-soft text-brand-dark' : 'text-ink-2'}`}>
          {n.label}
        </NavLink>
      ))}
    </nav>
  );
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [signedIn, setSignedIn] = useState(Boolean(getOwnerKey()));
  const [counts, setCounts] = useState({});

  useEffect(() => {
    api.get('/health').then(setHealth).catch(() => setHealth({ ok: false }));
    const out = () => {
      clearApiCache();
      setOwnerKey('');
      setSignedIn(false);
    };
    window.addEventListener('bd-signed-out', out);
    return () => window.removeEventListener('bd-signed-out', out);
  }, []);

  const ready = health && (!health.authRequired || signedIn);

  // Keep the same object when the number has not changed, so pages that report the count
  // do not make the whole app render again and again (that froze navigation).
  const setApprovalCount = useCallback((n) => {
    setCounts((c) => (c.approvals === n ? c : { ...c, approvals: n }));
  }, []);
  const refreshApprovals = useCallback(() => {
    api.get('/approvals').then((a) => setApprovalCount(a.length)).catch(() => {});
  }, [setApprovalCount]);

  useEffect(() => {
    if (!ready) return undefined;
    const load = refreshApprovals;
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [ready, refreshApprovals]);

  if (!health) {
    return (
      <div className="flex h-full items-center justify-center text-muted">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }
  if (health.ok === false) {
    return <div className="flex h-full items-center justify-center p-6 text-sm text-muted">The server is not reachable. Start it with npm run dev and reload this page.</div>;
  }
  if (!ready) return <SignIn onDone={() => setSignedIn(true)} />;

  return (
    <div className="flex min-h-full">
      <Sidebar
        counts={counts}
        authRequired={health.authRequired}
        onSignOut={() => {
          clearApiCache();
          setOwnerKey('');
          setSignedIn(false);
        }}
      />
      <div className="min-w-0 flex-1">
        <MobileNav />
        <main className="mx-auto max-w-6xl px-5 py-8 md:px-8">
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/campaigns" element={<Campaigns />} />
            <Route path="/campaigns/new" element={<NewCampaign />} />
            <Route path="/campaigns/:id" element={<CampaignDetail onChange={refreshApprovals} />} />
            <Route path="/approvals" element={<Approvals onChange={setApprovalCount} />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/meetings" element={<Meetings />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<p className="text-sm text-muted">This page does not exist.</p>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
