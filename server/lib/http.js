// Small fetch helper with a timeout and readable errors.
export async function fetchJson(url, { method = 'GET', headers = {}, body, timeoutMs = 20000 } = {}) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  if (!res.ok) {
    const msg = data?.error?.message || data?.message || data?.error || data?.errors?.[0]?.details || text.slice(0, 200);
    const err = new Error(`${res.status} ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function fetchText(url, { timeoutMs = 12000, maxBytes = 400000 } = {}) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LeadResearchBot/1.0)', Accept: 'text/html,application/xhtml+xml,application/xml' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const text = await res.text();
  return text.slice(0, maxBytes);
}
