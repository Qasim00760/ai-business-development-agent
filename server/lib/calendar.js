// Cal.com: finds open times on the sales rep's calendar and books meetings.
// Docs: https://cal.com/docs/api-reference/v2
import config from './config.js';
import { fetchJson } from './http.js';

const BASE = 'https://api.cal.com/v2';
let testCalendar = null;
export function setTestCalendar(impl) {
  testCalendar = impl;
}

function authHeaders(version) {
  return { Authorization: `Bearer ${config.calendar.calApiKey}`, 'cal-api-version': version };
}

export function calendarReady() {
  return Boolean(testCalendar || (config.calendar.calApiKey && config.calendar.eventTypeId));
}

// Returns up to `count` open start times (ISO strings) spread over the next working days.
export async function findOpenSlots({ days = 7, count = 3, timeZone = config.calendar.timeZone } = {}) {
  if (testCalendar) return testCalendar.findOpenSlots({ days, count, timeZone });
  const start = new Date(Date.now() + 18 * 3600 * 1000);
  const end = new Date(start.getTime() + days * 24 * 3600 * 1000);
  const params = new URLSearchParams({
    eventTypeId: String(config.calendar.eventTypeId),
    start: start.toISOString(),
    end: end.toISOString(),
    timeZone,
  });
  const data = await fetchJson(`${BASE}/slots?${params}`, { headers: authHeaders('2024-09-04') });
  const byDay = data.data || {};
  // Pick slots from different days, preferring late morning and early afternoon.
  const picks = [];
  for (const day of Object.keys(byDay).sort()) {
    const slots = (byDay[day] || []).map((s) => s.start || s.time).filter(Boolean);
    if (!slots.length) continue;
    const preferred = slots.find((s) => {
      const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone }).format(new Date(s)));
      return hour >= 10 && hour <= 15;
    });
    picks.push(preferred || slots[0]);
    if (picks.length >= count) break;
  }
  return picks;
}

export async function bookMeeting({ start, name, email, timeZone, notes }) {
  if (testCalendar) return testCalendar.bookMeeting({ start, name, email, timeZone, notes });
  const body = {
    start: new Date(start).toISOString(),
    eventTypeId: config.calendar.eventTypeId,
    attendee: { name, email, timeZone: timeZone || config.calendar.timeZone, language: 'en' },
  };
  if (notes) body.bookingFieldsResponses = { notes };
  const data = await fetchJson(`${BASE}/bookings`, { method: 'POST', headers: authHeaders('2026-02-25'), body });
  const b = data.data || {};
  return {
    uid: b.uid || b.id || '',
    start: b.start || body.start,
    end: b.end || null,
    meetingUrl: b.meetingUrl || b.location || '',
  };
}

export function formatSlot(iso, timeZone = config.calendar.timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(new Date(iso));
}
