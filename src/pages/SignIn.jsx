import { useState } from 'react';
import { api, setOwnerKey } from '../lib/api';
import { ErrorNote, Spinner } from '../components/ui';

export default function SignIn({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setOwnerKey(password);
    try {
      await api.get('/session');
      onDone();
    } catch (err) {
      setOwnerKey('');
      setError(err.status === 401 ? new Error('That password is not correct.') : err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center px-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-7">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand">
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
              <path d="M7 21.5h5l3.5-11 3.5 11H25" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div>
            <p className="font-semibold">BD Agent</p>
            <p className="text-xs text-muted">Owner sign in</p>
          </div>
        </div>
        <label className="mb-1.5 block text-sm font-medium" htmlFor="pw">
          Password
        </label>
        <input id="pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        <div className="mt-3">
          <ErrorNote error={error} />
        </div>
        <button type="submit" className="btn-primary mt-4 w-full" disabled={!password || busy}>
          {busy && <Spinner />} Sign in
        </button>
      </form>
    </div>
  );
}
