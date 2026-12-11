// Small client for the server API. The owner password is kept for this browser tab only.
const KEY = 'bd-owner-key';

export function getOwnerKey() {
  return sessionStorage.getItem(KEY) || '';
}

export function setOwnerKey(value) {
  if (value) sessionStorage.setItem(KEY, value);
  else sessionStorage.removeItem(KEY);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(method, url, body) {
  const res = await fetch(`/api${url}`, {
    method,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'x-owner-key': getOwnerKey() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.dispatchEvent(new Event('bd-signed-out'));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
  del: (url) => request('DELETE', url),
};
