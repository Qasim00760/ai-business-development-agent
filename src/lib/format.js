export const LEAD_STATUS = {
  found: { label: 'Found', tone: 'slate' },
  approved: { label: 'Approved', tone: 'blue' },
  rejected: { label: 'Removed', tone: 'slate' },
  enriched: { label: 'Researched', tone: 'blue' },
  no_email: { label: 'No email', tone: 'amber' },
  drafted: { label: 'Email ready', tone: 'blue' },
  queued: { label: 'Scheduled', tone: 'blue' },
  contacted: { label: 'Contacted', tone: 'violet' },
  followup_scheduled: { label: 'Follow up set', tone: 'violet' },
  followed_up: { label: 'Followed up', tone: 'violet' },
  no_reply: { label: 'No reply', tone: 'slate' },
  interested: { label: 'Interested', tone: 'green' },
  question: { label: 'Asked a question', tone: 'amber' },
  qualifying: { label: 'Qualifying', tone: 'green' },
  qualified: { label: 'Qualified', tone: 'green' },
  disqualified: { label: 'Not a fit', tone: 'slate' },
  scheduling: { label: 'Picking a time', tone: 'green' },
  meeting_booked: { label: 'Meeting booked', tone: 'brand' },
  not_interested: { label: 'Not interested', tone: 'red' },
  unsubscribed: { label: 'Opted out', tone: 'red' },
  bounced: { label: 'Bounced', tone: 'red' },
};

export const CAMPAIGN_STATUS = {
  draft: { label: 'Not started', tone: 'slate' },
  researching: { label: 'Finding leads', tone: 'blue' },
  awaiting_lead_approval: { label: 'Leads to review', tone: 'amber' },
  enriching: { label: 'Researching leads', tone: 'blue' },
  awaiting_message_approval: { label: 'Message to review', tone: 'amber' },
  drafting: { label: 'Writing emails', tone: 'blue' },
  ready: { label: 'Ready to send', tone: 'amber' },
  running: { label: 'Running', tone: 'green' },
  paused: { label: 'Paused', tone: 'slate' },
  completed: { label: 'Finished', tone: 'brand' },
};

export const REPLY_TYPE = {
  interested: { label: 'Interested', tone: 'green' },
  question: { label: 'Question', tone: 'amber' },
  not_interested: { label: 'Not interested', tone: 'red' },
  unsubscribe: { label: 'Opted out', tone: 'red' },
  out_of_office: { label: 'Out of office', tone: 'slate' },
  auto_reply: { label: 'Automatic', tone: 'slate' },
  qualification_answer: { label: 'Answers', tone: 'green' },
  scheduling_answer: { label: 'Time reply', tone: 'green' },
  other: { label: 'Other', tone: 'slate' },
};

export const AGENTS = {
  research: 'Research',
  enrichment: 'Enrichment',
  outreach: 'Outreach',
  sender: 'Sending',
  followup: 'Follow up',
  replies: 'Replies',
  qualification: 'Qualification',
  scheduling: 'Scheduling',
  report: 'Report',
  owner: 'You',
};

export function fullName(lead) {
  return [lead?.first_name, lead?.last_name].filter(Boolean).join(' ') || 'Unknown';
}

export function initials(lead) {
  return `${(lead?.first_name || '?')[0]}${(lead?.last_name || '')[0] || ''}`.toUpperCase();
}

export function dateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

export function dayLabel(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(value));
}

export function timeAgo(value) {
  if (!value) return '';
  const s = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (s < 0) return dateTime(value);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return dayLabel(value);
}

export function pct(a, b) {
  return b ? Math.round((a / b) * 100) : 0;
}

/** Plain summary of one run of the background agents. */
export function tickSummary(r) {
  if (!r) return { text: '', errors: [] };
  if (r.error) return { text: '', errors: [r.error] };
  const errors = [];
  for (const [key, val] of Object.entries(r)) {
    if (val && typeof val === 'object' && val.error && !errors.includes(val.error)) errors.push(val.error);
  }
  const n = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const text = `Sent ${n(r.send?.sent ?? 0, 'email', 'emails')}, checked ${n(r.replies?.checked ?? 0, 'new message', 'new messages')} in the inbox and found ${n(r.replies?.handled ?? 0, 'reply', 'replies')} from leads, wrote ${n(r.followups?.written ?? 0, 'follow up', 'follow ups')}.`;
  return { text, errors };
}
