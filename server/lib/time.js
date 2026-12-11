// Time zone helpers for sending inside business hours in the campaign's time zone.

function parts(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'short',
  });
  const out = {};
  for (const p of f.formatToParts(date)) out[p.type] = p.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour) % 24,
    minute: Number(out.minute),
    weekday: out.weekday,
  };
}

// Builds the UTC instant for a wall-clock time in a time zone.
export function zonedTime(year, month, day, hour, minute, timeZone) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const p = parts(new Date(guess), timeZone);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return new Date(guess - (asIfUtc - guess));
}

export function localParts(date, timeZone) {
  return parts(date, timeZone);
}

const isWeekend = (weekday) => weekday === 'Sat' || weekday === 'Sun';

// Moves a time forward into the next open sending window.
export function nextOpenTime(date, { startHour = 9, endHour = 17, timeZone = 'UTC', weekdaysOnly = true } = {}) {
  let d = new Date(date);
  for (let i = 0; i < 14; i++) {
    const p = parts(d, timeZone);
    const openToday = !(weekdaysOnly && isWeekend(p.weekday));
    if (openToday && p.hour >= startHour && p.hour < endHour) return d;
    if (openToday && p.hour < startHour) return zonedTime(p.year, p.month, p.day, startHour, 0, timeZone);
    // Go to the start of the next day.
    const nextDay = new Date(zonedTime(p.year, p.month, p.day, 12, 0, timeZone).getTime() + 24 * 3600 * 1000);
    const n = parts(nextDay, timeZone);
    d = zonedTime(n.year, n.month, n.day, startHour, 0, timeZone);
    const np = parts(d, timeZone);
    if (!(weekdaysOnly && isWeekend(np.weekday))) return d;
  }
  return d;
}

export function dayKey(date, timeZone) {
  const p = parts(new Date(date), timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Plans send times for `count` emails: random gaps, only in the window, at most dailyLimit per day.
 * existing: ISO times already planned (to respect the daily limit across runs).
 */
export function planSendTimes(count, settings, { from = new Date(), existing = [], random = Math.random } = {}) {
  const s = {
    startHour: settings.sendWindowStart ?? 9,
    endHour: settings.sendWindowEnd ?? 17,
    timeZone: settings.timeZone || 'UTC',
    weekdaysOnly: settings.weekdaysOnly !== false,
  };
  const dailyLimit = Math.max(1, settings.dailyLimit ?? 25);
  const minGap = Math.max(1, settings.minGapMinutes ?? 6);
  const maxGap = Math.max(minGap, settings.maxGapMinutes ?? 18);
  const perDay = {};
  for (const t of existing) {
    const k = dayKey(t, s.timeZone);
    perDay[k] = (perDay[k] || 0) + 1;
  }
  const lastExisting = existing.length ? new Date(Math.max(...existing.map((t) => new Date(t).getTime()))) : null;
  let cursor = new Date(Math.max(from.getTime(), lastExisting ? lastExisting.getTime() : 0));
  const times = [];
  for (let i = 0; i < count; i++) {
    const gap = (minGap + random() * (maxGap - minGap)) * 60 * 1000;
    let t = nextOpenTime(new Date(cursor.getTime() + (times.length || lastExisting ? gap : 60 * 1000)), s);
    let guard = 0;
    while ((perDay[dayKey(t, s.timeZone)] || 0) >= dailyLimit && guard++ < 30) {
      const p = parts(t, s.timeZone);
      const tomorrow = new Date(zonedTime(p.year, p.month, p.day, 12, 0, s.timeZone).getTime() + 24 * 3600 * 1000);
      const n = parts(tomorrow, s.timeZone);
      t = nextOpenTime(zonedTime(n.year, n.month, n.day, s.startHour, 0, s.timeZone), s);
      t = new Date(t.getTime() + random() * minGap * 60 * 1000);
    }
    const k = dayKey(t, s.timeZone);
    perDay[k] = (perDay[k] || 0) + 1;
    times.push(t.toISOString());
    cursor = t;
  }
  return times;
}
